/**
 * Insight rules for room-level suggestions.
 *
 * Keep the thresholds in one config object so a designer can tune them without
 * editing every rule individually. Every rule returns either null or a structured
 * suggestion: { id, severity, title, reason, action, deviceId, previousSettings, nextSettings, benefit }.
 */
const { simulate } = require("./forecast");

const INSIGHT_CONFIG = {
  occupancyThreshold: 0,
  comfortMin: 21,
  comfortMax: 25,
  setpointGapMax: 4,
  humidityMin: 35,
  humidityMax: 65,
  heatModeTempThreshold: 26,
};

const severityRank = { low: 1, medium: 2, high: 3, critical: 4 };

const comfortBand = (value) => value >= INSIGHT_CONFIG.comfortMin && value <= INSIGHT_CONFIG.comfortMax;

const comfortScoreForPoint = (temperature, humidity) => {
  const tempBias = Math.abs(temperature - ((INSIGHT_CONFIG.comfortMin + INSIGHT_CONFIG.comfortMax) / 2));
  const humidityBias = Math.abs(humidity - 50);
  return Math.max(0, 100 - (tempBias * 8 + humidityBias * 0.6));
};

const averageEnergy = (curve = []) => {
  if (!curve.length) return 0;
  const total = curve.reduce((sum, point) => sum + Number(point.energy ?? 0), 0);
  return total / curve.length;
};

const firstComfortMinute = (curve = []) => {
  const index = curve.findIndex((point) => comfortBand(point.temperature) && point.humidity >= INSIGHT_CONFIG.humidityMin && point.humidity <= INSIGHT_CONFIG.humidityMax);
  return index >= 0 ? Number(curve[index].t) : null;
};

const enrichBenefit = (state, devices, recommendation) => {
  if (!recommendation || !recommendation.deviceId || !recommendation.nextSettings) return recommendation;

  const beforeDevices = devices.map((d) => ({
    ...d,
    settings: { ...(d.settings || {}) },
  }));

  const afterDevices = beforeDevices.map((d) => {
    const deviceId = d?._id?.toString();
    if (deviceId !== recommendation.deviceId.toString()) return d;
    return {
      ...d,
      settings: {
        ...(d.settings || {}),
        ...recommendation.nextSettings,
      },
    };
  });

  const baselineCurve = simulate(state, beforeDevices, 60);
  const improvedCurve = simulate(state, afterDevices, 60);

  const baselineComfort = firstComfortMinute(baselineCurve);
  const improvedComfort = firstComfortMinute(improvedCurve);
  const minutesToComfort = improvedComfort != null ? Number(improvedComfort.toFixed(1)) : null;
  const kWhSavedPerHour = Math.max(0, Number((averageEnergy(baselineCurve) - averageEnergy(improvedCurve)).toFixed(2)));
  const comfortScoreChange = Number(
    (comfortScoreForPoint(improvedCurve[improvedCurve.length - 1]?.temperature ?? state.temperature, improvedCurve[improvedCurve.length - 1]?.humidity ?? state.humidity)
      - comfortScoreForPoint(baselineCurve[baselineCurve.length - 1]?.temperature ?? state.temperature, baselineCurve[baselineCurve.length - 1]?.humidity ?? state.humidity)).toFixed(1)
  );

  return {
    ...recommendation,
    benefit: {
      minutesToComfort,
      kWhSavedPerHour: kWhSavedPerHour,
      comfortScoreChange,
      summary: minutesToComfort != null
        ? `reaches comfort in ~${Math.round(minutesToComfort)} min, saves ${kWhSavedPerHour.toFixed(1)} kWh/h`
        : `saves ${kWhSavedPerHour.toFixed(1)} kWh/h`,
    },
  };
};

const applyAction = (device, nextSettings, previousSettings, actionText) => ({
  deviceId: device?._id ?? null,
  previousSettings,
  nextSettings,
  action: actionText,
});

const fanOnEmptyRoom = (state, devices) => {
  const occupancy = Number(state?.occupancy ?? 0);
  if (occupancy > INSIGHT_CONFIG.occupancyThreshold) return null;

  const fan = devices?.find((device) => device?.type === "Fan" && Boolean(device?.settings?.fanOn));
  const light = devices?.find((device) => device?.type === "Light" && Boolean(device?.settings?.lightOn));
  if (!fan && !light) return null;

  const activeDevice = fan || light;
  const previousSettings = { ...(activeDevice.settings || {}) };
  const nextSettings = activeDevice.type === "Fan"
    ? { ...previousSettings, fanOn: false, fanSpeed: 0 }
    : { ...previousSettings, lightOn: false, brightness: 0 };

  return enrichBenefit(state, devices, {
    id: "fan-empty-room",
    severity: "medium",
    title: "Devices are running while the room is empty",
    reason: "The room has no occupancy, but a device is still active.",
    ...applyAction(activeDevice, nextSettings, previousSettings, "Turn off the active device"),
  });
};

const acSetpointGap = (state, devices) => {
  const temperature = Number(state?.temperature ?? 0);
  const ac = devices?.find((device) => device?.type === "AC" && Boolean(device?.settings?.acOn));
  if (!ac) return null;

  // This rule is about OVER-cooling: the room is already comfortable but the
  // AC is aimed far below it. If the room is hotter than the comfort band
  // (e.g. 38°C with the AC at 24°C) the AC is doing exactly the right thing
  // and raising the setpoint would only weaken cooling, so stay quiet.
  if (temperature > INSIGHT_CONFIG.comfortMax) return null;

  const setpoint = Number(ac?.settings?.targetTemperature ?? ac?.settings?.targetTemp ?? 24);
  const gap = temperature - setpoint;
  if (gap <= INSIGHT_CONFIG.setpointGapMax) return null;

  const target = Math.round(Math.min(setpoint + 2, INSIGHT_CONFIG.comfortMax));
  // Never offer a no-op: applying it would change nothing and the card would
  // come straight back on the next refresh.
  if (target <= setpoint) return null;

  const previousSettings = { ...(ac.settings || {}) };
  const nextSettings = { ...previousSettings, targetTemperature: target };
  return enrichBenefit(state, devices, {
    id: "ac-setpoint-gap",
    severity: "low",
    title: "AC setpoint is well below the room temperature",
    reason: `The current AC target is ${setpoint}°C while the room is ${temperature}°C, creating a ${gap.toFixed(1)}°C gap.`,
    ...applyAction(ac, nextSettings, previousSettings, `Set ${ac.name} to ${target}°C`),
  });
};

const tempAboveComfort = (state, devices) => {
  const temperature = Number(state?.temperature ?? 0);
  if (temperature <= INSIGHT_CONFIG.comfortMax) return null;

  const ac = devices?.find((device) => device?.type === "AC");
  if (!ac || Boolean(ac?.settings?.acOn)) return null;

  const previousSettings = { ...(ac.settings || {}) };
  const nextSettings = {
    ...previousSettings,
    acOn: true,
    mode: "cool",
    targetTemperature: Math.min(24, Math.max(20, Number((temperature - 1).toFixed(0)))),
  };

  return enrichBenefit(state, devices, {
    id: "temp-above-comfort",
    severity: "high",
    title: "Room is above the comfort band with AC off",
    reason: `The room is ${temperature}°C, which is above the preferred comfort range of ${INSIGHT_CONFIG.comfortMin}°C to ${INSIGHT_CONFIG.comfortMax}°C while no AC is active.`,
    ...applyAction(ac, nextSettings, previousSettings, `Set ${ac.name} to ${nextSettings.targetTemperature}°C`),
  });
};

const humidityRange = (state) => {
  const humidity = Number(state?.humidity ?? 0);
  if (humidity >= INSIGHT_CONFIG.humidityMin && humidity <= INSIGHT_CONFIG.humidityMax) return null;

  return {
    id: "humidity-outside-band",
    severity: humidity < INSIGHT_CONFIG.humidityMin ? "medium" : "medium",
    title: humidity < INSIGHT_CONFIG.humidityMin ? "Humidity is too low" : "Humidity is too high",
    reason: humidity < INSIGHT_CONFIG.humidityMin
      ? `Humidity is ${humidity}% and is below the recommended minimum of ${INSIGHT_CONFIG.humidityMin}%.`
      : `Humidity is ${humidity}% and is above the recommended maximum of ${INSIGHT_CONFIG.humidityMax}%.`,
    action: humidity < INSIGHT_CONFIG.humidityMin
      ? "Increase moisture in the room or reduce dry-air sources to keep relative humidity within the comfort band."
      : "Reduce moisture sources or run dehumidification to bring humidity back into the comfort band.",
  };
};

const heatModeAboveLimit = (state, devices) => {
  const temperature = Number(state?.temperature ?? 0);
  if (temperature <= INSIGHT_CONFIG.heatModeTempThreshold) return null;

  const heatAc = devices?.find((device) => {
    if (device?.type !== "AC") return false;
    const mode = String(device?.settings?.mode ?? "cool").toLowerCase();
    return Boolean(device?.settings?.acOn) && mode === "heat";
  });

  if (!heatAc) return null;

  const previousSettings = { ...(heatAc.settings || {}) };
  const nextSettings = { ...previousSettings, mode: "cool", acOn: true };

  return enrichBenefit(state, devices, {
    id: "heat-mode-over-threshold",
    severity: "high",
    title: "Heating mode is fighting an already warm room",
    reason: `The room is ${temperature}°C and the AC is in Heat mode, which will add warmth when the space is already above ${INSIGHT_CONFIG.heatModeTempThreshold}°C.`,
    ...applyAction(heatAc, nextSettings, previousSettings, `Set ${heatAc.name} to Cool mode`),
  });
};

const RULES = [
  fanOnEmptyRoom,
  acSetpointGap,
  tempAboveComfort,
  humidityRange,
  heatModeAboveLimit,
];

const evaluateInsights = (state, devices = []) => {
  const results = RULES.map((rule) => rule(state, devices)).filter(Boolean);
  return results
    .map((item) => ({
      ...item,
      benefit: item.benefit ?? null,
    }))
    .sort((a, b) => {
      const benefitDelta = (b.benefit?.kWhSavedPerHour ?? 0) + (b.benefit?.comfortScoreChange ?? 0) - ((a.benefit?.kWhSavedPerHour ?? 0) + (a.benefit?.comfortScoreChange ?? 0));
      return benefitDelta !== 0 ? benefitDelta : (severityRank[b.severity] ?? 0) - (severityRank[a.severity] ?? 0);
    });
};

/**
 * ── Suggestions layer ────────────────────────────────────────────────────
 *
 * evaluateInsights() above (kept unchanged for backward compatibility with
 * the existing /rooms/:id/insights endpoint and InsightsPanel) actually
 * answers two questions at once: "what's wrong right now?" AND "what
 * setting change would fix it?". That second half is now also available,
 * restructured, from recommendationEngine.js.
 *
 * evaluateSuggestions() below is the pure "what is happening right now?"
 * layer described in the suggestion/recommendation/prediction split: no
 * proposed settings, no simulated before/after — just a factual read of
 * the current room + device state, with a meaningful id and, where a
 * device is involved, its real deviceId/deviceName/deviceType (never a
 * type-specific id like "fan-empty-room" that assumes the wrong device).
 */
const SUGGESTION_CONFIG = {
  occupancyThreshold: 0,
  comfortMin: INSIGHT_CONFIG.comfortMin,
  comfortMax: INSIGHT_CONFIG.comfortMax,
  humidityMin: INSIGHT_CONFIG.humidityMin,
  humidityMax: INSIGHT_CONFIG.humidityMax,
  setpointGapMax: INSIGHT_CONFIG.setpointGapMax,
  // Instantaneous power draw (kW) above which the room counts as "high energy".
  // physics.js recomputes energy fresh every tick from what's actually drawing
  // power right now, so this is a power threshold, not an accumulated-kWh one.
  highEnergyKw: 3.5,
  // Device types that are considered wasteful (rather than useful/safety
  // related) when a room has nobody in it.
  wastefulWhenEmptyTypes: ["Fan", "Light", "AC"],
};

const deviceIsOnFlagByType = {
  Fan: "fanOn",
  Light: "lightOn",
  AC: "acOn",
  TV: "tvOn",
  "Air Purifier": "purifierOn",
  "CCTV Camera": "cameraOn",
};

const isDeviceOn = (device) => {
  const flag = deviceIsOnFlagByType[device?.type];
  if (!flag) return false;
  return Boolean(device?.settings?.[flag]);
};

const makeDeviceSuggestion = (device, fields) => ({
  id: fields.id,
  type: "suggestion",
  severity: fields.severity,
  title: fields.title,
  reason: fields.reason,
  deviceId: device?._id ?? null,
  deviceName: device?.name ?? null,
  deviceType: device?.type ?? null,
  actionable: fields.actionable ?? true,
});

// "Fan/light/AC running while the room is unoccupied" — one suggestion PER
// affected device (not just the first match), each carrying that device's
// own id/name/type.
const devicesRunningInEmptyRoom = (state, devices = []) => {
  const occupancy = Number(state?.occupancy ?? 0);
  if (occupancy > SUGGESTION_CONFIG.occupancyThreshold) return [];

  return devices
    .filter((d) => SUGGESTION_CONFIG.wastefulWhenEmptyTypes.includes(d?.type) && isDeviceOn(d))
    .map((device) =>
      makeDeviceSuggestion(device, {
        id: "device-empty-room",
        severity: "medium",
        title: "Device running in an empty room",
        reason: `${device.name} is currently running while the room is unoccupied.`,
        actionable: true,
      })
    );
};

// AC setpoint far away from the current room temperature — informational
// unless it's actually driving the room the wrong way (that's covered by
// ac-setpoint-gap as an actionable flag since the fix is a simple setpoint nudge).
const acSetpointFarFromRoom = (state, devices = []) => {
  const temperature = Number(state?.temperature ?? 0);
  const activeAcs = devices.filter((d) => d?.type === "AC" && Boolean(d?.settings?.acOn));

  return activeAcs
    .map((ac) => {
      const setpoint = Number(ac?.settings?.targetTemperature ?? ac?.settings?.targetTemp ?? 24);
      const gap = Math.abs(temperature - setpoint);
      if (gap <= SUGGESTION_CONFIG.setpointGapMax) return null;
      return makeDeviceSuggestion(ac, {
        id: "device-setpoint-gap",
        severity: "low",
        title: "AC setpoint far from room temperature",
        reason: `${ac.name} is set to ${setpoint}°C while the room is ${temperature}°C, a ${gap.toFixed(1)}°C gap.`,
        actionable: true,
      });
    })
    .filter(Boolean);
};

// Comfort-band breaches are informational at the room level, not tied to one device.
const temperatureOutOfRange = (state) => {
  const temperature = Number(state?.temperature ?? 0);
  if (temperature >= SUGGESTION_CONFIG.comfortMin && temperature <= SUGGESTION_CONFIG.comfortMax) return null;
  const tooHigh = temperature > SUGGESTION_CONFIG.comfortMax;
  return {
    id: "temperature-out-of-range",
    type: "suggestion",
    severity: tooHigh
      ? temperature - SUGGESTION_CONFIG.comfortMax > 4 ? "high" : "medium"
      : SUGGESTION_CONFIG.comfortMin - temperature > 4 ? "high" : "medium",
    title: tooHigh ? "Room is above the comfort range" : "Room is below the comfort range",
    reason: `Temperature is ${temperature}°C, outside the configured comfort range of ${SUGGESTION_CONFIG.comfortMin}–${SUGGESTION_CONFIG.comfortMax}°C.`,
    deviceId: null,
    deviceName: null,
    deviceType: null,
    actionable: true,
  };
};

const humidityOutOfRange = (state) => {
  const humidity = Number(state?.humidity ?? 0);
  if (humidity >= SUGGESTION_CONFIG.humidityMin && humidity <= SUGGESTION_CONFIG.humidityMax) return null;
  const tooHigh = humidity > SUGGESTION_CONFIG.humidityMax;
  return {
    id: "humidity-out-of-range",
    type: "suggestion",
    severity: "medium",
    title: tooHigh ? "Humidity is above the comfort range" : "Humidity is below the comfort range",
    reason: `Humidity is ${humidity}%, outside the configured comfort range of ${SUGGESTION_CONFIG.humidityMin}–${SUGGESTION_CONFIG.humidityMax}%.`,
    deviceId: null,
    deviceName: null,
    deviceType: null,
    // No humidifier/dehumidifier device exists in this twin, so there's no
    // supported action to attach an Apply button to.
    actionable: false,
  };
};

const excessiveEnergyUsage = (state, devices = []) => {
  const energy = Number(state?.energy ?? 0);
  if (energy <= SUGGESTION_CONFIG.highEnergyKw) return null;

  const activeDevices = devices.filter((d) => isDeviceOn(d));
  return {
    id: "excessive-energy-usage",
    type: "suggestion",
    severity: energy > SUGGESTION_CONFIG.highEnergyKw * 1.5 ? "high" : "medium",
    title: "Room is drawing a lot of power",
    reason: `Estimated power draw is ${energy.toFixed(2)} kW across ${activeDevices.length} active device(s), above the ${SUGGESTION_CONFIG.highEnergyKw} kW threshold.`,
    deviceId: null,
    deviceName: null,
    deviceType: null,
    actionable: activeDevices.length > 0,
  };
};

const SUGGESTION_RULES_MULTI = [devicesRunningInEmptyRoom, acSetpointFarFromRoom];
const SUGGESTION_RULES_SINGLE = [temperatureOutOfRange, humidityOutOfRange, excessiveEnergyUsage];

const evaluateSuggestions = (state, devices = []) => {
  const multi = SUGGESTION_RULES_MULTI.flatMap((rule) => rule(state, devices));
  const single = SUGGESTION_RULES_SINGLE.map((rule) => rule(state, devices)).filter(Boolean);
  return [...multi, ...single].sort(
    (a, b) => (severityRank[b.severity] ?? 0) - (severityRank[a.severity] ?? 0)
  );
};

module.exports = {
  INSIGHT_CONFIG,
  SUGGESTION_CONFIG,
  evaluateInsights,
  evaluateSuggestions,
};