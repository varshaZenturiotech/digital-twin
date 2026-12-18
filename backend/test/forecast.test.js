const test = require('node:test');
const assert = require('node:assert/strict');

const { simulate } = require('../src/utils/forecast');

test('AC cools toward setpoint over a 60 minute forecast', () => {
  const start = { temperature: 26, humidity: 52, energy: 0.35, occupancy: 0 };
  const devices = [{
    type: 'AC',
    settings: {
      acOn: true,
      mode: 'cool',
      targetTemperature: 22,
    },
  }];

  const curve = simulate(start, devices, 60);

  assert.equal(curve[0].t, 0);
  assert.equal(curve[curve.length - 1].t, 60);
  assert.ok(curve[0].temperature > curve[curve.length - 1].temperature);
  assert.ok(curve[curve.length - 1].temperature < 23.5);
  assert.ok(curve[curve.length - 1].temperature > 20.5);
});

test('idle room stays approximately flat when all devices are off', () => {
  const start = { temperature: 24, humidity: 50, energy: 0.35, occupancy: 0 };
  const curve = simulate(start, [], 60);
  const end = curve[curve.length - 1];

  assert.ok(Math.abs(end.temperature - start.temperature) < 0.2, 'temperature should remain nearly unchanged');
  assert.ok(Math.abs(end.humidity - start.humidity) < 1, 'humidity should remain nearly unchanged');
  assert.ok(Math.abs(end.energy - start.energy) < 0.05, 'energy should remain nearly unchanged');
});
