/**
 * One-off repair: make Device.settings match what the dashboard shows.
 *
 *   npm run sync-settings              # apply
 *   npm run sync-settings -- --dry-run # just print what would change
 *
 * Why: databases seeded before seed.js wrote initial Device.settings have every
 * appliance OFF in Device.settings (schema defaults) while the power/setting
 * sensors say ON. The dashboard reads the sensors; physics, roomTick, forecast,
 * insights and recommendations read Device.settings — so the room never reacted
 * to devices the dashboard showed as running.
 *
 * This copies each device's latest sensor readings into Device.settings. It
 * never touches sensor readings, so history is preserved (unlike re-seeding).
 */
require("dotenv").config({ path: require("path").join(__dirname, "../../.env") });
const mongoose = require("mongoose");

const connectDB = require("../config/db");
const Device = require("../models/Device");
const Sensor = require("../models/Sensor");
const { getLatestReadingsMap } = require("../utils/state");
const { settingsFromSensorReadings } = require("../utils/deviceSettingsSync");

const dryRun = process.argv.includes("--dry-run");

const run = async () => {
  await connectDB();

  const devices = await Device.find().lean();
  const sensors = await Sensor.find({ deviceId: { $in: devices.map((d) => d._id) } }).lean();
  const latestMap = await getLatestReadingsMap(sensors.map((s) => s._id));

  let changed = 0;
  for (const device of devices) {
    const own = sensors.filter((s) => String(s.deviceId) === String(device._id));
    const fromSensors = settingsFromSensorReadings(device, own, latestMap);
    const diff = Object.entries(fromSensors).filter(([key, value]) => device.settings?.[key] !== value);
    if (!diff.length) continue;

    changed += 1;
    console.log(
      `${dryRun ? "[dry-run] " : ""}${device.name}: ` +
        diff.map(([key, value]) => `${key} ${JSON.stringify(device.settings?.[key])} → ${JSON.stringify(value)}`).join(", ")
    );

    if (!dryRun) {
      const $set = Object.fromEntries(diff.map(([key, value]) => [`settings.${key}`, value]));
      await Device.updateOne({ _id: device._id }, { $set });
    }
  }

  console.log(`${dryRun ? "Would update" : "Updated"} ${changed} of ${devices.length} devices.`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("sync-settings failed:", error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});