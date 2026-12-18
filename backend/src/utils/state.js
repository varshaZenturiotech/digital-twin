const SensorReading = require("../models/SensorReading");

const STATE_TYPES = ["temperature", "humidity", "occupancy", "energy"];

const roundMetric = (value, digits = 2) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return value;
  return Number(Number(value).toFixed(digits));
};

// Latest reading per sensor. Pass sensorIds to scope the query (faster for a single room).
const getLatestReadingsMap = async (sensorIds) => {
  const match = sensorIds ? { sensorId: { $in: sensorIds } } : {};

  const latest = await SensorReading.aggregate([
    { $match: match },
    { $sort: { timestamp: -1 } },
    {
      $group: {
        _id: "$sensorId",
        value: { $first: "$value" },
        timestamp: { $first: "$timestamp" }
      }
    }
  ]);

  const map = {};
  latest.forEach((entry) => {
    map[entry._id.toString()] = {
      value: entry.value,
      timestamp: entry.timestamp
    };
  });
  return map;
};

// Aggregates a room's sensors (by sensor.type) into a single current-state object.
// If a room has multiple sensors of the same type, the most recent reading wins.
const buildRoomState = (roomSensors, latestMap) => {
  const byType = {};

  roomSensors.forEach((sensor) => {
    if (!STATE_TYPES.includes(sensor.type)) return;

    const reading = latestMap[sensor._id.toString()];
    if (!reading) return;

    const current = byType[sensor.type];
    if (!current || new Date(reading.timestamp) > new Date(current.timestamp)) {
      byType[sensor.type] = reading;
    }
  });

  const state = {
    temperature: roundMetric(byType.temperature?.value),
    humidity: roundMetric(byType.humidity?.value),
    occupancy: byType.occupancy?.value ?? null,
    energy: roundMetric(byType.energy?.value)
  };

  const timestamps = Object.values(byType).map((r) => new Date(r.timestamp).getTime());
  state.updatedAt = timestamps.length ? new Date(Math.max(...timestamps)) : null;

  return state;
};

module.exports = {
  STATE_TYPES,
  getLatestReadingsMap,
  buildRoomState
};
