const express = require("express");
const {
  createDevice,
  getDevices,
  getDevice,
  updateDevice,
  deleteDevice,
  controlDevice,
} = require("../controllers/deviceController");

const router = express.Router();

router.post("/", createDevice);
router.get("/", getDevices);
router.get("/:id", getDevice);
router.put("/:id", updateDevice);
router.delete("/:id", deleteDevice);
router.post("/:id/control", controlDevice);  // device control endpoint

module.exports = router;