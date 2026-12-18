/**
 * physics.js — translates device control settings into changes to the four
 * room-level state metrics (temperature, humidity, energy, occupancy).
 *
 * This is intentionally a simple linear model, not a CFD simulation.
 * The goal is a demo that "feels" reactive: AC cooling should visibly lower
 * temperature; fan on should lower humidity slightly; more appliances on
 * should raise energy; etc.
 *
 * baseState    : current { temperature, humidity, energy, occupancy }
 * allDevices   : all Device documents in the room (with .settings populated)
 * returns      : { temperature, humidity, energy } deltas to apply
 */
const normalizeAcMode = (value) => {
  const mode = String(value ?? "cool").toLowerCase();
  if (["cool", "heat", "fan", "dry", "auto"].includes(mode)) return mode;
  if (Number.isFinite(Number(value))) {
    return ["cool", "heat", "fan", "dry"][Number(value)] ?? "cool";
  }
  return "cool";
};

// Idle baseline draw (standby power for room infra) that's always present,
// independent of which appliances are switched on.
const BASE_ENERGY_DRAW = 0.35;

const computeDeviceImpact = (baseState, allDevices) => {
  const base = {
    temperature: baseState.temperature ?? 24,
    humidity: baseState.humidity ?? 55,
    energy: baseState.energy ?? 1.0,
    occupancy: baseState.occupancy ?? 0,
  };

  let tempDelta = 0;
  let humidDelta = 0;
  // Energy is recomputed fresh from what's actually drawing power right now
  // (not accumulated on top of the previous reading) so it always reflects
  // current device state rather than climbing indefinitely.
  let energy = BASE_ENERGY_DRAW;

  for (const device of allDevices) {
    const s = device.settings || {};

    switch (device.type) {
      case "AC": {
        if (!s.acOn) break;

        const mode = normalizeAcMode(s.mode ?? s.modeValue ?? "cool");
        const setpoint = Number(s.targetTemperature ?? s.targetTemp ?? 24);
        // gap > 0: room is warmer than the setpoint. gap < 0: room is colder.
        const gap = base.temperature - setpoint;

        if (mode === "fan") {
          // Fan-only mode just circulates air — no active heating/cooling
          // pull toward the setpoint.
          energy += 0.8;
        } else {
          // cool / heat / dry / auto all actively drive the room toward the
          // setpoint. Using the gap's sign (rather than branching per-mode
          // on which side of the setpoint the room is on) keeps the pull
          // symmetric: an AC set to 19°C moves the room toward 19°C whether
          // the room starts above or below that, in Cool or Heat mode alike.
          const rate = mode === "dry" ? 0.18 : mode === "auto" ? 0.14 : 0.22;
          const maxStep = mode === "dry" ? 1.2 : mode === "auto" ? 0.9 : 1.4;
          tempDelta += Math.sign(-gap) * Math.min(Math.abs(gap) * rate, maxStep);

          if (mode === "cool") {
            humidDelta -= 1.8;
            energy += 1.2;
          } else if (mode === "heat") {
            humidDelta += 0.6;
            energy += 1.1;
          } else if (mode === "dry") {
            humidDelta -= 2.2;
            energy += 1.35;
          } else {
            energy += 1.0; // auto
          }
        }
        break;
      }

      case "Fan": {
        if (s.fanOn) {
          const speed = Number(s.fanSpeed ?? 3);
          const activeSpeed = Math.max(0, speed);
          tempDelta -= activeSpeed * 0.08;
          humidDelta -= activeSpeed * 0.3;
          energy += activeSpeed * 0.18;
        }
        break;
      }

      case "Light": {
        if (s.lightOn) {
          const brightness = Number(s.brightness ?? 100);
          tempDelta += (brightness / 100) * 0.12;
          energy += (brightness / 100) * 0.45;
        }
        break;
      }

      case "Air Purifier": {
        if (s.purifierOn) {
          const speedMap = { low: 0.18, medium: 0.32, high: 0.5, auto: 0.28 };
          const draw = speedMap[String(s.purifierSpeed ?? "auto").toLowerCase()] ?? 0.28;
          energy += draw;
          humidDelta -= 0.35;
        }
        break;
      }

      case "TV": {
        if (s.tvOn) {
          tempDelta += 0.06;
          energy += 0.22;
        }
        break;
      }

      case "CCTV Camera": {
        if (s.cameraOn) {
          energy += 0.08;
        }
        break;
      }

      default:
        break;
    }
  }

  const occupancy = base.occupancy ?? 0;
  const occupancyFactor = occupancy * 0.09;
  energy += occupancyFactor;

  // Body heat + moisture: each person is a small heat/humidity source
  // (roughly 100W of sensible heat and light perspiration/breath moisture
  // for an office setting). This is a soft pull, not a hard override, so
  // AC/fan/dry devices above can still win out against a full room —
  // occupancy just makes their job harder, and an empty room drifts back
  // toward comfortable defaults rather than free-cooling to nothing.
  const crowdPressure = Math.min(occupancy, 15); // diminishing effect past a crowded room
  tempDelta += crowdPressure * 0.035;
  humidDelta += crowdPressure * 0.45;

  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

  // IMPORTANT: don't round here. This function is called once per "tick"
  // (every ~15s from roomTick, or in a loop from forecast.js's simulate()),
  // and each call's return value becomes the NEXT call's input. Rounding to
  // 1 decimal (temperature) or a whole number (humidity) here means any
  // single tick's real delta below that rounding threshold — e.g. an AC
  // whose setpoint is only 0.2°C from the current room temperature — gets
  // thrown away before it can accumulate, so the value gets stuck exactly
  // in place tick after tick even though the AC is genuinely running and
  // genuinely still cooling. Keeping full precision here lets those small
  // deltas compound correctly over many ticks; display-side rounding
  // (StateCards, charts, etc.) already happens independently on the
  // frontend, so nothing downstream needs this to be pre-rounded.
  return {
    temperature: clamp(base.temperature + tempDelta, 18, 35),
    humidity: clamp(base.humidity + humidDelta, 30, 90),
    energy: clamp(energy, 0.1, 12),
  };
};

module.exports = { computeDeviceImpact };