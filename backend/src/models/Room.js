const mongoose = require("mongoose");

const roomSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true
    },

    floorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Floor",
      required: true
    },

    // Number of workstations rendered in the 3D bench layout. Not used by
    // any business logic — purely a hint for the frontend's scene.
    deskCount: {
      type: Number,
      default: 20
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model("Room", roomSchema);