import { useCallback, useEffect, useState } from "react";
import {
  getRoomInsights,
  getRoomRecommendations,
  getRoomPredictions,
} from "../services/api";

// How often suggestions / recommendations / predictions are refreshed
// while a room is selected.
const REFRESH_MS = 15000;

export default function useRoomInsights(selectedRoomId) {
  const [insights, setInsights] = useState([]);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState("");

  const [recommendations, setRecommendations] = useState([]);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState("");

  const [prediction, setPrediction] = useState(null);
  const [predictionsLoading, setPredictionsLoading] = useState(false);
  const [predictionsError, setPredictionsError] = useState("");

  const refreshInsights = useCallback(async () => {
    if (!selectedRoomId) {
      setInsights([]);
      setInsightsError("");
      setInsightsLoading(false);
      return;
    }
    setInsightsLoading(true);
    setInsightsError("");
    try {
      const response = await getRoomInsights(selectedRoomId);
      setInsights(response?.data?.insights ?? []);
    } catch (error) {
      console.error("Failed to load room insights:", error);
      setInsights([]);
      setInsightsError("Suggestions are temporarily unavailable.");
    } finally {
      setInsightsLoading(false);
    }
  }, [selectedRoomId]);

  const refreshRecommendations = useCallback(async () => {
    if (!selectedRoomId) {
      setRecommendations([]);
      setRecommendationsLoading(false);
      return;
    }
    setRecommendationsLoading(true);
    try {
      const response = await getRoomRecommendations(selectedRoomId);
      setRecommendations(response?.data?.recommendations ?? []);
      setRecommendationsError("");
    } catch (error) {
      console.error("Failed to load recommendations:", error);
      setRecommendationsError("Recommendations are temporarily unavailable.");
    } finally {
      setRecommendationsLoading(false);
    }
  }, [selectedRoomId]);

  const refreshPredictions = useCallback(async () => {
    if (!selectedRoomId) {
      setPrediction(null);
      setPredictionsLoading(false);
      return;
    }
    setPredictionsLoading(true);
    try {
      const response = await getRoomPredictions(selectedRoomId);
      setPrediction(response?.data ?? null);
      setPredictionsError("");
    } catch (error) {
      console.error("Failed to load predictions:", error);
      setPredictionsError("Predictions are temporarily unavailable.");
    } finally {
      setPredictionsLoading(false);
    }
  }, [selectedRoomId]);

  const refreshAll = useCallback(
    () => Promise.all([refreshInsights(), refreshRecommendations(), refreshPredictions()]),
    [refreshInsights, refreshRecommendations, refreshPredictions]
  );

  useEffect(() => {
    if (!selectedRoomId) return undefined;
    const first = setTimeout(refreshAll, 0);
    const interval = setInterval(refreshAll, REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [selectedRoomId, refreshAll]);

  return {
    insights, insightsLoading, insightsError, refreshInsights,
    recommendations, recommendationsLoading, recommendationsError, refreshRecommendations,
    prediction, predictionsLoading, predictionsError, refreshPredictions,
    refreshAllInsights: refreshAll,
  };
}