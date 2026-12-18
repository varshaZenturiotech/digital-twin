const test = require('node:test');
const assert = require('node:assert/strict');

const { evaluateInsights } = require('../src/utils/insights');

test('fan on in an empty room produces an energy-saving insight', () => {
  const insights = evaluateInsights(
    { temperature: 24, humidity: 50, occupancy: 0, energy: 0.35 },
    [{ type: 'Fan', settings: { fanOn: true, fanSpeed: 3 } }]
  );

  assert.ok(insights.some((item) => item.id === 'fan-empty-room'));
});

test('ac cooling too aggressively triggers an efficiency suggestion', () => {
  const insights = evaluateInsights(
    { temperature: 31, humidity: 45, occupancy: 1, energy: 0.8 },
    [{ type: 'AC', settings: { acOn: true, mode: 'cool', targetTemperature: 22 } }]
  );

  assert.ok(insights.some((item) => item.id === 'ac-setpoint-gap'));
});

test('full room with no wasteful devices stays quiet', () => {
  const insights = evaluateInsights(
    { temperature: 24, humidity: 50, occupancy: 8, energy: 0.6 },
    [{ type: 'Fan', settings: { fanOn: true, fanSpeed: 3 } }]
  );

  assert.equal(insights.some((item) => item.id === 'fan-empty-room'), false);
});

test('all devices off in a neutral room produces no suggestions', () => {
  const insights = evaluateInsights(
    { temperature: 23, humidity: 50, occupancy: 0, energy: 0.35 },
    []
  );

  assert.equal(insights.length, 0);
});

test('hot room with the AC off suggests cooling', () => {
  const insights = evaluateInsights(
    { temperature: 30, humidity: 52, occupancy: 2, energy: 0.9 },
    [{ type: 'AC', settings: { acOn: false, mode: 'cool', targetTemperature: 24 } }]
  );

  assert.ok(insights.some((item) => item.id === 'temp-above-comfort'));
});
