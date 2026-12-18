const express = require("express");
const {
  createSensor,
  getSensors,
  getSensor,
  updateSensor,
  deleteSensor,
  addReading
} = require("../controllers/sensorController");

const router = express.Router();

router.post("/:id/readings", addReading);
router.post("/", createSensor);
router.get("/", getSensors);
router.get("/:id", getSensor);
router.put("/:id", updateSensor);
router.delete("/:id", deleteSensor);

module.exports = router;
