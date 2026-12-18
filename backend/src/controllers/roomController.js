const Room = require("../models/Room");
const Device = require("../models/Device");
const Sensor = require("../models/Sensor");
const SensorReading = require("../models/SensorReading");
const { getLatestReadingsMap, buildRoomState } = require("../utils/state");
const { simulate } = require("../utils/forecast");
const { evaluateInsights, evaluateSuggestions } = require("../utils/insights");
const { evaluateRecommendations, validateRecommendationAction } = require("../utils/recommendationEngine");
const { generatePrediction } = require("../utils/prediction");
const { applyDeviceSettings } = require("./deviceController");

const normalizeMinutes = (value, fallback = 60) => {
  const mins = Number(value ?? fallback);
  if (!Number.isFinite(mins) || mins <= 0) return fallback;
  return Math.min(240, Math.max(5, Math.round(mins)));
};

const matchDeviceForOverride = (devices, key) => {
  const needle = String(key ?? "").trim();
  if (!needle) return null;
  return devices.find((device) => {
    const id = device?._id?.toString();
    if (id && id === needle) return true;
    if (device?.name && device.name.toLowerCase() === needle.toLowerCase()) return true;
    if (device?.name && device.name.toLowerCase() === needle.toLowerCase().replace(/\s+/g, " ")) return true;
    return false;
  }) || null;
};

const buildForecastCurve = (state, devices, minutes, overrides = {}) => {
  const nextDevices = devices.map((device) => {
    const override = overrides[device._id?.toString()] ?? overrides[device.name] ?? null;
    if (!override) return device;
    return {
      ...device,
      settings: {
        ...(device.settings || {}),
        ...override,
      },
    };
  });

  return simulate(state, nextDevices, minutes);
};

const createRoom = async (req, res) => {
  try {
    const room = await Room.create(req.body);
    res.status(201).json(room);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getRooms = async (req, res) => {
  try {
    const filter = req.query.floorId ? { floorId: req.query.floorId } : {};
    const rooms = await Room.find(filter);
    res.json(rooms);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getRoom = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id);
    if (!room) return res.status(404).json({ message: "Room not found" });
    res.json(room);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const updateRoom = async (req, res) => {
  try {
    const room = await Room.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: "after",
      runValidators: true
    });
    if (!room) return res.status(404).json({ message: "Room not found" });
    res.json(room);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const deleteRoom = async (req, res) => {
  try {
    const room = await Room.findByIdAndDelete(req.params.id);
    if (!room) return res.status(404).json({ message: "Room not found" });
    res.json({ message: "Room deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Room + its devices + each device's sensors (with latest reading) + aggregated room state.
// This is what feeds the "click a room -> see its devices/sensors" step of the dashboard.
const getRoomDetail = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const devices = await Device.find({ roomId: room._id }).lean();
    const deviceIds = devices.map((d) => d._id);
    const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
    const sensorIds = sensors.map((s) => s._id);
    const latestMap = await getLatestReadingsMap(sensorIds);

    const sensorsByDevice = {};
    sensors.forEach((sensor) => {
      const key = sensor.deviceId.toString();
      if (!sensorsByDevice[key]) sensorsByDevice[key] = [];
      sensorsByDevice[key].push({
        ...sensor,
        latestReading: latestMap[sensor._id.toString()] || null
      });
    });

    const devicesWithSensors = devices.map((device) => ({
      ...device,
      sensors: sensorsByDevice[device._id.toString()] || []
    }));

    res.json({
      room,
      devices: devicesWithSensors,
      state: buildRoomState(sensors, latestMap)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Just the aggregated current state (temperature/humidity/occupancy/energy) for a room.
const getRoomState = async (req, res) => {
  try {
    const devices = await Device.find({ roomId: req.params.id }).lean();
    const deviceIds = devices.map((d) => d._id);
    const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
    const sensorIds = sensors.map((s) => s._id);
    const latestMap = await getLatestReadingsMap(sensorIds);

    res.json(buildRoomState(sensors, latestMap));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getRoomForecast = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const devices = await Device.find({ roomId: room._id }).lean();
    const deviceIds = devices.map((d) => d._id);
    const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
    const sensorIds = sensors.map((s) => s._id);
    const latestMap = await getLatestReadingsMap(sensorIds);
    const currentState = buildRoomState(sensors, latestMap);
    const minutes = normalizeMinutes(req.query.minutes, 60);

    res.json({
      minutes,
      currentState,
      curve: buildForecastCurve(currentState, devices, minutes, {}),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const postRoomForecast = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const devices = await Device.find({ roomId: room._id }).lean();
    const rawOverrides = req.body?.overrides ?? req.body ?? {};
    const overrides = {};

    Object.entries(rawOverrides).forEach(([key, value]) => {
      const matched = matchDeviceForOverride(devices, key);
      if (!matched) return;
      overrides[matched._id.toString()] = value;
    });

    const deviceIds = devices.map((d) => d._id);
    const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
    const sensorIds = sensors.map((s) => s._id);
    const latestMap = await getLatestReadingsMap(sensorIds);
    const currentState = buildRoomState(sensors, latestMap);
    const minutes = normalizeMinutes(req.query.minutes ?? req.body?.minutes, 60);

    res.json({
      minutes,
      currentState,
      overrides: rawOverrides,
      curve: buildForecastCurve(currentState, devices, minutes, overrides),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getRoomInsights = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const devices = await Device.find({ roomId: room._id }).lean();
    const deviceIds = devices.map((d) => d._id);
    const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
    const sensorIds = sensors.map((s) => s._id);
    const latestMap = await getLatestReadingsMap(sensorIds);
    const state = buildRoomState(sensors, latestMap);

    res.json({
      state,
      insights: evaluateInsights(state, devices),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Shared by the suggestions/recommendations/predictions endpoints below:
// load a room's devices + current aggregated state.
const loadRoomStateAndDevices = async (roomId) => {
  const devices = await Device.find({ roomId }).lean();
  const deviceIds = devices.map((d) => d._id);
  const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
  const sensorIds = sensors.map((s) => s._id);
  const latestMap = await getLatestReadingsMap(sensorIds);
  const state = buildRoomState(sensors, latestMap);
  return { devices, sensors, sensorIds, state };
};

// GET /rooms/:id/suggestions — "what is happening right now?" (informational
// current-state read; see insights.js/evaluateSuggestions).
const getRoomSuggestions = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const { state, devices } = await loadRoomStateAndDevices(room._id);

    res.json({
      state,
      suggestions: evaluateSuggestions(state, devices),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// GET /rooms/:id/recommendations — "what action could improve it?"
// (see recommendationEngine.js). Each recommendation carries a
// simulation-derived expectedImpact; nothing is written to the database here.
const getRoomRecommendations = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const { state, devices } = await loadRoomStateAndDevices(room._id);

    res.json({
      state,
      recommendations: evaluateRecommendations(state, devices),
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// POST /rooms/:id/recommendations/apply
// Body: { deviceId, recommended } — as returned in a recommendation's
// devices[].deviceId / devices[].recommended. Validates the device still
// exists, belongs to this room, and the values are within range (see
// recommendationEngine.js/validateRecommendationAction) before applying it
// through the same path as a manual device control action.
const applyRoomRecommendation = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const { deviceId, recommended } = req.body || {};
    if (!deviceId || !recommended) {
      return res.status(400).json({ message: "deviceId and recommended settings are required." });
    }

    const device = await Device.findById(deviceId).lean();
    if (!device) return res.status(404).json({ message: "Device not found." });
    if (device.roomId.toString() !== room._id.toString()) {
      return res.status(400).json({ message: "Device does not belong to this room." });
    }

    const validation = validateRecommendationAction(device, recommended);
    if (!validation.ok) return res.status(400).json({ message: validation.message });

    const { device: updatedDevice, state } = await applyDeviceSettings(deviceId, recommended);
    res.json({ device: updatedDevice, state });
  } catch (error) {
    res.status(error.status || 500).json({ message: error.message });
  }
};

// GET /rooms/:id/predictions — "what is likely to happen next?" at 15/30/60
// minute horizons, using the existing simulation model plus (when enough
// history exists) a measured trend from recent SensorReadings.
const getRoomPredictions = async (req, res) => {
  try {
    const room = await Room.findById(req.params.id).lean();
    if (!room) return res.status(404).json({ message: "Room not found" });

    const { state, devices, sensors } = await loadRoomStateAndDevices(room._id);

    const since = new Date(Date.now() - 20 * 60 * 1000); // last 20 minutes
    const historyByType = {};
    for (const type of ["temperature", "humidity"]) {
      const sensor = sensors.find((s) => s.type === type);
      if (!sensor) continue;
      const readings = await SensorReading.find({ sensorId: sensor._id, timestamp: { $gte: since } })
        .sort({ timestamp: 1 })
        .lean();
      historyByType[type] = readings.map((r) => ({ value: r.value, timestamp: r.timestamp }));
    }

    const prediction = generatePrediction(state, devices, historyByType);

    // Flow: PREDICTION → POSSIBLE FUTURE PROBLEM → RECOMMENDATION. If a
    // warning was raised, surface the current recommendations too so the
    // UI can offer "consider starting cooling now" alongside it — reusing
    // the same recommendation engine rather than inventing new copy.
    const recommendations = prediction.warnings.length
      ? evaluateRecommendations(state, devices)
      : [];

    res.json({ roomId: room._id, ...prediction, recommendations });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  createRoom,
  getRooms,
  getRoom,
  updateRoom,
  deleteRoom,
  getRoomDetail,
  getRoomState,
  getRoomForecast,
  postRoomForecast,
  getRoomInsights,
  getRoomSuggestions,
  getRoomRecommendations,
  applyRoomRecommendation,
  getRoomPredictions,
};