const Device = require("../models/Device");
const Sensor = require("../models/Sensor");
const SensorReading = require("../models/SensorReading");
const { getIO } = require("../../socket");
const { getLatestReadingsMap, buildRoomState } = require("../utils/state");
const { computeDeviceImpact } = require("../utils/physics");
const { buildApiError, validateSensorValue } = require("../utils/validation");

const DEVICE_SETTING_VALIDATORS = {
  targetTemperature: (value) => validateSensorValue("targetTemperature", value),
  targetTemp: (value) => validateSensorValue("targetTemperature", value),
  mode: (value) => {
    const modes = ["cool", "heat", "fan", "auto", "dry"];
    const normalized = String(value ?? "").toLowerCase();
    if (modes.includes(normalized)) return { valid: true, value: normalized };
    if (Number.isFinite(Number(value)) && modes[Number(value)] !== undefined) return { valid: true, value: modes[Number(value)] };
    return { valid: false, message: "Mode must be one of: cool, heat, fan, auto, dry" };
  },
  acOn: (value) => ({ valid: true, value: Boolean(value) }),
  fanOn: (value) => ({ valid: true, value: Boolean(value) }),
  fanSpeed: (value) => validateSensorValue("speed", value),
  brightness: (value) => validateSensorValue("brightness", value),
  lightOn: (value) => ({ valid: true, value: Boolean(value) }),
  rotation: (value) => validateSensorValue("rotation", value),
  cameraOn: (value) => ({ valid: true, value: Boolean(value) }),
  purifierOn: (value) => ({ valid: true, value: Boolean(value) }),
  purifierSpeed: (value) => {
    const speeds = ["low", "medium", "high", "auto"];
    const normalized = String(value ?? "").toLowerCase();
    if (speeds.includes(normalized)) return { valid: true, value: normalized };
    return { valid: false, message: "Purifier speed must be low, medium, high, or auto" };
  },
  tvOn: (value) => ({ valid: true, value: Boolean(value) }),
  volume: (value) => validateSensorValue("volume", value),
};

const normalizeDeviceSettings = (deviceType, settingsPatch = {}) => {
  const normalized = {};

  for (const [key, rawValue] of Object.entries(settingsPatch || {})) {
    const validator = DEVICE_SETTING_VALIDATORS[key];
    if (!validator) continue;

    const result = validator(rawValue);
    if (!result.valid) {
      throw Object.assign(new Error(result.message), { status: 400, code: "INVALID_DEVICE_SETTING" });
    }

    normalized[key] = result.value;
  }

  if (normalized.targetTemp != null && normalized.targetTemperature == null) {
    normalized.targetTemperature = normalized.targetTemp;
    delete normalized.targetTemp;
  }

  if (normalized.targetTemperature != null && normalized.targetTemp == null) {
    normalized.targetTemperature = Number(normalized.targetTemperature);
  }

  if (normalized.mode != null) normalized.mode = String(normalized.mode).toLowerCase();
  return normalized;
};

const createDevice = async (req, res) => {
  try {
    const device = await Device.create(req.body);
    res.status(201).json({ success: true, data: device });
  } catch (error) {
    res.status(500).json(buildApiError("DEVICE_CREATE_FAILED", error.message, 500));
  }
};

const getDevices = async (req, res) => {
  try {
    const filter = req.query.roomId ? { roomId: req.query.roomId } : {};
    const devices = await Device.find(filter);
    res.json({ success: true, data: devices });
  } catch (error) {
    res.status(500).json(buildApiError("DEVICE_FETCH_FAILED", error.message, 500));
  }
};

const getDevice = async (req, res) => {
  try {
    const device = await Device.findById(req.params.id);
    if (!device) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Device not found", 404));
    res.json({ success: true, data: device });
  } catch (error) {
    res.status(500).json(buildApiError("DEVICE_FETCH_FAILED", error.message, 500));
  }
};

const updateDevice = async (req, res) => {
  try {
    const device = await Device.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: "after",
      runValidators: true,
    });
    if (!device) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Device not found", 404));
    res.json({ success: true, data: device });
  } catch (error) {
    res.status(500).json(buildApiError("DEVICE_UPDATE_FAILED", error.message, 500));
  }
};

const deleteDevice = async (req, res) => {
  try {
    const device = await Device.findByIdAndDelete(req.params.id);
    if (!device) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Device not found", 404));
    res.json({ success: true, data: { message: "Device deleted successfully" } });
  } catch (error) {
    res.status(500).json(buildApiError("DEVICE_DELETE_FAILED", error.message, 500));
  }
};

const applyDeviceSettings = async (deviceId, settingsPatch) => {
  const existingDevice = await Device.findById(deviceId).lean();
  if (!existingDevice) {
    const err = new Error("Device not found");
    err.status = 404;
    err.code = "RESOURCE_NOT_FOUND";
    throw err;
  }

  const normalizedPatch = normalizeDeviceSettings(existingDevice.type, settingsPatch || {});
  const normalizedSettings = {
    ...(existingDevice.settings || {}),
    ...normalizedPatch,
  };

  const device = await Device.findByIdAndUpdate(
    deviceId,
    { $set: { settings: normalizedSettings } },
    { returnDocument: "after", runValidators: true }
  );
  if (!device) {
    const err = new Error("Device not found");
    err.status = 404;
    err.code = "RESOURCE_NOT_FOUND";
    throw err;
  }

  const roomId = device.roomId;
  const allDevices = await Device.find({ roomId }).lean();
  const allSensors = await Sensor.find({ deviceId: { $in: allDevices.map((d) => d._id) } }).lean();
  const allSensorIds = allSensors.map((s) => s._id);
  const latestMap = await getLatestReadingsMap(allSensorIds);
  const currentState = buildRoomState(allSensors, latestMap);
  const newValues = computeDeviceImpact(currentState, allDevices);

  const settingSensorMap = {};
  for (const sensor of allSensors) {
    if (!sensor || !sensor.type) continue;
    if (sensor.deviceId.toString() !== device._id.toString()) continue;
    settingSensorMap[sensor.type] = sensor._id;
  }

  const aliasMap = {
    targetTemp: "targetTemperature",
    targetTemperature: "targetTemperature",
    angle: "rotation",
    rotation: "rotation",
    acOn: "power",
    fanOn: "power",
    lightOn: "power",
    cameraOn: "power",
    purifierOn: "power",
    tvOn: "power",
    fanSpeed: "speed",
    brightness: "brightness",
    mode: "mode",
    purifierSpeed: "purifierSpeed",
  };

  const modeValueMap = {
    cool: 0,
    heat: 1,
    fan: 2,
    auto: 2,
    dry: 3,
  };

  for (const [key, value] of Object.entries(normalizedPatch)) {
    const sensorType = aliasMap[key] ?? key;
    const sensorId = settingSensorMap[sensorType];
    if (!sensorId) continue;

    let normalizedValue = value;
    if (sensorType === "power") normalizedValue = value ? 1 : 0;
    if (sensorType === "mode") normalizedValue = Number(modeValueMap[String(value).toLowerCase()] ?? value);

    await SensorReading.create({
      sensorId,
      value: normalizedValue,
      timestamp: new Date(),
    });
  }

  const typeToWrite = ["temperature", "humidity", "energy"];
  const now = new Date();

  for (const type of typeToWrite) {
    const sensor = allSensors.find((s) => s.type === type);
    if (!sensor || newValues[type] == null) continue;
    await SensorReading.create({
      sensorId: sensor._id,
      value: newValues[type],
      timestamp: now,
    });
  }

  const updatedLatestMap = await getLatestReadingsMap(allSensorIds);
  const newState = buildRoomState(allSensors, updatedLatestMap);

  const io = getIO();
  io?.emit("room:update", { roomId, state: newState, timestamp: now.toISOString() });
  io?.emit("roomStateUpdated", { roomId, state: newState, timestamp: now.toISOString() });
  io?.emit("device:update", { deviceId: device._id, roomId, settings: device.settings, timestamp: now.toISOString() });
  io?.emit("deviceSettingsUpdated", { deviceId: device._id, roomId, settings: device.settings, timestamp: now.toISOString() });

  return { device, state: newState };
};

const controlDevice = async (req, res) => {
  try {
    const { device, state } = await applyDeviceSettings(req.params.id, req.body);
    res.json({ success: true, data: { device, state } });
  } catch (error) {
    console.error("[SIMULATOR] Device state change failed:", error.message);
    res.status(error.status || 500).json(buildApiError(error.code || "DEVICE_CONTROL_FAILED", error.message, error.status || 500));
  }
};

module.exports = {
  createDevice,
  getDevices,
  getDevice,
  updateDevice,
  deleteDevice,
  controlDevice,
  applyDeviceSettings,
};