const test = require('node:test');
const assert = require('node:assert/strict');
const { settingsPatchFromSensor, settingsFromSensorReadings } = require('../src/utils/deviceSettingsSync');
const { computeDeviceImpact } = require('../src/utils/physics');

test('power sensors map to the right on/off flag per device type', () => {
  assert.deepEqual(settingsPatchFromSensor('AC', 'power', 1), { acOn: true });
  assert.deepEqual(settingsPatchFromSensor('Fan', 'power', 0), { fanOn: false });
  assert.deepEqual(settingsPatchFromSensor('Light', 'power', 1), { lightOn: true });
  assert.deepEqual(settingsPatchFromSensor('Air Purifier', 'power', 1), { purifierOn: true });
  assert.deepEqual(settingsPatchFromSensor('CCTV Camera', 'power', 1), { cameraOn: true });
  assert.equal(settingsPatchFromSensor('Climate Unit', 'power', 1), null);
});

test('setting sensors map to Device.settings keys, coerced and clamped', () => {
  assert.deepEqual(settingsPatchFromSensor('AC', 'targetTemperature', 22), { targetTemperature: 22 });
  assert.deepEqual(settingsPatchFromSensor('AC', 'targetTemperature', 99), { targetTemperature: 30 });
  assert.deepEqual(settingsPatchFromSensor('AC', 'mode', 1), { mode: 'heat' });
  assert.deepEqual(settingsPatchFromSensor('AC', 'mode', 3), { mode: 'dry' });
  assert.deepEqual(settingsPatchFromSensor('Fan', 'speed', 4), { fanSpeed: 4 });
  assert.deepEqual(settingsPatchFromSensor('Light', 'brightness', 80), { brightness: 80 });
});

test('room-level sensors and junk values are ignored', () => {
  for (const type of ['temperature', 'humidity', 'occupancy', 'energy']) {
    assert.equal(settingsPatchFromSensor('AC', type, 25), null);
  }
  assert.equal(settingsPatchFromSensor('AC', 'power', NaN), null);
  assert.equal(settingsPatchFromSensor('AC', 'power', 'abc'), null);
});

test('settings rebuilt from sensors make the physics model see an AC that the dashboard shows as on', () => {
  const device = { _id: 'd1', type: 'AC' };
  const sensors = [
    { _id: 's1', type: 'power' },
    { _id: 's2', type: 'targetTemperature' },
    { _id: 's3', type: 'mode' },
  ];
  const latest = { s1: { value: 1 }, s2: { value: 22 }, s3: { value: 0 } };
  const settings = settingsFromSensorReadings(device, sensors, latest);
  assert.deepEqual(settings, { acOn: true, targetTemperature: 22, mode: 'cool' });

  const before = computeDeviceImpact({ temperature: 26, humidity: 55, energy: 1, occupancy: 0 }, [{ type: 'AC', settings: {} }]);
  const after = computeDeviceImpact({ temperature: 26, humidity: 55, energy: 1, occupancy: 0 }, [{ type: 'AC', settings }]);
  assert.equal(before.temperature, 26); // AC "off" in the DB -> nothing happens (the bug)
  assert.ok(after.temperature < 26); // AC on at 22 -> room cools
});