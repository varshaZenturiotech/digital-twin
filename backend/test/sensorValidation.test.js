const test = require('node:test');
const assert = require('node:assert/strict');

const { validateSensorValue, buildApiError } = require('../src/utils/validation');

test('validateSensorValue rejects humidity outside 0-100', () => {
  const result = validateSensorValue('humidity', 101);
  assert.equal(result.valid, false);
  assert.match(result.message, /Humidity must be between 0 and 100/i);
});

test('validateSensorValue accepts valid temperature values', () => {
  const result = validateSensorValue('temperature', 23.5);
  assert.equal(result.valid, true);
  assert.equal(result.value, 23.5);
});

test('buildApiError returns a consistent contract', () => {
  const payload = buildApiError('INVALID_SENSOR_VALUE', 'Humidity must be between 0 and 100');
  assert.equal(payload.success, false);
  assert.equal(payload.error, 'INVALID_SENSOR_VALUE');
  assert.match(payload.message, /Humidity must be between 0 and 100/i);
});
