// roomClimate.js
// ---------------------------------------------------------------------------
// A small, dependency-free "reduced-order" climate model for ONE room.
//
// It turns what the twin already knows (room.state + each device's settings)
// into three continuous 3D fields that the Windy-style layer can draw:
//
//   • velocity  v(x,y,z)  m/s   → animated airflow particles + wind heat-map
//   • temperature T(x,y,z) °C   → temperature heat-map
//   • humidity   RH(x,y,z) %    → humidity heat-map
//
// IMPORTANT: this is NOT CFD. It is a physically-motivated sketch: AC jets
// that droop when cold, ceiling-fan downwash + floor spread, an air-purifier
// plume, thermal plumes over people. Temperature/humidity are anchored so their
// average over the room always equals the live value from room.state — the
// spatial *pattern* is modelled, the *level* is real. When you later have
// several real sensors per room, swap sampleTemperature/sampleHumidity for an
// interpolation of those readings and everything else keeps working.
//
// All coordinates are ROOM-LOCAL metres (same frame as RoomShell in Room3D.jsx):
//   x: -w/2 … +w/2   y: 0 (floor) … h (ceiling)   z: -d/2 … +d/2
// ---------------------------------------------------------------------------

/* ───────────────────────── geometry (mirrors Room3D.jsx) ───────────────────────── */

export const ROOM = { w: 9.4, d: 9.6, h: 2.9 };

const FRONT_Z = ROOM.d / 2 - 1.1; // 3.7
const ROWS_Z = -1.56;

// Same anchor points Room3D uses to place the meshes — keep the two in sync.
const FAN_POSITIONS = [
  [-ROOM.w / 4, ROOM.h - 0.18, FRONT_Z - 1.5],
  [ROOM.w / 4, ROOM.h - 0.18, FRONT_Z - 1.5],
  [-ROOM.w / 4, ROOM.h - 0.18, ROWS_Z],
];
const AC_UNITS = [
  { pos: [1.5, 2.8, ROOM.d / 2 - 0.08], dir: [0, -1] }, // blows toward -z
  { pos: [ROOM.w / 2 - 0.08, 2.8, FRONT_Z - 2.4], dir: [-1, 0] }, // blows toward -x
];
const PURIFIER_POS = [0.4, 0, ROOM.d / 2 - 0.5];
const TV_POS = [0, 1.7, ROOM.d / 2 - 0.05];
const LIGHT_GRID_X = [-2.8, 0, 2.8];
const LIGHT_GRID_Z = [-3.0, 0, 3.0];

// Where people sit (the chair, not the desk). Mirrors WallBench / CenterIsland.
const SEAT_SPACING = 1.32;
const buildSeats = (seatCount = 20) => {
  const side = Math.min(5, Math.round(seatCount * 0.25));
  const center = Math.max(0, seatCount - side * 2);
  const seats = [];
  const zs = (n) => Array.from({ length: n }, (_, i) => ROWS_Z + (i - (n - 1) / 2) * SEAT_SPACING);
  zs(side).forEach((z) => seats.push({ x: -ROOM.w / 2 + 0.325 + 0.62, z }));
  zs(side).forEach((z) => seats.push({ x: ROOM.w / 2 - 0.325 - 0.62, z }));
  const perCol = Math.ceil(center / 2);
  zs(perCol).forEach((z, i) => {
    if (i < center) seats.push({ x: -0.32 - 0.62, z });
  });
  zs(perCol).forEach((z, i) => {
    if (perCol + i < center) seats.push({ x: 0.32 + 0.62, z });
  });
  return seats;
};

// Deterministic shuffle so "3 people in the room" always means the same 3 seats
// (people don't teleport every time occupancy ticks).
const seededOrder = (n) => {
  const idx = Array.from({ length: n }, (_, i) => i);
  let s = 1337;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
};

/* ───────────────────────── small math helpers ───────────────────────── */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const g2 = (r2, s) => Math.exp(-r2 / (s * s)); // gaussian on squared distance

/* ───────────────────────── device → model ───────────────────────── */

const readSetting = (device, keys, fallback) => {
  for (const k of keys) {
    const v = device?.settings?.[k];
    if (v != null) return v;
  }
  return fallback;
};

const acModeName = (v) => {
  if (typeof v === "string") return v.toLowerCase();
  return ["cool", "heat", "fan", "dry"][Number(v)] ?? "cool";
};

const trailingNumber = (device) => {
  const m = device?.name?.match(/(\d+)$/);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
};

/**
 * @param state    room.state  → { temperature, humidity, occupancy, ... }
 * @param devices  device list with .type and .settings (as App.jsx builds them)
 * @param opts     { seatCount }
 * @returns model object, or null when there's no usable live data yet
 */
export function buildClimateModel(state, devices = [], opts = {}) {
  const meanT = state?.temperature;
  if (meanT == null) return null;
  const meanRH = state?.humidity ?? 55;

  const byType = (t) => devices.filter((d) => d.type === t);

  const acs = AC_UNITS.map((unit, i) => {
    const dev = byType("AC")[i];
    const on = dev ? Boolean(readSetting(dev, ["acOn"], false)) : false;
    const mode = acModeName(readSetting(dev, ["mode"], "cool"));
    const setpoint = Number(readSetting(dev, ["targetTemperature", "targetTemp"], 24));
    const strength = !on ? 0 : mode === "fan" ? 0.55 : mode === "dry" ? 0.8 : 1;
    // Cold air is denser and sinks; warm air (heat mode) stays up.
    const sink = mode === "heat" ? -0.012 : mode === "fan" ? 0.008 : 0.03;
    // Peak temperature anomaly right at the outlet, scaled by how far the room is from setpoint.
    let dT = 0;
    if (on && mode === "cool") dT = -clamp(meanT - setpoint + 2.5, 1.2, 6.5);
    else if (on && mode === "dry") dT = -clamp(meanT - setpoint + 1.5, 0.8, 4);
    else if (on && mode === "heat") dT = clamp(setpoint - meanT + 3, 1.2, 8);
    const dRH = !on ? 0 : mode === "dry" ? -7 : mode === "cool" ? -3.5 : mode === "heat" ? 1.5 : 0;
    return {
      x: unit.pos[0], y: unit.pos[1], z: unit.pos[2],
      dx: unit.dir[0], dz: unit.dir[1],
      on, mode, setpoint, strength, sink, dT, dRH,
    };
  });

  const fans = FAN_POSITIONS.map((pos, i) => {
    const dev = byType("Fan")[i];
    const on = dev ? Boolean(readSetting(dev, ["fanOn"], false)) : false;
    const speed = Number(readSetting(dev, ["fanSpeed"], 3));
    return { x: pos[0], y: pos[1], z: pos[2], on, u: on ? clamp(speed, 0, 5) / 5 : 0 };
  });

  const lightDevs = [...byType("Light")].sort((a, b) => trailingNumber(a) - trailingNumber(b));
  const lights = [];
  LIGHT_GRID_X.forEach((x, xi) =>
    LIGHT_GRID_Z.forEach((z, zi) => {
      const dev = lightDevs[xi * 3 + zi];
      const on = dev ? Boolean(readSetting(dev, ["lightOn"], false)) : false;
      const brightness = Number(readSetting(dev, ["brightness"], 100));
      lights.push({ x, y: ROOM.h - 0.04, z, on, k: on ? clamp(brightness, 0, 100) / 100 : 0 });
    })
  );

  const pDev = byType("Air Purifier")[0];
  const pOn = pDev ? Boolean(readSetting(pDev, ["purifierOn"], false)) : false;
  const pSpeedName = String(readSetting(pDev, ["purifierSpeed"], "auto")).toLowerCase();
  const purifier = {
    x: PURIFIER_POS[0], y: PURIFIER_POS[1], z: PURIFIER_POS[2],
    on: pOn,
    u: !pOn ? 0 : ({ low: 0.5, medium: 0.75, high: 1, auto: 0.7 }[pSpeedName] ?? 0.7),
  };

  const tvDev = byType("TV")[0];
  const tv = { x: TV_POS[0], y: TV_POS[1], z: TV_POS[2], on: tvDev ? Boolean(readSetting(tvDev, ["tvOn"], false)) : false };

  const seats = buildSeats(opts.seatCount ?? 20);
  const order = seededOrder(seats.length);
  const occupancy = clamp(Math.round(state?.occupancy ?? 0), 0, seats.length);
  const people = order.slice(0, occupancy).map((i) => seats[i]);

  // How much the ceiling fans mix the room — flattens temperature/humidity contrast.
  const mixing = clamp(1 - 0.16 * fans.reduce((s, f) => s + f.u, 0), 0.45, 1);

  const model = { meanT, meanRH, occupancy, acs, fans, lights, purifier, tv, people, mixing, seats };
  model.tOffset = 0;
  model.rhOffset = 0;
  // Anchor the field so its volume-average equals the live sensor value.
  model.tOffset = -volumeMean(model, rawTemperature);
  model.rhOffset = -volumeMean(model, rawHumidity);
  return model;
}

/* ───────────────────────── velocity field ───────────────────────── */

// Jet from a wall-mounted AC. Returns the envelope (0..1) and fills `out` with velocity.
function acJet(ac, x, y, z, out) {
  if (ac.strength <= 0) return 0;
  const dx = x - ac.x, dz = z - ac.z;
  const s = dx * ac.dx + dz * ac.dz;
  if (s < -0.2) return 0;
  const sp = Math.max(s, 0);
  const px = dx - s * ac.dx, pz = dz - s * ac.dz;
  const centerY = ac.y - 0.12 - (0.1 * sp + ac.sink * sp * sp); // louvre angle + buoyant droop
  const ey = y - centerY;
  const b = 0.35 + 0.24 * sp; // jet half-width grows with distance
  const env = Math.exp(-(px * px + pz * pz + ey * ey) / (b * b));
  const U = 2.4 * ac.strength * (0.8 / (0.8 + sp)) * env;
  out[0] += ac.dx * U;
  out[2] += ac.dz * U;
  out[1] += U * -(0.1 + 2 * ac.sink * sp);

  // Slow return flow: below/beside the jet, air drifts back to the AC wall and climbs.
  const gate = smooth(0.4, 2.4, sp) * (1 - smooth(6, 9.6, sp));
  const back = 0.2 * ac.strength * (1 - env) * gate * Math.exp(-y / 1.3);
  out[0] -= ac.dx * back;
  out[2] -= ac.dz * back;
  out[1] += 0.22 * ac.strength * (1 - env) * Math.exp(-sp / 0.9) * smooth(0.1, 0.6, y) * (1 - smooth(2.3, 2.8, y));
  return env;
}

function fanFlow(f, x, y, z, out) {
  if (f.u <= 0) return;
  const hgt = f.y - y;
  if (hgt < -0.15) return;
  const dx = x - f.x, dz = z - f.z;
  const r = Math.hypot(dx, dz) + 1e-6;
  const rx = dx / r, rz = dz / r;
  const U = 1.4 * f.u;

  const R = 0.6 + 0.3 * Math.max(hgt, 0);
  const down = -U * Math.exp(-(r * r) / (R * R)) * (0.55 + 0.45 * Math.exp(-Math.max(hgt, 0) / 1.3));
  // floor spread (radial outflow hugging the floor)
  const spread = U * 0.6 * Math.exp(-y / 0.45) * (r / (r + 0.35)) * Math.exp(-(r * r) / 7);
  // outer return: rising at the ring, drawn back toward the axis high up
  const ring = Math.exp(-((r - 2.0) * (r - 2.0)) / 0.55);
  const rise = U * 0.24 * ring * smooth(0.3, 1.2, y);
  const inward = -U * 0.28 * ring * smooth(1.8, 2.6, y);
  const swirl = U * 0.3 * Math.exp(-(r * r) / 1.5) * Math.exp(-Math.max(hgt, 0) / 2);

  const vr = spread + inward;
  out[0] += rx * vr + -rz * swirl;
  out[2] += rz * vr + rx * swirl;
  out[1] += down + rise;
}

function purifierFlow(p, x, y, z, out) {
  if (p.u <= 0) return;
  const dx = x - p.x, dz = z - p.z;
  const r2 = dx * dx + dz * dz;
  const yy = y - 0.45;
  if (yy > -0.05) {
    const rw = 0.2 + 0.13 * Math.max(yy, 0);
    out[1] += 0.7 * p.u * Math.exp(-r2 / (rw * rw)) * (0.4 / (0.4 + Math.max(yy, 0)));
  }
  // intake: gentle inward flow at low level
  const r = Math.sqrt(r2) + 1e-6;
  const inflow = -0.3 * p.u * Math.exp(-((y - 0.22) * (y - 0.22)) / 0.08) * Math.exp(-r2 / 0.7);
  out[0] += (dx / r) * inflow;
  out[2] += (dz / r) * inflow;
}

function plumes(model, x, y, z, out) {
  // people: thermal plumes
  for (let i = 0; i < model.people.length; i++) {
    const p = model.people[i];
    const dx = x - p.x, dz = z - p.z;
    const r2 = dx * dx + dz * dz;
    if (r2 > 1.2) continue;
    out[1] += 0.2 * Math.exp(-r2 / 0.12) * smooth(0.45, 0.9, y) * Math.exp(-(y - 0.6) / 1.8);
  }
  // lit fixtures: very weak
  for (let i = 0; i < model.lights.length; i++) {
    const l = model.lights[i];
    if (!l.on) continue;
    const dx = x - l.x, dz = z - l.z;
    out[1] += 0.05 * l.k * Math.exp(-(dx * dx + dz * dz) / 0.3) * smooth(1.6, 2.5, y);
  }
}

const MARGIN = 0.5;
function wallDeflect(x, y, z, v) {
  const hw = ROOM.w / 2, hd = ROOM.d / 2;
  const push = (dist, vi, sign) => {
    // sign +1: wall at the positive side; vi pointing into it gets damped
    if (dist < MARGIN && vi * sign > 0) return vi * (dist / MARGIN);
    return vi;
  };
  v[0] = push(hw - x, v[0], 1);
  v[0] = push(x + hw, v[0], -1);
  v[2] = push(hd - z, v[2], 1);
  v[2] = push(z + hd, v[2], -1);
  v[1] = push(ROOM.h - y, v[1], 1);
  v[1] = push(y, v[1], -1);
}

/** Air velocity (m/s) at a point. Writes into `out` (length 3) and returns it. */
export function sampleVelocity(model, x, y, z, out = [0, 0, 0]) {
  out[0] = 0; out[1] = 0; out[2] = 0;
  for (let i = 0; i < model.acs.length; i++) acJet(model.acs[i], x, y, z, out);
  for (let i = 0; i < model.fans.length; i++) fanFlow(model.fans[i], x, y, z, out);
  purifierFlow(model.purifier, x, y, z, out);
  plumes(model, x, y, z, out);
  // faint always-on room drift so the layer never looks frozen
  out[0] += 0.09 * Math.sin(0.9 * z + 1.7) * Math.cos(0.6 * y + 0.3);
  out[2] += 0.09 * Math.cos(0.8 * x + 0.4) * Math.cos(0.5 * y);
  out[1] += 0.018 * Math.sin(0.7 * x + 0.9 * z);
  wallDeflect(x, y, z, out);
  return out;
}

const _v = [0, 0, 0];
export function sampleSpeed(model, x, y, z) {
  sampleVelocity(model, x, y, z, _v);
  return Math.hypot(_v[0], _v[1], _v[2]);
}

/* ───────────────────────── temperature & humidity ───────────────────────── */

// Wider, gentler footprint of an AC's thermal effect than its velocity jet.
function acThermal(ac, x, y, z) {
  if (ac.strength <= 0) return 0;
  const dx = x - ac.x, dz = z - ac.z;
  const s = dx * ac.dx + dz * ac.dz;
  if (s < -0.3) return 0;
  const sp = Math.max(s, 0);
  const px = dx - s * ac.dx, pz = dz - s * ac.dz;
  const ey = y - (ac.y - 0.12 - (0.1 * sp + ac.sink * sp * sp));
  const b = 0.55 + 0.38 * sp;
  return Math.exp(-(px * px + pz * pz + ey * ey) / (b * b)) / (1 + 0.28 * sp);
}

function rawTemperature(model, x, y, z) {
  let a = 0.45 * (y - 1.3); // warm air rises → gentle stratification
  for (const ac of model.acs) a += ac.dT * acThermal(ac, x, y, z);
  for (const l of model.lights) {
    if (!l.on) continue;
    const dx = x - l.x, dz = z - l.z;
    a += 0.34 * l.k * g2(dx * dx + dz * dz, 0.9) * Math.exp(-(l.y - y) / 1.4);
  }
  for (const p of model.people) {
    const dx = x - p.x, dz = z - p.z;
    const r2 = dx * dx + dz * dz;
    if (r2 > 2.5) continue;
    a += 0.95 * g2(r2, 0.55) * Math.exp(-((y - 1.0) * (y - 1.0)) / 0.5);
  }
  if (model.tv.on) {
    const dx = x - model.tv.x, dy = y - model.tv.y, dz = z - model.tv.z;
    a += 0.55 * g2(dx * dx + dy * dy + dz * dz, 1.1);
  }
  return a * model.mixing;
}

function rawHumidity(model, x, y, z) {
  // Same moisture in cooler air = higher RH; that coupling gives the base pattern.
  const tAnom = rawTemperature(model, x, y, z);
  let a = -2.6 * tAnom;
  // AC coils pull moisture out (Dry mode most, Cool a bit, Heat slightly adds).
  for (const ac of model.acs) a += ac.dRH * acThermal(ac, x, y, z);
  // People add moisture.
  for (const p of model.people) {
    const dx = x - p.x, dz = z - p.z;
    const r2 = dx * dx + dz * dz;
    if (r2 > 2.5) continue;
    a += 3.2 * g2(r2, 0.55) * Math.exp(-((y - 1.0) * (y - 1.0)) / 0.6);
  }
  return a * model.mixing;
}

function volumeMean(model, fn) {
  const NX = 14, NY = 6, NZ = 14;
  let sum = 0;
  for (let i = 0; i < NX; i++) {
    const x = -ROOM.w / 2 + ((i + 0.5) / NX) * ROOM.w;
    for (let j = 0; j < NY; j++) {
      const y = ((j + 0.5) / NY) * ROOM.h;
      for (let k = 0; k < NZ; k++) {
        const z = -ROOM.d / 2 + ((k + 0.5) / NZ) * ROOM.d;
        sum += fn(model, x, y, z);
      }
    }
  }
  return sum / (NX * NY * NZ);
}

export const sampleTemperature = (m, x, y, z) => clamp(m.meanT + rawTemperature(m, x, y, z) + m.tOffset, 10, 45);
export const sampleHumidity = (m, x, y, z) => clamp(m.meanRH + rawHumidity(m, x, y, z) + m.rhOffset, 10, 99);

/* ───────────────────────── layers, palettes, slices ───────────────────────── */

export const LAYERS = {
  wind: { label: "Airflow", unit: "m/s", digits: 2 },
  temperature: { label: "Temperature", unit: "°C", digits: 1 },
  humidity: { label: "Humidity", unit: "%", digits: 0 },
};

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// Stop lists are Windy-inspired: cold→hot, dry→wet, calm→fast.
const STOPS = {
  temperature: [
    [0.0, "#3d3bb5"], [0.15, "#2f7fe0"], [0.3, "#27c2d8"], [0.45, "#3ed08a"],
    [0.58, "#b6e04a"], [0.7, "#ffd23a"], [0.82, "#ff8a1f"], [0.92, "#ee3f1c"], [1.0, "#a80f2d"],
  ],
  humidity: [
    [0.0, "#e8a21c"], [0.2, "#e7d23f"], [0.4, "#7bd66a"], [0.6, "#2fbf9a"], [0.8, "#2a7fd0"], [1.0, "#2b3aa8"],
  ],
  wind: [
    [0.0, "#3a47b8"], [0.2, "#3b8fd6"], [0.4, "#3fc7a0"], [0.6, "#a7e04a"], [0.8, "#f5c23b"], [1.0, "#f0562a"],
  ],
};

const LUT_SIZE = 256;
const lutCache = {};
export function getPaletteLUT(layer) {
  if (lutCache[layer]) return lutCache[layer];
  const stops = STOPS[layer].map(([t, c]) => [t, hex(c)]);
  const lut = new Uint8Array(LUT_SIZE * 3);
  for (let i = 0; i < LUT_SIZE; i++) {
    const t = i / (LUT_SIZE - 1);
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1];
    const f = clamp((t - t0) / (t1 - t0), 0, 1);
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = Math.round(c0[c] + (c1[c] - c0[c]) * f);
  }
  return (lutCache[layer] = lut);
}

export const paletteCss = (layer) =>
  `linear-gradient(to right, ${STOPS[layer].map(([t, c]) => `${c} ${Math.round(t * 100)}%`).join(", ")})`;

const sampler = (layer) =>
  layer === "temperature" ? sampleTemperature : layer === "humidity" ? sampleHumidity : sampleSpeed;

export const sampleLayer = (model, layer, x, y, z) => sampler(layer)(model, x, y, z);

/** Nice legend range around the data (so a ±2 °C room still uses the full colour ramp). */
function niceRange(layer, lo, hi) {
  if (layer === "wind") return [0, Math.max(0.6, Math.ceil(hi * 10) / 10)];
  const minSpan = layer === "temperature" ? 3 : 12;
  const mid = (lo + hi) / 2;
  const span = Math.max(minSpan, hi - lo + (layer === "temperature" ? 1 : 4));
  const step = layer === "temperature" ? 0.5 : 1;
  return [Math.floor((mid - span / 2) / step) * step, Math.ceil((mid + span / 2) / step) * step];
}

export const SLICE_RES = 64;

/**
 * Sample the chosen layer on a horizontal plane at `height` metres.
 * Row j=0 is the +z edge (matches how RoomClimate maps the texture).
 */
export function buildSlice(model, layer, height, res = SLICE_RES) {
  const fn = sampler(layer);
  const values = new Float32Array(res * res);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < res; j++) {
    const z = ROOM.d / 2 - (j / (res - 1)) * ROOM.d;
    for (let i = 0; i < res; i++) {
      const x = -ROOM.w / 2 + (i / (res - 1)) * ROOM.w;
      const v = fn(model, x, height, z);
      values[j * res + i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const [min, max] = niceRange(layer, lo, hi);
  return { layer, height, res, values, min, max, ...LAYERS[layer] };
}

/* ───────────────────────── particle spawn helpers ───────────────────────── */

/** Weighted list of places where new air-particles should appear. */
export function buildSpawners(model) {
  const list = [];
  model.acs.forEach((ac) => {
    if (ac.strength <= 0) return;
    // outlet is ~0.8 m wide, perpendicular to its blow direction
    const px = ac.dz !== 0 ? 1 : 0, pz = ac.dx !== 0 ? 1 : 0;
    list.push({
      w: 0.3 * ac.strength,
      at: (r) => {
        const off = (r() - 0.5) * 0.7;
        return [ac.x + ac.dx * 0.1 + px * off, ac.y - 0.12, ac.z + ac.dz * 0.1 + pz * off];
      },
    });
  });
  model.fans.forEach((f) => {
    if (f.u <= 0) return;
    list.push({
      w: 0.1 * f.u,
      at: (r) => {
        const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 1.1;
        return [f.x + Math.cos(a) * rad, f.y - 0.25 - r() * 0.6, f.z + Math.sin(a) * rad];
      },
    });
  });
  if (model.purifier.u > 0) {
    const p = model.purifier;
    list.push({
      w: 0.08 * p.u,
      at: (r) => [p.x + (r() - 0.5) * 0.25, 0.5, p.z + (r() - 0.5) * 0.2],
    });
  }
  model.people.forEach((p) => {
    list.push({ w: 0.015, at: (r) => [p.x + (r() - 0.5) * 0.3, 0.7 + r() * 0.3, p.z + (r() - 0.5) * 0.3] });
  });
  return list;
}

export const randomInRoom = (r) => [
  (r() - 0.5) * (ROOM.w - 0.6),
  0.15 + r() * (ROOM.h - 0.4),
  (r() - 0.5) * (ROOM.d - 0.6),
];