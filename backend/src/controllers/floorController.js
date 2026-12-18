const Floor = require("../models/Floor");

const createFloor = async (req, res) => {
  try {
    const floor = await Floor.create(req.body);
    res.status(201).json(floor);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getFloors = async (req, res) => {
  try {
    const filter = req.query.buildingId ? { buildingId: req.query.buildingId } : {};
    const floors = await Floor.find(filter);
    res.json(floors);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getFloor = async (req, res) => {
  try {
    const floor = await Floor.findById(req.params.id);
    if (!floor) return res.status(404).json({ message: "Floor not found" });
    res.json(floor);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const updateFloor = async (req, res) => {
  try {
    const floor = await Floor.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: "after",
      runValidators: true
    });
    if (!floor) return res.status(404).json({ message: "Floor not found" });
    res.json(floor);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const deleteFloor = async (req, res) => {
  try {
    const floor = await Floor.findByIdAndDelete(req.params.id);
    if (!floor) return res.status(404).json({ message: "Floor not found" });
    res.json({ message: "Floor deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = { createFloor, getFloors, getFloor, updateFloor, deleteFloor };
