const express = require("express");
const {
  createRoom,
  getRooms,
  getRoom,
  updateRoom,
  deleteRoom,
  getRoomDetail,
  getRoomState,
  getRoomForecast,
  postRoomForecast,
  getRoomInsights,
  getRoomSuggestions,
  getRoomRecommendations,
  applyRoomRecommendation,
  getRoomPredictions,
} = require("../controllers/roomController");

const router = express.Router();

router.get("/:id/detail", getRoomDetail);
router.get("/:id/state", getRoomState);
router.get("/:id/forecast", getRoomForecast);
router.get("/:id/insights", getRoomInsights); // kept for backward compatibility with the existing InsightsPanel
router.get("/:id/suggestions", getRoomSuggestions);
router.get("/:id/recommendations", getRoomRecommendations);
router.post("/:id/recommendations/apply", applyRoomRecommendation);
router.get("/:id/predictions", getRoomPredictions);
router.post("/:id/forecast", postRoomForecast);
router.post("/", createRoom);
router.get("/", getRooms);
router.get("/:id", getRoom);
router.put("/:id", updateRoom);
router.delete("/:id", deleteRoom);

module.exports = router;