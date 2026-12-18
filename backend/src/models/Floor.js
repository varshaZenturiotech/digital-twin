const mongoose = require("mongoose");

const floorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true
    },

    buildingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Building",
      required: true
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("Floor", floorSchema);