const mongoose = require("mongoose");

const sensorReadingSchema = new mongoose.Schema(
  {
    sensorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Sensor",
      required: true,
      index: true
    },

    value: {
      type: Number,
      required: true
    },

    timestamp: {
      type: Date,
      default: Date.now,
      index: true
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model(
  "SensorReading",
  sensorReadingSchema
);