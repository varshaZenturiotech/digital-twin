const test = require('node:test');
const assert = require('node:assert/strict');

const { evaluateSuggestions } = require('../src/utils/insights');
const { evaluateRecommendations, validateRecommendationAction } = require('../src/utils/recommendationEngine');
const { generatePrediction, computeTrendPerMinute } = require('../src/utils/prediction');

test('suggestions: multiple idle devices in an empty room each get their own device-empty-room suggestion', () => {
  const devices = [
    { _id: 'fan1', name: 'Fan 1', type: 'Fan', settings: { fanOn: true, fanSpeed: 3 } },
    { _id: 'fan2', name: 'Fan 2', type: 'Fan', settings: { fanOn: true, fanSpeed: 2 } },
    { _id: 'light1', name: 'Light 1', type: 'Light', settings: { lightOn: true, brightness: 80 } },
    { _id: 'cam1', name: 'CCTV', type: 'CCTV Camera', settings: { cameraOn: true } },
  ];

  const suggestions = evaluateSuggestions({ temperature: 24, humidity: 50, occupancy: 0, energy: 1.2 }, devices);
  const deviceEmptyRoom = suggestions.filter((s) => s.id === 'device-empty-room');

  assert.equal(deviceEmptyRoom.length, 3); // fan1, fan2, light1 — NOT the camera
  assert.ok(deviceEmptyRoom.every((s) => s.deviceId && s.deviceName && s.deviceType));
  assert.ok(deviceEmptyRoom.some((s) => s.deviceName === 'Fan 2')); // not just the first match
});

test('suggestions: temperature and humidity out-of-range are informational, not tied to a device', () => {
  const suggestions = evaluateSuggestions({ temperature: 31, humidity: 70, occupancy: 2, energy: 1.0 }, []);
  const temp = suggestions.find((s) => s.id === 'temperature-out-of-range');
  const humidity = suggestions.find((s) => s.id === 'humidity-out-of-range');

  assert.ok(temp);
  assert.equal(temp.deviceId, null);
  assert.ok(humidity);
  assert.equal(humidity.actionable, false); // no humidifier/dehumidifier device exists
});

test('recommendations: empty room with several active devices produces one combined turn-off recommendation', () => {
  const devices = [
    { _id: 'fan1', name: 'Fan 1', type: 'Fan', settings: { fanOn: true, fanSpeed: 3 } },
    { _id: 'light1', name: 'Light 1', type: 'Light', settings: { lightOn: true, brightness: 100 } },
  ];
  const state = { temperature: 25, humidity: 50, occupancy: 0, energy: 1.5 };

  const recommendations = evaluateRecommendations(state, devices);
  const combined = recommendations.find((r) => r.id === 'turn-off-idle-devices');

  assert.ok(combined);
  assert.equal(combined.devices.length, 2);
  assert.ok(combined.expectedImpact.estimatedPowerReductionKw >= 0);
  assert.equal(combined.actionable, true);
});

test('recommendations: AC setpoint far below room temperature gets nudged, not slammed to max', () => {
  const devices = [
    { _id: 'ac1', name: 'AC 1', type: 'AC', settings: { acOn: true, mode: 'cool', targetTemperature: 18 } },
  ];
  const state = { temperature: 26, humidity: 50, occupancy: 3, energy: 1.8 };

  const recommendations = evaluateRecommendations(state, devices);
  const rec = recommendations.find((r) => r.id === 'optimize-ac-setpoint');

  assert.ok(rec);
  assert.equal(rec.devices[0].current.targetTemperature, 18);
  assert.ok(rec.devices[0].recommended.targetTemperature > 18);
});

test('recommendation safety: rejects an out-of-range setpoint and a device from another room', () => {
  const acDevice = { _id: 'ac1', roomId: 'roomA', type: 'AC', settings: { acOn: true } };

  assert.equal(validateRecommendationAction(null, { acOn: true }).ok, false);
  assert.equal(validateRecommendationAction(acDevice, { targetTemperature: 99 }).ok, false);
  assert.equal(validateRecommendationAction(acDevice, { targetTemperature: 22 }).ok, true);
});

test('predictions: rule-based simulation runs for 15/30/60 minute horizons and is explicitly labeled as non-ML', () => {
  const devices = [
    { _id: 'ac1', name: 'AC 1', type: 'AC', settings: { acOn: true, mode: 'cool', targetTemperature: 20 } },
  ];
  const state = { temperature: 27, humidity: 55, occupancy: 4, energy: 1.4 };

  const prediction = generatePrediction(state, devices, {});

  assert.deepEqual(prediction.predictions.map((p) => p.minutes), [15, 30, 60]);
  assert.match(prediction.method, /rule-based/i);
  assert.match(prediction.method, /not machine learning/i); // explicitly disclaimed, never claimed as ML
});

test('predictions: a comfort-band breach on the way produces a warning', () => {
  const devices = [
    { _id: 'ac1', name: 'AC 1', type: 'AC', settings: { acOn: true, mode: 'heat', targetTemperature: 30 } },
  ];
  const state = { temperature: 25, humidity: 50, occupancy: 2, energy: 1.5 };

  const prediction = generatePrediction(state, devices, {});
  assert.ok(prediction.warnings.some((w) => w.metric === 'temperature'));
});

test('trend detection: needs enough points and enough time span, otherwise falls back to simulation only', () => {
  const now = Date.now();
  const tooFew = [{ value: 24, timestamp: new Date(now) }, { value: 24.5, timestamp: new Date(now + 60000) }];
  assert.equal(computeTrendPerMinute(tooFew), null);

  const enoughData = [
    { value: 24.0, timestamp: new Date(now) },
    { value: 24.3, timestamp: new Date(now + 2 * 60000) },
    { value: 24.7, timestamp: new Date(now + 4 * 60000) },
    { value: 25.1, timestamp: new Date(now + 6 * 60000) },
  ];
  const trend = computeTrendPerMinute(enoughData);
  assert.ok(trend != null && trend > 0);
});