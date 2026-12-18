/**
 * deviceSettingsSync.js — one place that translates between the two ways this
 * app stores an appliance's state:
 *
 *   1. Device.settings          (acOn, fanSpeed, brightness, ...)  ← what physics.js,
 *                               roomTick, forecast, insights and recommendations read
 *   2. "power" / setting Sensors (latest SensorReading)             ← what the dashboard
 *                               (applySensorValuesToSettings) and the 3D room read
 *
 * These MUST agree, otherwise the dashboard shows an AC that is "on" while the
 * physics model believes it is "off" (and the room never reacts). controlDevice()
 * already writes both; this module lets every OTHER writer (seed.js, the
 * /sensors/:id/readings endpoint, the repair script) do the same.
 *
 * Pure functions — no Mongo, no Express.
 */

const AC_MODES = ["cool", "heat", "fan", "dry"]; // index = numeric AC_MODE used by sensors

// device.type -> the boolean flag in Device.settings that a "power" sensor drives
const POWER_FLAG = {
  Light: "lightOn",
  AC: "acOn",
  Fan: "fanOn",
  TV: "tvOn",
  "Air Purifier": "purifierOn",
  "CCTV Camera": "cameraOn",
};

// sensor.type -> Device.settings key (+ how to coerce/clamp the raw reading)
const SETTING_SENSORS = {
  brightness: { key: "brightness", coerce: (v) => clamp(Number(v), 0, 100) },
  targetTemperature: { key: "targetTemperature", coerce: (v) => clamp(Number(v), 16, 30) },
  speed: { key: "fanSpeed", coerce: (v) => clamp(Math.round(Number(v)), 0, 5) },
  rotation: { key: "rotation", coerce: (v) => clamp(Number(v), -90, 90) },
  volume: { key: "volume", coerce: (v) => clamp(Number(v), 0, 100) },
  mode: { key: "mode", coerce: (v) => AC_MODES[Number(v)] ?? "cool" },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * settingsPatchFromSensor("AC", "power", 1)  -> { acOn: true }
 * settingsPatchFromSensor("Fan", "speed", 4) -> { fanSpeed: 4 }
 * Returns null when the sensor isn't a device-control sensor (temperature,
 * humidity, occupancy, energy, ...) or the value isn't usable.
 */
const settingsPatchFromSensor = (deviceType, sensorType, value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;

  if (sensorType === "power") {
    const flag = POWER_FLAG[deviceType];
    return flag ? { [flag]: n !== 0 } : null;
  }

  const rule = SETTING_SENSORS[sensorType];
  return rule ? { [rule.key]: rule.coerce(n) } : null;
};

/**
 * Rebuild a device's full settings from the latest reading of each of its
 * sensors. Used by the repair script for databases that were seeded before
 * Device.settings and the sensors were kept in step.
 *
 * sensors   : Sensor docs belonging to THIS device
 * latestMap : { [sensorId]: { value } }  (from getLatestReadingsMap)
 */
const settingsFromSensorReadings = (device, sensors, latestMap) => {
  const settings = {};
  for (const sensor of sensors) {
    const latest = latestMap[String(sensor._id)];
    if (!latest) continue;
    Object.assign(settings, settingsPatchFromSensor(device.type, sensor.type, latest.value));
  }
  return settings;
};

module.exports = { AC_MODES, POWER_FLAG, settingsPatchFromSensor, settingsFromSensorReadings };