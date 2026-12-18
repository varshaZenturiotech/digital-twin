const express = require("express");
const {
  createBuilding,
  getBuildings,
  getBuilding,
  updateBuilding,
  deleteBuilding,
  getBuildingsTree
} = require("../controllers/buildingController");

const router = express.Router();

router.get("/tree", getBuildingsTree);
router.post("/", createBuilding);
router.get("/", getBuildings);
router.get("/:id", getBuilding);
router.put("/:id", updateBuilding);
router.delete("/:id", deleteBuilding);

module.exports = router;
