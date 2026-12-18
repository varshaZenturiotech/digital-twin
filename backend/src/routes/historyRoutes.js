const express = require("express");
const { getSensorHistory } = require("../controllers/historyController");

const router = express.Router();

router.get("/:sensorId", getSensorHistory);

module.exports = router;
