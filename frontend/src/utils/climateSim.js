// climateSim.js
// ---------------------------------------------------------------------------
// The two per-frame workers behind the Windy-style layer. They are plain JS
// (no React, no three.js) so RoomClimate.jsx stays a thin renderer and so they
// can be unit-tested in Node.
//
//   createSliceAnimator()  eases the heat-map values toward the latest live
//                          slice and writes RGBA pixels for a DataTexture.
//   createParticleSim()    advects thousands of streaks through the velocity
//                          field and writes line-segment vertex buffers.
// ---------------------------------------------------------------------------
import { ROOM, SLICE_RES, getPaletteLUT, sampleVelocity, buildSpawners, randomInRoom } from "./roomClimate";

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ───────────────────────────── heat-map colours ───────────────────────────── */

export function createSliceAnimator(res = SLICE_RES) {
  const pixels = new Uint8Array(res * res * 4);
  let cur = null;
  let target = null;
  let key = "";
  let dirty = true;

  return {
    res,
    pixels,

    setTarget(slice) {
      target = slice;
      const nextKey = `${slice.layer}|${slice.height}`;
      // New layer or new slice height → snap. Same layer with new live data → ease.
      if (!cur || nextKey !== key) cur = Float32Array.from(slice.values);
      key = nextKey;
      dirty = true;
    },

    /** Advance the easing and refresh `pixels`. Returns true when the texture needs re-uploading. */
    step(dt) {
      if (!dirty || !cur || !target) return false;
      const lut = getPaletteLUT(target.layer);
      const k = 1 - Math.exp(-Math.min(dt, 0.1) * 5);
      const range = Math.max(1e-6, target.max - target.min);
      let maxDelta = 0;

      for (let j = 0; j < res; j++) {
        for (let i = 0; i < res; i++) {
          const idx = j * res + i;
          const d = target.values[idx] - cur[idx];
          cur[idx] += d * k;
          const ad = Math.abs(d);
          if (ad > maxDelta) maxDelta = ad;

          const n = Math.min(1, Math.max(0, (cur[idx] - target.min) / range));
          const li = Math.round(n * 255) * 3;
          const o = idx * 4;
          pixels[o] = lut[li];
          pixels[o + 1] = lut[li + 1];
          pixels[o + 2] = lut[li + 2];
          const edge = Math.min(i, j, res - 1 - i, res - 1 - j);
          pixels[o + 3] = Math.round(255 * smooth(0, 3, edge)); // feathered edge
        }
      }
      if (maxDelta < range * 0.002) dirty = false;
      return true;
    },
  };
}

/* ───────────────────────────── airflow particles ───────────────────────────── */

export const TRAIL = 10; // points per streak
const TRAIL_INTERVAL = 0.05; // seconds between stored trail points → streak spans ≈ 0.45 s of motion
export const SPEED_SCALE = 1.8; // real speeds are slow (0.1–1 m/s); exaggerate a bit so the motion reads
const AMBIENT_SHARE = 0.35; // weight of "just somewhere in the room" vs. device outlets

export function createParticleSim(count = 1700, trailLen = TRAIL) {
  const segs = trailLen - 1;
  const p = new Float32Array(count * 3);
  const age = new Float32Array(count);
  const life = new Float32Array(count);
  const trail = new Float32Array(count * trailLen * 3);
  const v = [0, 0, 0];
  let model = null;
  let spawners = [];
  let spawnTotal = 0;
  let ready = false;
  let sinceTrailPush = 0;

  const respawn = (i, scatterAge) => {
    const r = Math.random;
    let at;
    const pSrc = spawnTotal / (spawnTotal + AMBIENT_SHARE);
    if (spawners.length && r() < pSrc) {
      let pick = r() * spawnTotal;
      let s = spawners[0];
      for (const c of spawners) {
        pick -= c.w;
        if (pick <= 0) { s = c; break; }
      }
      at = s.at(r);
    } else {
      at = randomInRoom(r);
    }
    p[i * 3] = at[0];
    p[i * 3 + 1] = at[1];
    p[i * 3 + 2] = at[2];
    life[i] = 2.6 + r() * 3.4;
    age[i] = scatterAge ? r() * life[i] : 0;
    const base = i * trailLen * 3;
    for (let t = 0; t < trailLen; t++) {
      trail[base + t * 3] = at[0];
      trail[base + t * 3 + 1] = at[1];
      trail[base + t * 3 + 2] = at[2];
    }
  };

  return {
    count,
    vertexCount: count * segs * 2,

    setModel(m) {
      model = m;
      spawners = buildSpawners(m);
      spawnTotal = spawners.reduce((s, x) => s + x.w, 0);
    },

    /**
     * Advance every particle by dt seconds and write line-segment buffers.
     * @param posArr Float32Array(count*segs*6)   xyz for both ends of each segment
     * @param colArr Float32Array(count*segs*6)   rgb (additive-blended, so black = invisible)
     */
    step(rawDt, posArr, colArr) {
      if (!model) return;
      if (!ready) {
        for (let i = 0; i < count; i++) respawn(i, true);
        ready = true;
      }
      const dt = Math.min(rawDt, 0.05);
      const stepLen = dt * SPEED_SCALE;
      // Store a trail point every TRAIL_INTERVAL (not every frame) so slow air still leaves a visible streak.
      sinceTrailPush += dt;
      const pushTrail = sinceTrailPush >= TRAIL_INTERVAL;
      if (pushTrail) sinceTrailPush = 0;
      const hw = ROOM.w / 2 - 0.05, hd = ROOM.d / 2 - 0.05, hh = ROOM.h - 0.05;

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        age[i] += dt;
        sampleVelocity(model, p[i3], p[i3 + 1], p[i3 + 2], v);
        p[i3] = Math.max(-hw, Math.min(hw, p[i3] + v[0] * stepLen));
        p[i3 + 1] = Math.max(0.05, Math.min(hh, p[i3 + 1] + v[1] * stepLen));
        p[i3 + 2] = Math.max(-hd, Math.min(hd, p[i3 + 2] + v[2] * stepLen));
        const speed = Math.hypot(v[0], v[1], v[2]);

        if (age[i] > life[i] || (age[i] > 1.2 && speed < 0.012)) respawn(i, false);

        // slot 0 always follows the live position; older slots are shifted on push frames
        const base = i * trailLen * 3;
        if (pushTrail) trail.copyWithin(base + 3, base, base + (trailLen - 1) * 3);
        trail[base] = p[i3];
        trail[base + 1] = p[i3 + 1];
        trail[base + 2] = p[i3 + 2];

        const env = smooth(0, 0.35, age[i]) * (1 - smooth(life[i] - 0.9, life[i], age[i]));
        const bright = env * (0.4 + 0.6 * Math.min(1, speed / 1.1));

        for (let s = 0; s < segs; s++) {
          const o = (i * segs + s) * 6;
          const a = base + s * 3, b = base + (s + 1) * 3;
          posArr[o] = trail[a]; posArr[o + 1] = trail[a + 1]; posArr[o + 2] = trail[a + 2];
          posArr[o + 3] = trail[b]; posArr[o + 4] = trail[b + 1]; posArr[o + 5] = trail[b + 2];
          const f0 = bright * (1 - s / segs);
          const f1 = bright * (1 - (s + 1) / segs);
          colArr[o] = colArr[o + 1] = colArr[o + 2] = f0;
          colArr[o + 3] = colArr[o + 4] = colArr[o + 5] = f1;
        }
      }
    },
  };
}