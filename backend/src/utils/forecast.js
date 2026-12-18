/**
 * forecast.js — pure, time-stepped prediction from the live room physics model.
 *
 * This is intentionally a linear model: it repeatedly applies computeDeviceImpact()
 * every 15 seconds, using the current room state and active device settings.
 * There is no outside-weather input, no thermal mass model, and no infiltration
 * term, so the curve is a smooth approximation of the room's current control
 * settings rather than a full building-energy simulation.
 */
const { computeDeviceImpact } = require("./physics");

const TICK_SECONDS = 15;

const normalizeState = (state = {}) => ({
  temperature: Number(state.temperature ?? 24),
  humidity: Number(state.humidity ?? 50),
  energy: Number(state.energy ?? 0.35),
  occupancy: Number(state.occupancy ?? 0),
});

const simulate = (state, devices = [], minutes = 60) => {
  const durationMinutes = Number(minutes ?? 0);
  const totalTicks = Math.max(0, Math.ceil((durationMinutes * 60) / TICK_SECONDS));
  const normalizedState = normalizeState(state);
  const record = [];
  let current = { ...normalizedState };

  for (let tick = 0; tick <= totalTicks; tick += 1) {
    record.push({
      t: Number((tick * TICK_SECONDS / 60).toFixed(2)),
      temperature: Number(current.temperature.toFixed(2)),
      humidity: Number(current.humidity.toFixed(1)),
      energy: Number(current.energy.toFixed(2)),
    });

    if (tick === totalTicks) break;

    const next = computeDeviceImpact(current, devices ?? []);
    current = {
      ...current,
      ...next,
      occupancy: current.occupancy ?? 0,
    };
  }

  return record;
};

module.exports = { simulate };
