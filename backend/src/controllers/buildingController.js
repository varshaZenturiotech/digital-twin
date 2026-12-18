const Building = require("../models/Building");
const Floor = require("../models/Floor");
const Room = require("../models/Room");
const Device = require("../models/Device");
const Sensor = require("../models/Sensor");
const { getLatestReadingsMap, buildRoomState } = require("../utils/state");

const createBuilding = async (req, res) => {
  try {
    const building = await Building.create(req.body);
    res.status(201).json(building);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getBuildings = async (req, res) => {
  try {
    const buildings = await Building.find();
    res.json(buildings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const getBuilding = async (req, res) => {
  try {
    const building = await Building.findById(req.params.id);
    if (!building) return res.status(404).json({ message: "Building not found" });
    res.json(building);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const updateBuilding = async (req, res) => {
  try {
    const building = await Building.findByIdAndUpdate(req.params.id, req.body, {
      returnDocument: "after",
      runValidators: true
    });
    if (!building) return res.status(404).json({ message: "Building not found" });
    res.json(building);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const deleteBuilding = async (req, res) => {
  try {
    const building = await Building.findByIdAndDelete(req.params.id);
    if (!building) return res.status(404).json({ message: "Building not found" });
    res.json({ message: "Building deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Full Building -> Floor -> Room tree, with each room's live aggregated state attached.
// Powers TwinTree (structure) and Room3D (per-room color/status) in one call.
const getBuildingsTree = async (req, res) => {
  try {
    const [buildings, floors, rooms, devices, sensors, latestMap] = await Promise.all([
      Building.find().lean(),
      Floor.find().lean(),
      Room.find().lean(),
      Device.find().lean(),
      Sensor.find().lean(),
      getLatestReadingsMap()
    ]);

    const sensorsByDevice = {};
    sensors.forEach((sensor) => {
      const key = sensor.deviceId.toString();
      if (!sensorsByDevice[key]) sensorsByDevice[key] = [];
      sensorsByDevice[key].push(sensor);
    });

    const devicesByRoom = {};
    devices.forEach((device) => {
      const key = device.roomId.toString();
      if (!devicesByRoom[key]) devicesByRoom[key] = [];
      devicesByRoom[key].push(device);
    });

    const roomsWithState = rooms.map((room) => {
      const roomDevices = devicesByRoom[room._id.toString()] || [];
      const roomSensors = roomDevices.flatMap(
        (device) => sensorsByDevice[device._id.toString()] || []
      );

      return {
        ...room,
        deviceCount: roomDevices.length,
        sensorCount: roomSensors.length,
        state: buildRoomState(roomSensors, latestMap)
      };
    });

    const roomsByFloor = {};
    roomsWithState.forEach((room) => {
      const key = room.floorId.toString();
      if (!roomsByFloor[key]) roomsByFloor[key] = [];
      roomsByFloor[key].push(room);
    });

    const floorsWithRooms = floors.map((floor) => ({
      ...floor,
      rooms: roomsByFloor[floor._id.toString()] || []
    }));

    const floorsByBuilding = {};
    floorsWithRooms.forEach((floor) => {
      const key = floor.buildingId.toString();
      if (!floorsByBuilding[key]) floorsByBuilding[key] = [];
      floorsByBuilding[key].push(floor);
    });

    const tree = buildings.map((building) => ({
      ...building,
      floors: floorsByBuilding[building._id.toString()] || []
    }));

    res.json(tree);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  createBuilding,
  getBuildings,
  getBuilding,
  updateBuilding,
  deleteBuilding,
  getBuildingsTree
};
