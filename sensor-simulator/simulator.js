const axios = require("axios");
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const sensorMapPath = path.join(__dirname, "sensors.json");
const BACKEND_URL = (process.env.BACKEND_URL || process.env.API_BASE_URL || "http://localhost:8080").replace(/\/$/, "");
const SIMULATION_INTERVAL_MS = Number(process.env.SIMULATION_INTERVAL_MS || 30000);

const isValidObjectId = (value) => typeof value === "string" && /^[a-fA-F0-9]{24}$/.test(value);

const readSensorMapFile = () => {
  if (!fs.existsSync(sensorMapPath)) {
    throw new Error("sensors.json not found. Run the backend seed with --force first to generate it.");
  }

  try {
    const raw = JSON.parse(fs.readFileSync(sensorMapPath, "utf-8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("sensors.json is invalid.");
    }
    return raw;
  } catch (error) {
    throw new Error(`Unable to load sensors.json: ${error.message}`);
  }
};

const fetchJson = async (url) => {
  const response = await axios.get(url, { timeout: 5000 });
  return response.data;
};

const fetchLiveSensorCatalog = async () => {
  const roomsPayload = await fetchJson(`${BACKEND_URL}/api/rooms`);
  const devicesPayload = await fetchJson(`${BACKEND_URL}/api/devices`);
  const sensorsPayload = await fetchJson(`${BACKEND_URL}/api/sensors`);

  const rooms = roomsPayload?.success ? roomsPayload.data : roomsPayload;
  const devices = devicesPayload?.success ? devicesPayload.data : devicesPayload;
  const sensors = sensorsPayload?.success ? sensorsPayload.data : sensorsPayload;

  if (!Array.isArray(rooms)) throw new Error("Backend /api/rooms did not return a room list");
  if (!Array.isArray(devices)) throw new Error("Backend /api/devices did not return a device list");
  if (!Array.isArray(sensors)) throw new Error("Backend /api/sensors did not return a sensor list");

  const roomById = new Map(rooms.map((room) => [String(room._id), room]));
  const deviceById = new Map(devices.map((device) => [String(device._id), device]));

  const result = {};

  for (const room of rooms) {
    result[room.name] = {
      roomId: String(room._id),
      deskCount: room.deskCount ?? 12,
      appliances: [],
    };

    const roomDeviceIds = new Set(
      devices
        .filter((device) => String(device.roomId) === String(room._id))
        .map((device) => String(device._id))
    );

    for (const sensor of sensors) {
      if (!roomDeviceIds.has(String(sensor.deviceId))) continue;
      const device = deviceById.get(String(sensor.deviceId));
      if (!device) continue;

      if (["temperature", "humidity", "occupancy", "energy"].includes(sensor.type)) {
        result[room.name][sensor.type] = String(sensor._id);
        continue;
      }

      if (sensor.type === "power") {
        const applianceEntry = result[room.name].appliances.find((entry) => String(entry.deviceId) === String(sensor.deviceId));
        if (!applianceEntry) {
          result[room.name].appliances.push({
            name: device.name,
            type: device.type,
            deviceId: String(device._id),
            sensorId: String(sensor._id),
            settingSensorIds: {},
          });
        } else {
          applianceEntry.sensorId = String(sensor._id);
        }
        continue;
      }

      const applianceEntry = result[room.name].appliances.find((entry) => String(entry.deviceId) === String(sensor.deviceId));
      if (!applianceEntry) {
        result[room.name].appliances.push({
          name: device.name,
          type: device.type,
          deviceId: String(device._id),
          sensorId: null,
          settingSensorIds: { [sensor.type]: String(sensor._id) },
        });
      } else {
        applianceEntry.settingSensorIds[sensor.type] = String(sensor._id);
      }
    }
  }

  return result;
};

const validateSensorMap = (sensorMap, liveSensorIds) => {
  const errors = [];

  for (const [roomName, room] of Object.entries(sensorMap)) {
    if (!room || typeof room !== "object") {
      errors.push(`Room ${roomName} does not contain a valid mapping`);
      continue;
    }

    for (const sensorType of ["temperature", "humidity", "occupancy", "energy"]) {
      const sensorId = room[sensorType];
      if (!sensorId) {
        errors.push(`Room ${roomName} missing ${sensorType} sensor ID`);
        continue;
      }
      if (!isValidObjectId(sensorId)) {
        errors.push(`Room ${roomName} has an invalid ${sensorType} sensor ID: ${sensorId}`);
        continue;
      }
      if (!liveSensorIds.has(sensorId)) {
        errors.push(`Room ${roomName} ${sensorType} sensor ID is stale or deleted: ${sensorId}`);
      }
    }

    for (const appliance of room.appliances || []) {
      if (!appliance || typeof appliance !== "object") {
        errors.push(`Room ${roomName} has an invalid appliance entry`);
        continue;
      }

      if (appliance.sensorId && !isValidObjectId(appliance.sensorId)) {
        errors.push(`Room ${roomName} appliance ${appliance.name || "unknown"} has an invalid power sensor ID: ${appliance.sensorId}`);
      }
      if (appliance.sensorId && !liveSensorIds.has(appliance.sensorId)) {
        errors.push(`Room ${roomName} appliance ${appliance.name || "unknown"} power sensor ID is stale or deleted: ${appliance.sensorId}`);
      }

      for (const [settingType, settingId] of Object.entries(appliance.settingSensorIds || {})) {
        if (!isValidObjectId(settingId)) {
          errors.push(`Room ${roomName} appliance ${appliance.name || "unknown"} setting ${settingType} has an invalid sensor ID: ${settingId}`);
          continue;
        }
        if (!liveSensorIds.has(settingId)) {
          errors.push(`Room ${roomName} appliance ${appliance.name || "unknown"} setting ${settingType} sensor ID is stale or deleted: ${settingId}`);
        }
      }
    }
  }

  return errors;
};

const resolveSensorMap = async () => {
  let fileMap;
  try {
    fileMap = readSensorMapFile();
  } catch (error) {
    console.warn(`[SIMULATOR] ${error.message}`);
    fileMap = null;
  }

  let liveMap = null;
  try {
    liveMap = await fetchLiveSensorCatalog();
  } catch (error) {
    if (!fileMap) {
      throw new Error(`Unable to discover live sensor IDs from backend: ${error.message}`);
    }
    console.warn(`[SIMULATOR] Unable to refresh from backend, using cached sensors.json fallback for now.`);
    return fileMap;
  }

  const liveSensorIds = new Set(
    Object.values(liveMap)
      .flatMap((room) => [
        room.temperature,
        room.humidity,
        room.occupancy,
        room.energy,
        ...(room.appliances || []).map((item) => [item.sensorId, ...Object.values(item.settingSensorIds || {})]).flat(),
      ])
      .filter(Boolean)
      .map((id) => String(id))
  );

  if (fileMap) {
    const fileErrors = validateSensorMap(fileMap, liveSensorIds);
    if (fileErrors.length === 0) {
      return fileMap;
    }

    console.warn(`[SIMULATOR] sensors.json is stale: ${fileErrors.slice(0, 3).join("; ")}`);
  }

  console.log("[SIMULATOR] Refreshing sensor map from backend to avoid stale IDs.");
  fs.writeFileSync(sensorMapPath, JSON.stringify(liveMap, null, 2));
  return liveMap;
};

const lastValue = {};

const walkInt = (sensorId, { min, max, maxStep = 1, start }) => {
  const previous = sensorId in lastValue ? lastValue[sensorId] : start ?? min;
  const delta = Math.floor(Math.random() * (2 * maxStep + 1)) - maxStep;
  const next = Math.min(max, Math.max(min, previous + delta));
  lastValue[sensorId] = next;
  return next;
};

const sendReading = async (sensorId, value, label) => {
  if (!sensorId || !isValidObjectId(sensorId)) {
    throw new Error(`Invalid sensor ID for ${label}: ${sensorId}`);
  }

  try {
    const response = await axios.post(`${BACKEND_URL}/api/sensors/${sensorId}/readings`, { value }, { timeout: 5000 });
    console.log(`[SIMULATOR] ${label} → ${value}  (${response.data?.message || "ok"})`);
  } catch (error) {
    const message = error?.response?.data?.message || error.message;
    console.error(`[SIMULATOR] API error for ${label}: ${message}`);
  }
};

const tick = async (sensorMap) => {
  for (const [roomName, room] of Object.entries(sensorMap)) {
    if (!room || !room.occupancy) {
      console.warn(`[SIMULATOR] Skipping room ${roomName}: occupancy sensor is missing or invalid.`);
      continue;
    }

    const deskCount = room.deskCount ?? 12;
    const occupancy = walkInt(room.occupancy, {
      min: 0,
      max: deskCount,
      maxStep: 2,
      start: Math.round(deskCount * 0.5),
    });

    await sendReading(room.occupancy, occupancy, `${roomName} · occupancy`);
  }
};

const run = async () => {
  console.log(`[SIMULATOR] Starting with backend at ${BACKEND_URL}`);

  let sensorMap;
  try {
    sensorMap = await resolveSensorMap();
  } catch (error) {
    console.error(`[SIMULATOR] Sensor discovery failed: ${error.message}`);
    process.exit(1);
  }

  console.log(
    `[SIMULATOR] Occupancy updates run every ${SIMULATION_INTERVAL_MS / 1000}s using current sensor IDs.\n` +
      "Temperature / humidity / energy remain controlled by the backend physics model."
  );

  tick(sensorMap).catch((error) => console.error("[SIMULATOR] Tick failed:", error.message));
  setInterval(() => {
    tick(sensorMap).catch((error) => console.error("[SIMULATOR] Tick failed:", error.message));
  }, Number.isFinite(SIMULATION_INTERVAL_MS) && SIMULATION_INTERVAL_MS > 0 ? SIMULATION_INTERVAL_MS : 30000);
};

run();