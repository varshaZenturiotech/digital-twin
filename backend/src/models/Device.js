const mongoose = require("mongoose");

// Per-device control settings. Each device type uses only the fields relevant
// to it; the rest are ignored. This avoids multiple Device sub-schemas while
// keeping a clean API surface for the control endpoint.
const settingsSchema = new mongoose.Schema(
  {
    // AC
    targetTemperature: { type: Number, default: 24 }, // °C setpoint (16–30)
    mode: { type: String, enum: ["cool", "heat", "fan", "auto", "dry"], default: "cool" },
    acOn: { type: Boolean, default: false },

    // Ceiling Fan
    fanSpeed: { type: Number, default: 0 },      // 0 = off, 1–5 = speed level
    fanOn: { type: Boolean, default: false },

    // Light
    brightness: { type: Number, default: 100 },  // 0–100 %
    lightOn: { type: Boolean, default: false },

    // CCTV Camera
    rotation: { type: Number, default: 0 },      // rotation in degrees, -90 to +90
    cameraOn: { type: Boolean, default: false },

    // Air Purifier
    purifierOn: { type: Boolean, default: false },
    purifierSpeed: { type: String, enum: ["low", "medium", "high", "auto"], default: "auto" },

    // TV
    tvOn: { type: Boolean, default: false },
    volume: { type: Number, default: 30 },       // 0–100
  },
  { _id: false }
);

const deviceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    type: { type: String, required: true },
    roomId: { type: mongoose.Schema.Types.ObjectId, ref: "Room", required: true },
    status: { type: String, enum: ["ONLINE", "OFFLINE"], default: "ONLINE" },
    settings: { type: settingsSchema, default: () => ({}) },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Device", deviceSchema);