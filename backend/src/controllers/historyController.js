const SensorReading = require("../models/SensorReading");

// Historical readings for a single sensor, oldest first — feeds TemperatureChart etc.
const getSensorHistory = async (req, res) => {
  try {
    const readings = await SensorReading.find({ sensorId: req.params.sensorId }).sort({
      timestamp: 1
    });

    res.json(readings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = { getSensorHistory };
