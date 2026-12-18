require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");

const connectDB = require("./config/db");
const Building = require("./models/Building");
const Floor = require("./models/Floor");
const Room = require("./models/Room");
const Device = require("./models/Device");
const Sensor = require("./models/Sensor");
const SensorReading = require("./models/SensorReading");
const { settingsPatchFromSensor } = require("./utils/deviceSettingsSync");

const FORCE_SEED = process.argv.includes("--force") || process.env.SEED_FORCE === "true" || process.env.SEED_FORCE === "1";

const ROOM_SENSOR_TYPES = [
  { type: "temperature", unit: "°C", deviceType: "Climate Unit", initial: 24 },
  { type: "humidity", unit: "%", deviceType: "Climate Unit", initial: 55 },
  { type: "occupancy", unit: "people", deviceType: "Occupancy Counter", initial: null },
  { type: "energy", unit: "kWh", deviceType: "Energy Meter", initial: 1.0 },
];

const AC_MODE = { COOL: 0, HEAT: 1, FAN: 2, DRY: 3 };

const ROOM_APPLIANCES = [
  { type: "Light", count: 9, settings: [{ type: "brightness", unit: "%", initial: 80 }] },
  { type: "AC", count: 2, settings: [{ type: "targetTemperature", unit: "°C", initial: 24 }, { type: "mode", unit: "mode", initial: AC_MODE.COOL }] },
  { type: "Fan", count: 3, settings: [{ type: "speed", unit: "level", initial: 3 }] },
  { type: "TV", count: 1, settings: [] },
  { type: "Air Purifier", count: 1, settings: [] },
  { type: "CCTV Camera", count: 1, settings: [{ type: "rotation", unit: "deg", initial: 0 }] },
];

const FLOOR_DEFS = [{ name: "3rd Floor", rooms: ["Room 308"] }];
const ROOM_DESK_COUNTS = { "Room 308": 20 };

const writeSensorMap = (sensorMap) => {
  const outPath = path.join(__dirname, "../../sensor-simulator/sensors.json");
  fs.writeFileSync(outPath, JSON.stringify(sensorMap, null, 2));
  console.log(`[SEED] Sensor map synced to ${outPath}`);
};

const seed = async () => {
  if (!FORCE_SEED) {
    console.log("[SEED] No destructive seed requested. This script is development-only and requires --force or SEED_FORCE=1.");
    return;
  }

  await connectDB();

  console.log("[SEED] Clearing existing digital twin data...");
  await Promise.all([
    Building.deleteMany({}),
    Floor.deleteMany({}),
    Room.deleteMany({}),
    Device.deleteMany({}),
    Sensor.deleteMany({}),
    SensorReading.deleteMany({}),
  ]);

  const building = await Building.create({
    name: "ZenturioTech",
    address: "Thiruvananthapuram, Kerala",
  });

  const sensorMap = {};

  const seedReading = (sensorId, value) => SensorReading.create({ sensorId, value, timestamp: new Date() });

  for (const floorDef of FLOOR_DEFS) {
    const floor = await Floor.create({ name: floorDef.name, buildingId: building._id });

    for (const roomName of floorDef.rooms) {
      const deskCount = ROOM_DESK_COUNTS[roomName] ?? 12;

      const room = await Room.create({ name: roomName, floorId: floor._id, deskCount });
      sensorMap[roomName] = { roomId: room._id.toString() };
      const devicesByType = {};

      for (const def of ROOM_SENSOR_TYPES) {
        if (!devicesByType[def.deviceType]) {
          devicesByType[def.deviceType] = await Device.create({
            name: `${def.deviceType} — ${roomName}`,
            type: def.deviceType,
            roomId: room._id,
          });
        }

        const device = devicesByType[def.deviceType];
        const sensor = await Sensor.create({
          name: `${def.type} sensor — ${roomName}`,
          type: def.type,
          deviceId: device._id,
          unit: def.unit,
        });

        const initial = def.type === "occupancy" ? Math.round(deskCount * 0.5) : def.initial;
        await seedReading(sensor._id, initial);
        sensorMap[roomName][def.type] = sensor._id.toString();
      }

      sensorMap[roomName].appliances = [];
      for (const appliance of ROOM_APPLIANCES) {
        for (let i = 1; i <= appliance.count; i++) {
          const label = appliance.count > 1 ? `${appliance.type} ${i}` : appliance.type;

          const initialSettings = {
            ...settingsPatchFromSensor(appliance.type, "power", 1),
            ...Object.assign(
              {},
              ...appliance.settings.map((setting) => settingsPatchFromSensor(appliance.type, setting.type, setting.initial))
            ),
          };

          const device = await Device.create({
            name: `${label} — ${roomName}`,
            type: appliance.type,
            roomId: room._id,
            settings: initialSettings,
          });

          const powerSensor = await Sensor.create({
            name: `${label} power`,
            type: "power",
            deviceId: device._id,
            unit: "on/off",
          });
          await seedReading(powerSensor._id, 1);

          const settingSensorIds = {};
          for (const setting of appliance.settings) {
            const settingSensor = await Sensor.create({
              name: `${label} ${setting.type}`,
              type: setting.type,
              deviceId: device._id,
              unit: setting.unit,
            });
            await seedReading(settingSensor._id, setting.initial);
            settingSensorIds[setting.type] = settingSensor._id.toString();
          }

          sensorMap[roomName].appliances.push({
            name: label,
            type: appliance.type,
            sensorId: powerSensor._id.toString(),
            settingSensorIds,
          });
        }
      }

      sensorMap[roomName].deskCount = deskCount;
    }
  }

  writeSensorMap(sensorMap);
  console.log(`Seed complete. Building: ${building.name}`);

  await mongoose.disconnect();
};

seed().catch((error) => {
  console.error("[SEED] Seed failed:", error);
  process.exit(1);
});