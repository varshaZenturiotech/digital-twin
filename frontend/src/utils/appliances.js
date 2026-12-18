// Shared appliance helpers — used by both AppliancePanel (the controller UI)
// and Room3D (the visual reflection of the same state), so the two never
// disagree about what a device's current settings mean.

export const APPLIANCE_TYPE_LIST = ["Light", "AC", "Fan", "TV", "Air Purifier", "CCTV Camera"];

// Must match backend/src/seed.js's AC_MODE and sensor-simulator/simulator.js's AC_MODE.
export const AC_MODE = { COOL: 0, HEAT: 1, FAN: 2, DRY: 3 };

export const AC_MODE_LABELS = {
  [AC_MODE.COOL]: "Cool",
  [AC_MODE.HEAT]: "Heat",
  [AC_MODE.FAN]: "Fan",
  [AC_MODE.DRY]: "Dry"
};

export const getSensor = (device, type) => device?.sensors?.find((s) => s.type === type);

export const getSensorValue = (device, type, fallback) => {
  const sensor = getSensor(device, type);
  return sensor?.latestReading ? sensor.latestReading.value : fallback;
};

// A device with no power reading yet defaults to "on" so the room doesn't
// look powered-down before the first simulator tick / seed reading lands.
export const isDeviceOn = (device) => {
  if (!device) return true;
  const powerSensor = getSensor(device, "power");
  if (!powerSensor?.latestReading) return true;
  return Boolean(powerSensor.latestReading.value);
};

// Sensor type -> { setting key, coercion }
const SENSOR_SETTING_MAP = {
  power: { key: null }, // handled per device type below
  brightness: { key: "brightness", cast: Number },
  speed: { key: "fanSpeed", cast: Number },
  rotation: { key: "rotation", cast: Number },
  mode: { key: "mode" },
  targetTemperature: { key: "targetTemperature", cast: Number },
  purifierSpeed: { key: "purifierSpeed" },
  volume: { key: "volume", cast: Number },
};

const POWER_SETTING_BY_TYPE = {
  Light: "lightOn",
  Fan: "fanOn",
  AC: "acOn",
  "CCTV Camera": "cameraOn",
  "Air Purifier": "purifierOn",
  TV: "tvOn",
};

const normalizeModeValue = (value) => {
  if (typeof value === "string") return value;
  const map = { 0: "cool", 1: "heat", 2: "fan", 3: "dry" };
  return map[Number(value)] ?? "cool";
};

/** Merge a device's latest sensor readings into its settings object. */
export const applySensorValuesToSettings = (device) => {
  const settings = { ...(device?.settings ?? {}) };
  const sensors = device?.sensors ?? [];
  const latest = {};
  sensors.forEach((s) => {
    if (s?.latestReading != null) latest[s.type] = s.latestReading.value;
  });

  const powerKey = POWER_SETTING_BY_TYPE[device?.type];
  if (powerKey && latest.power != null) settings[powerKey] = Boolean(Number(latest.power));

  for (const [sensorType, cfg] of Object.entries(SENSOR_SETTING_MAP)) {
    if (!cfg.key) continue;
    if (latest[sensorType] == null) continue;
    const raw = latest[sensorType];
    settings[cfg.key] =
      sensorType === "mode" ? normalizeModeValue(raw) : cfg.cast ? cfg.cast(raw) : raw;
  }
  return settings;
};