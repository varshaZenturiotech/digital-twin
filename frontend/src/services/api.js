import axios from "axios";

// Use Vite env vars; fall back to the local dev backend so nothing breaks
// for developers who haven't created a .env file yet.
const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8080/api";

const API = axios.create({ baseURL: BASE_URL });

// Building -> Floor -> Room tree, each room carrying its live aggregated state.
export const getBuildingsTree = () => API.get("/buildings/tree");

// A room's devices + sensors (with latest reading) + aggregated state.
export const getRoomDetail = (roomId) => API.get(`/rooms/${roomId}/detail`);

// Just a room's aggregated current state.
export const getRoomState = (roomId) => API.get(`/rooms/${roomId}/state`);

// Historical readings for one sensor, oldest first.
export const getSensorHistory = (sensorId) => API.get(`/history/${sensorId}`);

// Future room forecast curve for the current settings.
export const getRoomForecast = (roomId, minutes = 60) =>
  API.get(`/rooms/${roomId}/forecast`, { params: { minutes } });

// Future room forecast curve with temporary overrides; nothing is saved.
export const postRoomForecast = (roomId, overrides = {}, minutes = 60) =>
  API.post(`/rooms/${roomId}/forecast`, { ...overrides, minutes });

// Used by manual testing / tools other than the simulator.
export const addSensorReading = (sensorId, value) =>
  API.post(`/sensors/${sensorId}/readings`, { value });

// Current-state "what's happening now" suggestions for a room.
export const getRoomSuggestions = (roomId) => API.get(`/rooms/${roomId}/suggestions`);

// "What's happening" insights — same endpoint App.jsx used via raw fetch().
export const getRoomInsights = (roomId) => API.get(`/rooms/${roomId}/insights`);

// "What action could improve it?"
export const getRoomRecommendations = (roomId) => API.get(`/rooms/${roomId}/recommendations`);

// Apply one recommended device settings change (validated server-side).
export const applyRoomRecommendation = (roomId, deviceId, recommended) =>
  API.post(`/rooms/${roomId}/recommendations/apply`, { deviceId, recommended });

// "What's likely to happen next?" — 15/30/60 minute predictions.
export const getRoomPredictions = (roomId) => API.get(`/rooms/${roomId}/predictions`);

// Send a control command to a device.
export const controlDevice = (deviceId, settings) =>
  API.post(`/devices/${deviceId}/control`, settings);

export default API;