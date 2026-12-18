const Room = require("../models/Room");
const Device = require("../models/Device");
const Sensor = require("../models/Sensor");
const SensorReading = require("../models/SensorReading");
const { getLatestReadingsMap, buildRoomState } = require("./state");
const { computeDeviceImpact } = require("./physics");
const { getIO } = require("../../socket");

const TICK_TYPES = ["temperature", "humidity", "energy"];
const RECENT_TICK_BY_ROOM = new Map();

const isDuplicateRoomTick = (roomId) => {
  const last = RECENT_TICK_BY_ROOM.get(roomId.toString());
  const now = Date.now();
  if (last && now - last < 1000) {
    return true;
  }
  RECENT_TICK_BY_ROOM.set(roomId.toString(), now);
  return false;
};

const runRoomTick = async () => {
  let rooms = [];

  try {
    rooms = await Room.find().lean();
  } catch (error) {
    console.error("[SIMULATOR] MongoDB error while loading rooms:", error.message);
    return;
  }

  if (!Array.isArray(rooms) || !rooms.length) return;

  const io = getIO();

  for (const room of rooms) {
    if (!room?._id || isDuplicateRoomTick(room._id)) continue;

    try {
      const devices = await Device.find({ roomId: room._id }).lean();
      if (!devices.length) continue;

      const deviceIds = devices.map((d) => d._id);
      const sensors = await Sensor.find({ deviceId: { $in: deviceIds } }).lean();
      const sensorIds = sensors.map((s) => s._id);
      const latestMap = await getLatestReadingsMap(sensorIds);
      const currentState = buildRoomState(sensors, latestMap);

      const newValues = computeDeviceImpact(currentState, devices);
      const now = new Date();
      let wroteAny = false;

      for (const type of TICK_TYPES) {
        const sensor = sensors.find((s) => s.type === type);
        if (!sensor || newValues[type] == null) continue;

        const prev = currentState[type];
        if (prev != null && Math.abs(prev - newValues[type]) < 0.01) continue;

        await SensorReading.create({
          sensorId: sensor._id,
          value: newValues[type],
          timestamp: now,
        });
        wroteAny = true;
      }

      if (!wroteAny) continue;

      const updatedLatestMap = await getLatestReadingsMap(sensorIds);
      const newState = buildRoomState(sensors, updatedLatestMap);
      io?.emit("room:update", { roomId: room._id, state: newState, timestamp: now.toISOString() });
      io?.emit("roomStateUpdated", { roomId: room._id, state: newState, timestamp: now.toISOString() });
    } catch (error) {
      console.error("[SIMULATOR] Room tick failed for room:", room?._id?.toString(), error.message);
    }
  }
};

let intervalHandle = null;

const startRoomTickLoop = (intervalMs = 15000) => {
  const safeInterval = Number.isFinite(Number(intervalMs)) && Number(intervalMs) > 0 ? Number(intervalMs) : 15000;

  if (intervalHandle) {
    clearInterval(intervalHandle);
  }

  intervalHandle = setInterval(() => {
    runRoomTick().catch((err) => console.error("[SIMULATOR] roomTick error:", err.message));
  }, safeInterval);

  console.log(`[SIMULATOR] Started room tick with interval ${safeInterval}ms`);
  return intervalHandle;
};

const stopRoomTickLoop = () => {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = null;
};

module.exports = { runRoomTick, startRoomTickLoop, stopRoomTickLoop };