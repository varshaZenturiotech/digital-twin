/**
 * prediction.js — "what is likely to happen next?"
 *
 * This is explicitly a rule-based / simulation-based predictive model, NOT
 * machine learning: it re-runs the existing physics.js model forward in
 * time (via forecast.js's simulate()) using each device's current settings,
 * and — when enough recent sensor history exists — nudges that projection
 * using a simple linear trend measured from the actual readings. There is
 * no learned model and no training step.
 */
const { simulate } = require("./forecast");
const { INSIGHT_CONFIG } = require("./insights");

const HORIZONS_MINUTES = [15, 30, 60];
const MIN_TREND_POINTS = 3;
const MIN_TREND_SPAN_MINUTES = 3;

// Simple least-squares slope (value change per minute) from a series of
// { value, timestamp } readings, oldest first. Returns null if there isn't
// enough history to trust a trend — callers must fall back to the
// simulation-only projection in that case.
const computeTrendPerMinute = (readings = []) => {
  if (readings.length < MIN_TREND_POINTS) return null;

  const t0 = new Date(readings[0].timestamp).getTime();
  const points = readings.map((r) => ({
    x: (new Date(r.timestamp).getTime() - t0) / 60000, // minutes since first reading
    y: Number(r.value),
  }));

  const spanMinutes = points[points.length - 1].x;
  if (spanMinutes < MIN_TREND_SPAN_MINUTES) return null;

  const n = points.length;
  const sumX = points.reduce((s, p) => s + p.x, 0);
  const sumY = points.reduce((s, p) => s + p.y, 0);
  const sumXY = points.reduce((s, p) => s + p.x * p.y, 0);
  const sumXX = points.reduce((s, p) => s + p.x * p.x, 0);
  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) return null;

  const slopePerMinute = (n * sumXY - sumX * sumY) / denominator;
  return Number.isFinite(slopePerMinute) ? slopePerMinute : null;
};

// Blend the physics-simulation projection with a measured historical trend.
// The simulation already accounts for what the devices are currently doing,
// so the trend is used as a corrective nudge (equal weight) rather than a
// replacement — this keeps device-driven changes (e.g. AC just turned on)
// reflected even when the recent trend was measured before that change.
const applyTrend = (simulatedValue, currentValue, trendPerMinute, minutes) => {
  if (trendPerMinute == null) return simulatedValue;
  const trendProjection = currentValue + trendPerMinute * minutes;
  return Number(((simulatedValue + trendProjection) / 2).toFixed(2));
};

const checkComfortWarning = (metric, currentValue, predictedValue, horizonMinutes, config) => {
  const { min, max, label } = config;
  const currentlyInBand = currentValue >= min && currentValue <= max;
  const predictedOutOfBand = predictedValue < min || predictedValue > max;
  // Only warn about a NEW problem the prediction reveals, not one that's
  // already showing in the current-state suggestions.
  if (!currentlyInBand || !predictedOutOfBand) return null;

  const threshold = predictedValue > max ? max : min;
  return {
    type: "prediction",
    severity: horizonMinutes <= 30 ? "high" : "medium",
    title: `${label} may exceed comfort range`,
    metric,
    currentValue,
    predictedValue,
    horizonMinutes,
    threshold,
  };
};

/**
 * generatePrediction(state, devices, historyByType)
 *
 * state          : current { temperature, humidity, energy, occupancy }
 * devices        : room's Device documents (with .settings)
 * historyByType  : optional { temperature: [...], humidity: [...], energy: [...] }
 *                  of recent SensorReading-shaped points, oldest first —
 *                  used for trend detection only. Safe to omit.
 */
const generatePrediction = (state, devices = [], historyByType = {}) => {
  const current = {
    temperature: Number(state?.temperature ?? 24),
    humidity: Number(state?.humidity ?? 50),
    energy: Number(state?.energy ?? 0.35),
    occupancy: Number(state?.occupancy ?? 0),
  };

  const maxHorizon = Math.max(...HORIZONS_MINUTES);
  const curve = simulate(current, devices, maxHorizon);

  const tempTrend = computeTrendPerMinute(historyByType.temperature);
  const humidityTrend = computeTrendPerMinute(historyByType.humidity);

  const predictions = HORIZONS_MINUTES.map((minutes) => {
    const point = curve.find((p) => p.t >= minutes) ?? curve[curve.length - 1];
    const temperature = applyTrend(point?.temperature ?? current.temperature, current.temperature, tempTrend, minutes);
    const humidity = applyTrend(point?.humidity ?? current.humidity, current.humidity, humidityTrend, minutes);
    const energy = point?.energy ?? current.energy;

    return {
      minutes,
      temperature,
      humidity,
      energy,
      usedTrend: tempTrend != null || humidityTrend != null,
    };
  });

  const warnings = predictions
    .flatMap((p) => [
      checkComfortWarning("temperature", current.temperature, p.temperature, p.minutes, {
        min: INSIGHT_CONFIG.comfortMin,
        max: INSIGHT_CONFIG.comfortMax,
        label: "Temperature",
      }),
      checkComfortWarning("humidity", current.humidity, p.humidity, p.minutes, {
        min: INSIGHT_CONFIG.humidityMin,
        max: INSIGHT_CONFIG.humidityMax,
        label: "Humidity",
      }),
    ])
    .filter(Boolean)
    // Keep only the earliest warning per metric — no need to repeat the
    // same breach at every later horizon.
    .filter((w, idx, arr) => arr.findIndex((x) => x.metric === w.metric) === idx);

  return {
    generatedAt: new Date().toISOString(),
    horizonMinutes: maxHorizon,
    method: tempTrend != null || humidityTrend != null
      ? "rule-based simulation + measured trend (not machine learning)"
      : "rule-based simulation (not machine learning)",
    current,
    predictions,
    warnings,
  };
};

module.exports = { generatePrediction, computeTrendPerMinute, HORIZONS_MINUTES };