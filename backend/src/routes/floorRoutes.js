const express = require("express");
const {
  createFloor,
  getFloors,
  getFloor,
  updateFloor,
  deleteFloor
} = require("../controllers/floorController");

const router = express.Router();

router.post("/", createFloor);
router.get("/", getFloors);
router.get("/:id", getFloor);
router.put("/:id", updateFloor);
router.delete("/:id", deleteFloor);

module.exports = router;
