/**
 * recommendationEngine.js — "what action could improve the current
 * situation?"
 *
 * This is the second layer of the suggestion → prediction → recommendation
 * split: insights.js/evaluateSuggestions() says what's happening now,
 * this file turns the actionable ones into a concrete proposed action,
 * with a before/after simulation (via forecast.js's existing simulate(),
 * driven by physics.js's existing computeDeviceImpact()) so the impact is
 * computed from the real model rather than hardcoded.
 *
 * No device settings are ever written here — simulate() runs entirely
 * in memory against a cloned devices array. Persisting a recommendation is
 * a separate, explicit action (see applyRecommendation in roomController.js).
 */
const { simulate } = require("./forecast");
const { INSIGHT_CONFIG, SUGGESTION_CONFIG } = require("./insights");

const severityRank = { low: 1, medium: 2, high: 3 };

const cloneDevices = (devices = []) => devices.map((d) => ({ ...d, settings: { ...(d.settings || {}) } }));

// Apply a settings patch to one or more devices (by _id) in a cloned device list.
const withPatchedDevices = (devices, patchesByDeviceId) =>
  cloneDevices(devices).map((d) => {
    const patch = patchesByDeviceId[d._id?.toString()];
    if (!patch) return d;
    return { ...d, settings: { ...d.settings, ...patch } };
  });

// physics.js recomputes energy fresh every tick from whatever is currently
// drawing power (not accumulated on top of history), so the model's
// "energy" value is an instantaneous power draw in kW, not accumulated kWh.
// A recommendation's impact is therefore reported as a power reduction, plus
// (separately, clearly labeled) what that implies over one hour.
const simulateImpact = (state, beforeDevices, afterDevices, horizonMinutes = 15) => {
  const before = simulate(state, beforeDevices, horizonMinutes);
  const after = simulate(state, afterDevices, horizonMinutes);
  const beforeEnd = before[before.length - 1] ?? state;
  const afterEnd = after[after.length - 1] ?? state;

  const powerReductionKw = Number((Number(beforeEnd.energy ?? 0) - Number(afterEnd.energy ?? 0)).toFixed(2));

  return {
    horizonMinutes,
    before: beforeEnd,
    after: afterEnd,
    expectedImpact: {
      estimatedPowerReductionKw: Math.max(0, powerReductionKw),
      // Same figure re-labeled as an hourly energy saving, for UI copy that
      // wants "kWh saved" rather than "kW reduced" — these are only
      // equivalent because the number is a steady-state power delta held
      // over one hour, which is what "estimated energy saving over 1 hour" means.
      estimatedEnergySavingKwhOver1h: Math.max(0, powerReductionKw),
      temperatureAfter: afterEnd.temperature,
      humidityAfter: afterEnd.humidity,
    },
  };
};

const baseRecommendation = (fields) => ({
  id: fields.id,
  type: "recommendation",
  severity: fields.severity,
  title: fields.title,
  reason: fields.reason,
  devices: fields.devices, // [{ deviceId, deviceName, deviceType, current, recommended }]
  expectedImpact: fields.expectedImpact,
  actionable: true,
  explanation: fields.explanation,
});

// 1. Empty room: turn off every wasteful device that's currently on
//    (combined into a single recommendation with a combined impact figure).
const turnOffIdleDevicesInEmptyRoom = (state, devices = []) => {
  const occupancy = Number(state?.occupancy ?? 0);
  if (occupancy > SUGGESTION_CONFIG.occupancyThreshold) return null;

  const idleOnFlagByType = { Fan: "fanOn", Light: "lightOn", AC: "acOn" };
  const idleDevices = devices.filter(
    (d) => idleOnFlagByType[d?.type] && Boolean(d?.settings?.[idleOnFlagByType[d.type]])
  );
  if (!idleDevices.length) return null;

  const patches = {};
  const deviceEntries = idleDevices.map((d) => {
    const flag = idleOnFlagByType[d.type];
    const off = d.type === "Fan"
      ? { fanOn: false, fanSpeed: 0 }
      : d.type === "Light"
        ? { lightOn: false, brightness: 0 }
        : { acOn: false };
    patches[d._id?.toString()] = off;
    return {
      deviceId: d._id,
      deviceName: d.name,
      deviceType: d.type,
      current: { [flag]: true },
      recommended: off,
    };
  });

  const afterDevices = withPatchedDevices(devices, patches);
  const { expectedImpact } = simulateImpact(state, cloneDevices(devices), afterDevices, 15);

  return baseRecommendation({
    id: "turn-off-idle-devices",
    severity: "medium",
    title: `Turn off ${deviceEntries.length} idle device${deviceEntries.length > 1 ? "s" : ""}`,
    reason: `The room is currently unoccupied but ${deviceEntries.map((d) => d.deviceName).join(", ")} ${deviceEntries.length > 1 ? "are" : "is"} still running.`,
    devices: deviceEntries,
    expectedImpact,
    explanation: {
      occupancy,
      activeDeviceCount: deviceEntries.length,
    },
  });
};

// 2. AC setpoint optimization: setpoint far below/above the comfort band
//    while the room is already near it — nudge the setpoint rather than
//    fight the room.
const optimizeAcSetpoint = (state, devices = []) => {
  const temperature = Number(state?.temperature ?? 0);
  // Over-cooling only: if the room is still above the comfort band the AC is
  // rightly working hard, and raising its setpoint would just slow cooling.
  if (temperature > INSIGHT_CONFIG.comfortMax) return [];

  const acs = devices.filter((d) => d?.type === "AC" && Boolean(d?.settings?.acOn));

  const recommendations = acs
    .map((ac) => {
      const setpoint = Number(ac?.settings?.targetTemperature ?? ac?.settings?.targetTemp ?? 24);
      const gap = temperature - setpoint;
      if (gap <= INSIGHT_CONFIG.setpointGapMax) return null;

      const target = Math.round(Math.min(setpoint + 2, INSIGHT_CONFIG.comfortMax));
      // Never recommend a no-op (e.g. "27 -> 27"); it would reappear forever.
      if (target <= setpoint) return null;

      const patches = { [ac._id?.toString()]: { targetTemperature: target } };
      const afterDevices = withPatchedDevices(devices, patches);
      const { expectedImpact } = simulateImpact(state, cloneDevices(devices), afterDevices, 15);

      return baseRecommendation({
        id: "optimize-ac-setpoint",
        severity: "medium",
        title: "Optimize AC temperature",
        reason: `${ac.name}'s target is ${setpoint}°C while the room is ${temperature}°C, a ${gap.toFixed(1)}°C gap it doesn't need to close that hard.`,
        devices: [{
          deviceId: ac._id,
          deviceName: ac.name,
          deviceType: ac.type,
          current: { targetTemperature: setpoint },
          recommended: { targetTemperature: target },
        }],
        expectedImpact,
        explanation: { currentTemperature: temperature, currentSetpoint: setpoint, recommendedSetpoint: target },
      });
    })
    .filter(Boolean);

  return recommendations;
};

// 3. Room too hot with AC off and people present: turn on cooling.
const turnOnCoolingWhenHot = (state, devices = []) => {
  const temperature = Number(state?.temperature ?? 0);
  const occupancy = Number(state?.occupancy ?? 0);
  if (temperature <= INSIGHT_CONFIG.comfortMax) return null;
  if (occupancy <= 0) return null;

  const ac = devices.find((d) => d?.type === "AC");
  if (!ac || Boolean(ac?.settings?.acOn)) return null;

  const target = Math.min(24, Math.max(20, Number((temperature - 3).toFixed(0))));
  const recommended = { acOn: true, mode: "cool", targetTemperature: target };
  const patches = { [ac._id?.toString()]: recommended };
  const afterDevices = withPatchedDevices(devices, patches);
  const { expectedImpact } = simulateImpact(state, cloneDevices(devices), afterDevices, 30);

  return baseRecommendation({
    id: "turn-on-cooling",
    severity: "high",
    title: "Turn on AC at an appropriate target temperature",
    reason: `The room is ${temperature}°C with ${occupancy} occupant(s) present and no active cooling.`,
    devices: [{
      deviceId: ac._id,
      deviceName: ac.name,
      deviceType: ac.type,
      current: { acOn: false },
      recommended,
    }],
    expectedImpact,
    explanation: { currentTemperature: temperature, occupancy, recommendedSetpoint: target },
  });
};

// 4. High total energy: point at the top contributors so the person knows
//    where to look, without forcing an action for any one of them.
const reduceHighEnergyUsage = (state, devices = []) => {
  const energy = Number(state?.energy ?? 0);
  if (energy <= SUGGESTION_CONFIG.highEnergyKw) return null;

  const onFlagByType = { Fan: "fanOn", Light: "lightOn", AC: "acOn", TV: "tvOn", "Air Purifier": "purifierOn", "CCTV Camera": "cameraOn" };
  const estimatedDrawByType = { AC: 1.2, Fan: 0.5, Light: 0.45, TV: 0.22, "Air Purifier": 0.32, "CCTV Camera": 0.08 };

  const activeDevices = devices
    .filter((d) => onFlagByType[d?.type] && Boolean(d?.settings?.[onFlagByType[d.type]]))
    .sort((a, b) => (estimatedDrawByType[b.type] ?? 0) - (estimatedDrawByType[a.type] ?? 0))
    .slice(0, 3);
  if (!activeDevices.length) return null;

  return baseRecommendation({
    id: "reduce-energy-usage",
    severity: energy > SUGGESTION_CONFIG.highEnergyKw * 1.5 ? "high" : "low",
    title: "Reduce non-essential device usage",
    reason: `Estimated power draw is ${energy.toFixed(2)} kW. The largest contributors are ${activeDevices.map((d) => d.name).join(", ")}.`,
    devices: activeDevices.map((d) => ({
      deviceId: d._id,
      deviceName: d.name,
      deviceType: d.type,
      current: { [onFlagByType[d.type]]: true },
      recommended: { [onFlagByType[d.type]]: false },
    })),
    expectedImpact: {
      estimatedPowerReductionKw: null, // informational ranking, not a single proposed change
      estimatedEnergySavingKwhOver1h: null,
    },
    explanation: { currentPowerKw: energy, thresholdKw: SUGGESTION_CONFIG.highEnergyKw },
  });
};

const evaluateRecommendations = (state, devices = []) => {
  const results = [
    turnOffIdleDevicesInEmptyRoom(state, devices),
    ...optimizeAcSetpoint(state, devices),
    turnOnCoolingWhenHot(state, devices),
    reduceHighEnergyUsage(state, devices),
  ].filter(Boolean);

  return results.sort((a, b) => {
    const impactDelta = (b.expectedImpact?.estimatedPowerReductionKw ?? 0) - (a.expectedImpact?.estimatedPowerReductionKw ?? 0);
    return impactDelta !== 0 ? impactDelta : (severityRank[b.severity] ?? 0) - (severityRank[a.severity] ?? 0);
  });
};

/**
 * Validate a proposed recommendation action before it's applied (see
 * requirement 15 — recommendation safety). Returns { ok: true } or
 * { ok: false, message }. Does not touch the database.
 */
const validateRecommendationAction = (device, recommendedSettings) => {
  if (!device) return { ok: false, message: "Device not found." };
  if (!recommendedSettings || typeof recommendedSettings !== "object") {
    return { ok: false, message: "No recommended settings supplied." };
  }

  const limits = {
    targetTemperature: [16, 30],
    fanSpeed: [0, 5],
    brightness: [0, 100],
    volume: [0, 100],
    rotation: [-90, 90],
  };

  for (const [key, value] of Object.entries(recommendedSettings)) {
    const range = limits[key];
    if (range && Number.isFinite(Number(value))) {
      const [min, max] = range;
      if (Number(value) < min || Number(value) > max) {
        return { ok: false, message: `${key} value ${value} is outside the valid range (${min}–${max}).` };
      }
    }
  }

  return { ok: true };
};

module.exports = {
  evaluateRecommendations,
  simulateImpact,
  validateRecommendationAction,
};