import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { ROOM, LAYERS, SLICE_RES, sampleLayer } from "../utils/roomClimate";
import { createSliceAnimator, createParticleSim, TRAIL } from "../utils/climateSim";

/* ─────────────────────────────────────────────────────────────────────────
   RoomClimate — Windy-style overlay for one room.

   • <HeatSlice>    a horizontal plane at an adjustable height, coloured by the
                    active layer (airflow speed / temperature / humidity).
                    Hover it to read the local value, like tapping the map on Windy.
   • <AirParticles> thousands of short fading streaks advected through the
                    velocity field → the flowing-wind look from the video.

   Everything is drawn in the RoomShell's local coordinate system, so this
   component must be rendered INSIDE the room <group>. The maths lives in
   utils/roomClimate.js (fields) and utils/climateSim.js (per-frame workers).
   ───────────────────────────────────────────────────────────────────────── */

/* ───────────────────────────── heat-map slice ───────────────────────────── */

function HeatSlice({ slice, model, opacity }) {
  const animator = useMemo(() => createSliceAnimator(SLICE_RES), []);
  const texArgs = useMemo(() => [animator.pixels, animator.res, animator.res, THREE.RGBAFormat], [animator]);
  const texRef = useRef(null);

  useEffect(() => {
    animator.setTarget(slice);
  }, [animator, slice]);

  useFrame((_, dt) => {
    if (animator.step(dt) && texRef.current) texRef.current.needsUpdate = true;
  });

  // hover probe — tap/hover the slice to read the local value
  const [probe, setProbe] = useState(null);
  const onMove = (e) => {
    e.stopPropagation();
    if (!e.uv) return;
    setProbe({
      x: -ROOM.w / 2 + e.uv.x * ROOM.w,
      z: ROOM.d / 2 - e.uv.y * ROOM.d, // texture row 0 is the +z edge
    });
  };
  const meta = LAYERS[slice.layer];
  const probeValue = probe ? sampleLayer(model, slice.layer, probe.x, slice.height, probe.z) : null;

  return (
    <group>
      <mesh
        position={[0, slice.height, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={5}
        onPointerMove={onMove}
        onPointerOut={() => setProbe(null)}
      >
        <planeGeometry args={[ROOM.w, ROOM.d]} />
        <meshBasicMaterial transparent opacity={opacity} depthWrite={false} toneMapped={false} side={THREE.DoubleSide}>
          <dataTexture
            ref={texRef}
            attach="map"
            args={texArgs}
            magFilter={THREE.LinearFilter} // bilinear = smooth gradients from a 64×64 grid
            minFilter={THREE.LinearFilter}
            generateMipmaps={false}
            colorSpace={THREE.SRGBColorSpace}
            needsUpdate
          />
        </meshBasicMaterial>
      </mesh>

      {probe && (
        <group position={[probe.x, slice.height + 0.02, probe.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={7}>
            <ringGeometry args={[0.12, 0.16, 32]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthTest={false} toneMapped={false} />
          </mesh>
          <Html center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }} position={[0, 0.3, 0]}>
            <div className="whitespace-nowrap rounded-md border border-white/20 bg-ink-950/90 px-2 py-1 font-mono text-[11px] font-semibold text-slate-50 shadow-lg">
              {probeValue.toFixed(meta.digits)} {meta.unit}
              <span className="ml-1.5 font-normal text-slate-400">@ {slice.height.toFixed(1)} m</span>
            </div>
          </Html>
        </group>
      )}
    </group>
  );
}

/* ───────────────────────────── airflow particles ───────────────────────────── */

function AirParticles({ model, count = 1700 }) {
  const sim = useMemo(() => createParticleSim(count, TRAIL), [count]);
  const buffers = useMemo(
    () => ({
      pos: new Float32Array(sim.vertexCount * 3),
      col: new Float32Array(sim.vertexCount * 3),
    }),
    [sim]
  );
  const lineRef = useRef(null);

  useEffect(() => {
    sim.setModel(model);
  }, [sim, model]);

  useFrame((_, dt) => {
    const geo = lineRef.current?.geometry;
    if (!geo) return;
    sim.step(dt, buffers.pos, buffers.col);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  });

  return (
    <lineSegments ref={lineRef} frustumCulled={false} renderOrder={6}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[buffers.pos, 3]} usage={THREE.DynamicDrawUsage} />
        <bufferAttribute attach="attributes-color" args={[buffers.col, 3]} usage={THREE.DynamicDrawUsage} />
      </bufferGeometry>
      {/* additive + fade-to-black = streaks that dissolve without needing per-vertex alpha */}
      <lineBasicMaterial vertexColors transparent blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </lineSegments>
  );
}

/* ───────────────────────────── public component ───────────────────────────── */

export default function RoomClimate({ model, slice, showParticles = true, opacity = 0.72 }) {
  if (!model || !slice) return null;
  return (
    <group>
      <HeatSlice slice={slice} model={model} opacity={opacity} />
      {showParticles && <AirParticles model={model} />}
    </group>
  );
}