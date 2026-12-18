const Sensor = require("../models/Sensor");
const Device = require("../models/Device");
const SensorReading = require("../models/SensorReading");
const { getIO } = require("../../socket");
const { getLatestReadingsMap, buildRoomState } = require("../utils/state");
const { settingsPatchFromSensor } = require("../utils/deviceSettingsSync");
const { validateSensorValue, buildApiError } = require("../utils/validation");

const emitSocketEvent = (event, payload) => {
  const io = getIO();
  if (!io) return;

  io.emit(event, payload);
};

const createSensor = async (req, res) => {
  try {
    const sensor = await Sensor.create(req.body);
    res.status(201).json({ success: true, data: sensor });
  } catch (error) {
    res.status(500).json(buildApiError("SENSOR_CREATE_FAILED", error.message, 500));
  }
};

const getSensors = async (req, res) => {
  try {
    const filter = req.query.deviceId ? { deviceId: req.query.deviceId } : {};
    const sensors = await Sensor.find(filter);
    res.json({ success: true, data: sensors });
  } catch (error) {
    res.status(500).json(buildApiError("SENSOR_FETCH_FAILED", error.message, 500));
  }
};

const getSensor = async (req, res) => {
  try {
    const sensor = await Sensor.findById(req.params.id);
    if (!sensor) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Sensor not found", 404));
    res.json({ success: true, data: sensor });
  } catch (error) {
    res.status(500).json(buildApiError("SENSOR_FETCH_FAILED", error.message, 500));
  }
};

const updateSensor = async (req, res) => {
  try {
    const sensor = await Sensor.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: "after",
      runValidators: true,
    });
    if (!sensor) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Sensor not found", 404));
    res.json({ success: true, data: sensor });
  } catch (error) {
    res.status(500).json(buildApiError("SENSOR_UPDATE_FAILED", error.message, 500));
  }
};

const deleteSensor = async (req, res) => {
  try {
    const sensor = await Sensor.findByIdAndDelete(req.params.id);
    if (!sensor) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Sensor not found", 404));
    res.json({ success: true, data: { message: "Sensor deleted successfully" } });
  } catch (error) {
    res.status(500).json(buildApiError("SENSOR_DELETE_FAILED", error.message, 500));
  }
};

const addReading = async (req, res) => {
  try {
    const sensor = await Sensor.findById(req.params.id);
    if (!sensor) return res.status(404).json(buildApiError("RESOURCE_NOT_FOUND", "Sensor not found", 404));

    const { value } = req.body;
    const validation = validateSensorValue(sensor.type, value, {
      roomCapacity: req.body?.roomCapacity,
    });

    if (!validation.valid) {
      return res.status(400).json(buildApiError("INVALID_SENSOR_VALUE", validation.message, 400));
    }

    const timestamp = new Date();
    const reading = await SensorReading.create({
      sensorId: sensor._id,
      value: validation.value,
      timestamp,
    });

    const device = await Device.findById(sensor.deviceId);
    const roomId = device ? device.roomId : null;

    let syncedSettings = null;
    const settingsPatch = device ? settingsPatchFromSensor(device.type, sensor.type, validation.value) : null;
    if (settingsPatch) {
      const $set = Object.fromEntries(
        Object.entries(settingsPatch).map(([key, val]) => [`settings.${key}`, val])
      );
      const updatedDevice = await Device.findByIdAndUpdate(device._id, { $set }, { returnDocument: "after" }).lean();
      syncedSettings = updatedDevice?.settings ?? null;
    }

    let roomState = null;
    if (roomId) {
      const roomDevices = await Device.find({ roomId });
      const roomDeviceIds = roomDevices.map((d) => d._id);
      const roomSensors = await Sensor.find({ deviceId: { $in: roomDeviceIds } }).lean();
      const roomSensorIds = roomSensors.map((s) => s._id);
      const latestMap = await getLatestReadingsMap(roomSensorIds);
      roomState = buildRoomState(roomSensors, latestMap);
    }

    const payload = {
      sensorId: sensor._id,
      deviceId: sensor.deviceId,
      roomId,
      sensorType: sensor.type,
      type: sensor.type,
      value: validation.value,
      timestamp: timestamp.toISOString(),
    };

    emitSocketEvent("sensor:update", payload);
    emitSocketEvent("sensorReadingAdded", payload);

    if (syncedSettings) {
      const devicePayload = { deviceId: device._id, roomId, settings: syncedSettings, timestamp: timestamp.toISOString() };
      emitSocketEvent("device:update", devicePayload);
      emitSocketEvent("deviceSettingsUpdated", devicePayload);
    }

    if (roomId && roomState) {
      const roomPayload = { roomId, state: roomState, timestamp: timestamp.toISOString() };
      emitSocketEvent("room:update", roomPayload);
      emitSocketEvent("roomStateUpdated", roomPayload);
    }

    res.status(201).json({
      success: true,
      data: {
        message: "Reading recorded",
        reading,
        roomState,
      },
    });
  } catch (error) {
    console.error("[SIMULATOR] API error:", error.message);
    res.status(500).json(buildApiError("READING_WRITE_FAILED", "Failed to record reading", 500));
  }
};

module.exports = {
  createSensor,
  getSensors,
  getSensor,
  updateSensor,
  deleteSensor,
  addReading,
};