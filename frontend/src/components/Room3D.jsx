import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, Text, Billboard } from "@react-three/drei";
import { useCallback, useState, useRef, useMemo, Suspense, useEffect } from "react";
import * as THREE from "three";
import { Loader2, MousePointerClick, Box, AlertTriangle, RotateCcw } from "lucide-react";
import { isDeviceOn, getSensorValue } from "../utils/appliances";
import RoomClimate from "./RoomClimate";

const stateColor = (temperature) => {
  if (temperature == null) return "#64748b";
  if (temperature < 25) return "#38bdf8";
  if (temperature <= 30) return "#f59e0b";
  return "#ef4444";
};

function SelectionMarker() {
  const ref = useRef();
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 3.5) * 0.12;
    ref.current.scale.setScalar(s);
  });
  return (
    <Billboard>
      <mesh ref={ref} renderOrder={999}>
        <ringGeometry args={[0.2, 0.28, 40]} />
        <meshBasicMaterial
          color="#38bdf8"
          transparent
          opacity={0.95}
          depthTest={false}
          toneMapped={false}
        />
      </mesh>
    </Billboard>
  );
}

function SelectableDevice({ deviceId, selectedDeviceId, onSelectDevice, children }) {
  const selected = deviceId && deviceId === selectedDeviceId;
  return (
    <group
      onClick={(e) => {
        if (!deviceId) return;
        e.stopPropagation();
        onSelectDevice?.(deviceId);
      }}
      onPointerOver={(e) => {
        if (!deviceId) return;
        e.stopPropagation();
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={(e) => {
        if (!deviceId) return;
        e.stopPropagation();
        document.body.style.cursor = "auto";
      }}
    >
      {children}
      {selected && <SelectionMarker />}
    </group>
  );
}

/* ─────────── Realistic segmented people layer ─────────── */
const SKIN_TONES = [
  { skin: "#f5d0b1", shirt: "#0ea5e9", pants: "#1e293b" },
  { skin: "#d9ab82", shirt: "#22c55e", pants: "#0f172a" },
  { skin: "#a6734d", shirt: "#eab308", pants: "#334155" },
  { skin: "#734a2e", shirt: "#f97316", pants: "#1e293b" },
  { skin: "#4a2d1d", shirt: "#a855f7", pants: "#0f172a" },
];

function PersonFigure({ isSeated, skinTone, legRefs }) {
  return (
    <group>
      <mesh position={[0, isSeated ? 0.75 : 1.15, 0]}>
        <sphereGeometry args={[0.11, 16, 16]} />
        <meshStandardMaterial color={skinTone.skin} roughness={0.7} />
      </mesh>

      <mesh position={[0, isSeated ? 0.42 : 0.75, 0]}>
        <capsuleGeometry args={[0.14, isSeated ? 0.28 : 0.38, 4, 8]} />
        <meshStandardMaterial color={skinTone.shirt} roughness={0.5} />
      </mesh>

      {isSeated ? (
        <>
          <mesh position={[-0.07, 0.22, 0.15]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.05, 0.32, 8]} />
            <meshStandardMaterial color={skinTone.pants} roughness={0.7} />
          </mesh>
          <mesh position={[0.07, 0.22, 0.15]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.055, 0.05, 0.32, 8]} />
            <meshStandardMaterial color={skinTone.pants} roughness={0.7} />
          </mesh>
          <mesh position={[-0.07, 0.02, 0.3]}>
            <cylinderGeometry args={[0.045, 0.04, 0.35, 8]} />
            <meshStandardMaterial color={skinTone.pants} roughness={0.7} />
          </mesh>
          <mesh position={[0.07, 0.02, 0.3]}>
            <cylinderGeometry args={[0.045, 0.04, 0.35, 8]} />
            <meshStandardMaterial color={skinTone.pants} roughness={0.7} />
          </mesh>
        </>
      ) : (
        <>
          {/* Legs pivot at the hip (y = 0.545) so they can swing while walking */}
          <group ref={legRefs?.left} position={[-0.07, 0.545, 0]}>
            <mesh position={[0, -0.225, 0]}>
              <cylinderGeometry args={[0.055, 0.045, 0.45, 8]} />
              <meshStandardMaterial color={skinTone.pants} roughness={0.7} />
            </mesh>
          </group>
          <group ref={legRefs?.right} position={[0.07, 0.545, 0]}>
            <mesh position={[0, -0.225, 0]}>
              <cylinderGeometry args={[0.055, 0.045, 0.45, 8]} />
              <meshStandardMaterial color={skinTone.pants} roughness={0.7} />
            </mesh>
          </group>
        </>
      )}

      <mesh position={[-0.18, isSeated ? 0.42 : 0.72, 0]} rotation={[0, 0, isSeated ? 0.2 : 0.05]}>
        <cylinderGeometry args={[0.04, 0.035, isSeated ? 0.32 : 0.4, 8]} />
        <meshStandardMaterial color={skinTone.shirt} roughness={0.5} />
      </mesh>
      <mesh position={[0.18, isSeated ? 0.42 : 0.72, 0]} rotation={[0, 0, isSeated ? -0.2 : -0.05]}>
        <cylinderGeometry args={[0.04, 0.035, isSeated ? 0.32 : 0.4, 8]} />
        <meshStandardMaterial color={skinTone.shirt} roughness={0.5} />
      </mesh>
    </group>
  );
}

/* ─────────── People: seating layout + entering / leaving animation ─────────── */

const ROOM_HALF_WIDTH = 4.7;
const ROOM_HALF_DEPTH = 4.8;
const PEOPLE_MARGIN = 0.65;
const CHAIR_OFFSET = 0.62; // chair centre, in front of bench / island centre line
const SEAT_SPACING = 1.32;
const AISLE_X = 2.35; // walking corridors between wall benches and the centre island
const LANE_Z = 2.4; // cross lane in front of the last row of desks
const WALK_SPEED = 1.3; // units / second
const ARRIVAL_GAP = 0.9; // seconds between people entering / leaving together

// Door position matches <EntranceDoor> in RoomShell (left wall, front corner).
const DOOR_POS = { x: -4.49, z: 4.3 };
const DOOR_OUTSIDE = { x: -5.1, z: 4.3 };
const DOOR_INSIDE = { x: -4.0, z: 4.3 };
const ENTRY_TURN = { x: -3.0, z: 3.3 };

const STAND_SPAWNS = [
  { x: -1.8, z: 2.9 },
  { x: -0.9, z: 3.15 },
  { x: 0, z: 3.25 },
  { x: 0.9, z: 3.15 },
  { x: 1.8, z: 2.9 },
];

const clampPX = (x) => THREE.MathUtils.clamp(x, -ROOM_HALF_WIDTH + PEOPLE_MARGIN, ROOM_HALF_WIDTH - PEOPLE_MARGIN);
const clampPZ = (z) => THREE.MathUtils.clamp(z, -ROOM_HALF_DEPTH + PEOPLE_MARGIN, ROOM_HALF_DEPTH - PEOPLE_MARGIN);

function buildSeats(seatCount, zCenter) {
  const sideCount = Math.min(5, Math.round(seatCount * 0.25));
  const centerCount = Math.max(0, seatCount - sideCount * 2);
  const sideX = ROOM_HALF_WIDTH - 0.325 - CHAIR_OFFSET; // wall bench x minus chair offset (3.755)
  const centerX = 0.32 + CHAIR_OFFSET; // island seat x plus chair offset (0.94)
  const centerRows = Math.ceil(centerCount / 2);
  const totalRows = Math.max(sideCount, centerRows);
  const zStart = zCenter - ((totalRows - 1) * SEAT_SPACING) / 2;
  const rowZ = (row) => clampPZ(zStart + row * SEAT_SPACING);

  const left = Array.from({ length: sideCount }, (_, i) => ({
    x: clampPX(-sideX), z: rowZ(i), rotationY: -Math.PI / 2, cx: -AISLE_X,
  }));
  const right = Array.from({ length: sideCount }, (_, i) => ({
    x: clampPX(sideX), z: rowZ(i), rotationY: Math.PI / 2, cx: AISLE_X,
  }));
  const center = Array.from({ length: centerCount }, (_, i) => {
    const isLeftColumn = i < centerRows;
    const row = isLeftColumn ? i : i - centerRows;
    return {
      x: clampPX(isLeftColumn ? -centerX : centerX),
      z: rowZ(row),
      rotationY: isLeftColumn ? Math.PI / 2 : -Math.PI / 2, // face the island
      cx: isLeftColumn ? -AISLE_X : AISLE_X,
    };
  });
  return [...left, ...right, ...center];
}

function standingSpot(i) {
  const s = STAND_SPAWNS[i % STAND_SPAWNS.length];
  return {
    x: clampPX(s.x + (i % 2 === 0 ? -0.12 : 0.12)),
    z: clampPZ(s.z + (i % 3) * 0.22),
    rotationY: i % 2 === 0 ? Math.PI : 0,
  };
}

// Door → turn → cross lane → aisle → chair.
function pathToSeat(seat) {
  const p = [DOOR_INSIDE, ENTRY_TURN, { x: -AISLE_X, z: LANE_Z }];
  if (seat.cx > 0) p.push({ x: AISLE_X, z: LANE_Z });
  p.push({ x: seat.cx, z: seat.z }, { x: seat.x, z: seat.z });
  return p;
}

function pathToStand(spot) {
  return [DOOR_INSIDE, ENTRY_TURN, { x: spot.x, z: spot.z }];
}

// From wherever the person currently is, back out through the aisle and the door.
function pathToExit(a) {
  const p = [];
  if (a.cx !== null && a.z < LANE_Z - 0.1) {
    p.push({ x: a.cx, z: a.z }, { x: a.cx, z: LANE_Z });
    if (a.cx > 0) p.push({ x: -AISLE_X, z: LANE_Z });
  }
  p.push(ENTRY_TURN, DOOR_INSIDE, DOOR_OUTSIDE);
  return p;
}

function dampAngle(current, target, lambda, dt) {
  const twoPi = Math.PI * 2;
  const diff = ((((target - current + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function applyActor(a) {
  const g = a.root;
  if (!g) return;
  const walking = a.path.length > 0 && a.delay <= 0;
  const swing = walking ? Math.sin(a.phase) * 0.55 : 0;
  g.visible = !(a.mode === "entering" && a.delay > 0);
  g.position.set(a.x, (a.seated ? 0.31 : 0) + (walking ? Math.abs(Math.sin(a.phase)) * 0.03 : 0), a.z);
  g.rotation.y = a.yaw;
  if (a.stand) a.stand.visible = !a.seated;
  if (a.sit) a.sit.visible = a.seated;
  if (a.legL.current) a.legL.current.rotation.x = swing;
  if (a.legR.current) a.legR.current.rotation.x = -swing;
}

function PersonActor({ actor }) {
  return (
    <group ref={(g) => { actor.root = g; if (g) applyActor(actor); }}>
      <group ref={(g) => { actor.stand = g; }}>
        <PersonFigure isSeated={false} skinTone={actor.tone} legRefs={{ left: actor.legL, right: actor.legR }} />
      </group>
      <group ref={(g) => { actor.sit = g; }}>
        <PersonFigure isSeated skinTone={actor.tone} />
      </group>
    </group>
  );
}

function People({ occupancy = 0, seatCount = 20, zCenter = 0, doorOpenRef }) {
  const seats = useMemo(() => buildSeats(seatCount, zCenter), [seatCount, zCenter]);
  const actorsRef = useRef([]);
  const idRef = useRef(0);
  const readyRef = useRef(false);
  const mountedAtRef = useRef(null);
  const [, forceRender] = useState(0);

  // React to occupancy changes: spawn people at the door or send them out.
  useEffect(() => {
    if (mountedAtRef.current === null) mountedAtRef.current = performance.now();
    const target = Math.max(0, Math.round(occupancy));
    // First render (and data that arrives right after) is placed instantly; only later changes animate.
    const instant = !readyRef.current || performance.now() - mountedAtRef.current < 2000;
    readyRef.current = true;

    let list = actorsRef.current;
    const present = list.filter((a) => a.mode !== "leaving");
    let changed = false;

    if (target > present.length) {
      const usedSeats = new Set(present.filter((a) => a.seatIndex !== null).map((a) => a.seatIndex));
      const usedStands = new Set(present.filter((a) => a.standIndex !== null).map((a) => a.standIndex));
      const pending = list.filter((a) => a.mode === "entering" && a.delay > 0);
      let nextDelay = pending.length ? Math.max(...pending.map((a) => a.delay)) + ARRIVAL_GAP : 0;

      for (let n = target - present.length; n > 0; n--) {
        let seatIndex = null;
        let standIndex = null;
        for (let i = 0; i < seats.length; i++) if (!usedSeats.has(i)) { seatIndex = i; break; }
        if (seatIndex !== null) usedSeats.add(seatIndex);
        else {
          standIndex = 0;
          while (usedStands.has(standIndex)) standIndex++;
          usedStands.add(standIndex);
        }
        const seat = seatIndex !== null ? seats[seatIndex] : null;
        const spot = seat ? null : standingSpot(standIndex);
        const dest = seat ?? spot;
        const id = idRef.current++;
        list.push({
          id,
          tone: SKIN_TONES[id % SKIN_TONES.length],
          seatIndex,
          standIndex,
          cx: seat ? seat.cx : null,
          finalYaw: dest.rotationY,
          mode: instant ? (seat ? "seated" : "standing") : "entering",
          seated: instant && !!seat,
          x: instant ? dest.x : DOOR_OUTSIDE.x,
          z: instant ? dest.z : DOOR_OUTSIDE.z,
          yaw: instant ? dest.rotationY : Math.PI / 2,
          targetYaw: instant ? dest.rotationY : Math.PI / 2,
          path: instant ? [] : seat ? pathToSeat(seat) : pathToStand(spot),
          delay: instant ? 0 : nextDelay,
          phase: Math.random() * 6,
          root: null, stand: null, sit: null,
          legL: { current: null }, legR: { current: null },
        });
        if (!instant) nextDelay += ARRIVAL_GAP;
      }
      changed = true;
    } else if (target < present.length) {
      // Standing people leave first, then the highest-numbered seats.
      const rank = (a) => (a.seatIndex !== null ? a.seatIndex : 1000 + a.standIndex);
      const leavers = [...present].sort((a, b) => rank(b) - rank(a)).slice(0, present.length - target);
      const dead = new Set();
      let delay = 0;
      for (const a of leavers) {
        if (instant || (a.mode === "entering" && a.delay > 0)) { dead.add(a); continue; }
        a.path = pathToExit(a);
        a.mode = "leaving";
        a.seatIndex = null;
        a.standIndex = null;
        a.delay = delay;
        delay += ARRIVAL_GAP;
      }
      if (dead.size) list = actorsRef.current = list.filter((a) => !dead.has(a));
      changed = true;
    }

    if (changed) forceRender((n) => n + 1);
  }, [occupancy, seats]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const list = actorsRef.current;
    let doorWanted = 0;
    let anyFinished = false;

    for (const a of list) {
      if (a.delay > 0) {
        a.delay -= dt;
        if (a.delay > 0) { applyActor(a); continue; }
      }
      if (a.mode === "leaving") a.seated = false; // stand up, then walk out

      if (a.path.length > 0) {
        const t = a.path[0];
        const dx = t.x - a.x;
        const dz = t.z - a.z;
        const dist = Math.hypot(dx, dz);
        const step = WALK_SPEED * dt;
        if (dist <= step) {
          a.x = t.x;
          a.z = t.z;
          a.path.shift();
        } else {
          a.x += (dx / dist) * step;
          a.z += (dz / dist) * step;
          a.targetYaw = Math.atan2(dx, dz);
        }
        a.phase += dt * WALK_SPEED * 5.5;
        a.yaw = dampAngle(a.yaw, a.targetYaw, 10, dt);
        if (Math.hypot(a.x - DOOR_POS.x, a.z - DOOR_POS.z) < 1.4) doorWanted = 1;

        if (a.path.length === 0) {
          if (a.mode === "entering") {
            a.mode = a.seatIndex !== null ? "seated" : "standing";
            a.seated = a.seatIndex !== null;
            a.yaw = a.targetYaw = a.finalYaw;
          } else if (a.mode === "leaving") {
            a.done = true;
            anyFinished = true;
          }
        }
      }
      applyActor(a);
    }

    if (doorOpenRef) {
      doorOpenRef.current += (doorWanted - doorOpenRef.current) * (1 - Math.exp(-6 * dt));
    }
    if (anyFinished) {
      actorsRef.current = list.filter((a) => !a.done);
      forceRender((n) => n + 1);
    }
  });

  return (
    <group>
      {actorsRef.current.map((actor) => (
        <PersonActor key={actor.id} actor={actor} />
      ))}
    </group>
  );
}

/* ─────────── small furniture / prop pieces (unchanged) ─────────── */

function ContactShadow({ position = [0, 0.061, 0], radius = 0.55 }) {
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[radius, 24]} />
      <meshBasicMaterial color="#000000" transparent opacity={0.28} depthWrite={false} />
    </mesh>
  );
}

function IslandSeat({ position, rotationY = 0 }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.76, 0.02]}>
        <boxGeometry args={[0.34, 0.02, 0.24]} />
        <meshStandardMaterial color="#27272a" metalness={0.3} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.9, -0.09]} rotation={[-0.25, 0, 0]}>
        <boxGeometry args={[0.34, 0.22, 0.015]} />
        <meshStandardMaterial color="#18181b" emissive="#38bdf8" emissiveIntensity={0.3} />
      </mesh>
      <group position={[0, 0, 0.62]}>
        <mesh position={[0, 0.45, 0]}><boxGeometry args={[0.42, 0.06, 0.42]} /><meshStandardMaterial color="#3f3f46" /></mesh>
        <mesh position={[0, 0.72, 0.19]}><boxGeometry args={[0.4, 0.5, 0.06]} /><meshStandardMaterial color="#3f3f46" /></mesh>
        <mesh position={[0, 0.23, 0]}><cylinderGeometry args={[0.04, 0.04, 0.42, 8]} /><meshStandardMaterial color="#71717a" /></mesh>
      </group>
    </group>
  );
}

function CenterIsland({ count = 10, zCenter = 0 }) {
  const perCol = Math.ceil(count / 2);
  const seatSpacing = 1.32;
  const zStart = zCenter - ((perCol - 1) * seatSpacing) / 2;
  const benchLength = (perCol - 1) * seatSpacing + 1.2;
  const seats = [];
  for (let i = 0; i < count; i++) {
    const col = i < perCol ? 0 : 1;
    const idx = i < perCol ? i : i - perCol;
    const z = zStart + idx * seatSpacing;
    const x = col === 0 ? -0.32 : 0.32;
    const rotationY = col === 0 ? -Math.PI / 2 : Math.PI / 2;
    seats.push({ x, z, rotationY });
  }
  return (
    <group position={[0, 0.05, zCenter]}>
      <mesh position={[0, 0.72, 0]}><boxGeometry args={[1.2, 0.06, benchLength]} /><meshStandardMaterial color="#f4f4f5" roughness={0.5} /></mesh>
      {[-benchLength / 2 + 0.2, 0, benchLength / 2 - 0.2].map((z, i) => (
        <group key={i}>
          <mesh position={[-0.52, 0.35, z]}><boxGeometry args={[0.05, 0.7, 0.05]} /><meshStandardMaterial color="#a1a1aa" /></mesh>
          <mesh position={[0.52, 0.35, z]}><boxGeometry args={[0.05, 0.7, 0.05]} /><meshStandardMaterial color="#a1a1aa" /></mesh>
        </group>
      ))}
      {Array.from({ length: perCol }).map((_, idx) => {
        const z = zStart - zCenter + idx * seatSpacing;
        const panelColor = idx % 2 === 0 ? "#f97316" : "#eab308";
        return (
          <mesh key={idx} position={[0, 1.1, z]}>
            <boxGeometry args={[0.03, 0.55, 1.2]} />
            <meshStandardMaterial color={panelColor} roughness={0.6} />
          </mesh>
        );
      })}
      {seats.map((s, i) => (
        <group key={i}>
          <ContactShadow position={[s.x, 0.01, s.z - zCenter]} radius={0.55} />
          <IslandSeat position={[s.x, 0, s.z - zCenter]} rotationY={s.rotationY} />
        </group>
      ))}
    </group>
  );
}

function WallBench({ count = 5, x = 0, zCenter = 0, facing = -1 }) {
  const seatSpacing = 1.32;
  const zStart = zCenter - ((count - 1) * seatSpacing) / 2;
  const benchLength = (count - 1) * seatSpacing + 0.9;
  const rotationY = facing < 0 ? Math.PI / 2 : -Math.PI / 2;
  const seats = [];
  for (let i = 0; i < count; i++) seats.push({ z: zStart + i * seatSpacing, color: i % 2 === 0 ? "#f97316" : "#eab308" });
  return (
    <group position={[x, 0.05, zCenter]}>
      <mesh position={[0, 0.72, 0]}><boxGeometry args={[0.65, 0.06, benchLength]} /><meshStandardMaterial color="#f4f4f5" roughness={0.5} /></mesh>
      {[-benchLength / 2 + 0.2, 0, benchLength / 2 - 0.2].map((zLeg, i) => (
        <group key={i}>
          <mesh position={[-0.28, 0.35, zLeg]}><boxGeometry args={[0.05, 0.7, 0.05]} /><meshStandardMaterial color="#a1a1aa" /></mesh>
          <mesh position={[0.28, 0.35, zLeg]}><boxGeometry args={[0.05, 0.7, 0.05]} /><meshStandardMaterial color="#a1a1aa" /></mesh>
        </group>
      ))}
      {seats.map((s, i) => {
        const localZ = s.z - zCenter;
        return (
          <group key={i} position={[0, 0, localZ]} rotation={[0, rotationY, 0]}>
            <mesh position={[0, 1.1, -0.22]}><boxGeometry args={[1.2, 0.55, 0.03]} /><meshStandardMaterial color={s.color} roughness={0.6} /></mesh>
            <mesh position={[0, 0.76, 0.02]}><boxGeometry args={[0.34, 0.02, 0.24]} /><meshStandardMaterial color="#27272a" metalness={0.3} roughness={0.4} /></mesh>
            <mesh position={[0, 0.9, -0.09]} rotation={[-0.25, 0, 0]}><boxGeometry args={[0.34, 0.22, 0.015]} /><meshStandardMaterial color="#18181b" emissive="#38bdf8" emissiveIntensity={0.3} /></mesh>
            <group position={[0, 0, 0.62]}>
              <mesh position={[0, 0.45, 0]}><boxGeometry args={[0.42, 0.06, 0.42]} /><meshStandardMaterial color="#3f3f46" /></mesh>
              <mesh position={[0, 0.72, 0.19]}><boxGeometry args={[0.4, 0.5, 0.06]} /><meshStandardMaterial color="#3f3f46" /></mesh>
              <mesh position={[0, 0.23, 0]}><cylinderGeometry args={[0.04, 0.04, 0.42, 8]} /><meshStandardMaterial color="#71717a" /></mesh>
            </group>
          </group>
        );
      })}
    </group>
  );
}

function StorageCabinet({ position, rotationY = 0 }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.95, 0]}><boxGeometry args={[0.9, 1.9, 0.42]} /><meshStandardMaterial color="#a9713f" roughness={0.55} /></mesh>
      {[-0.28, 0, 0.28].map((x, i) => (
        <mesh key={i} position={[x, 1.35, 0.215]}><boxGeometry args={[0.22, 0.65, 0.02]} /><meshStandardMaterial color="#5b3a21" transparent opacity={0.55} /></mesh>
      ))}
    </group>
  );
}

function EntranceDoor({ position, rotationY = 0, openRef }) {
  const pivotRef = useRef();
  useFrame(() => {
    // Swing inward (into the room) while someone is passing through.
    if (pivotRef.current) pivotRef.current.rotation.y = -(openRef?.current ?? 0) * 1.45;
  });
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Hinge on one edge of the door frame */}
      <group ref={pivotRef} position={[-0.45, 0, 0]}>
        <mesh position={[0.45, 1.0, 0]}><boxGeometry args={[0.9, 2.0, 0.06]} /><meshStandardMaterial color="#27272a" roughness={0.5} /></mesh>
        <mesh position={[0.77, 1.0, 0.04]}><boxGeometry args={[0.05, 0.05, 0.03]} /><meshStandardMaterial color="#d4d4d8" metalness={0.6} /></mesh>
      </group>
    </group>
  );
}

function BreakoutCorner({ position }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.72, 0]}><boxGeometry args={[0.9, 0.05, 0.9]} /><meshStandardMaterial color="#f4f4f5" roughness={0.4} /></mesh>
      <mesh position={[0, 0.36, 0]}><boxGeometry args={[0.06, 0.72, 0.06]} /><meshStandardMaterial color="#3f3f46" /></mesh>
      {[[-0.55, 0, -0.55], [0.55, 0, -0.55], [-0.55, 0, 0.55], [0.55, 0, 0.55]].map((p, i) => (
        <group key={i} position={p}>
          <mesh position={[0, 0.45, 0]}><boxGeometry args={[0.4, 0.05, 0.4]} /><meshStandardMaterial color="#a16207" roughness={0.6} /></mesh>
          <mesh position={[0, 0.05, 0]}><boxGeometry args={[0.35, 0.05, 0.35]} /><meshStandardMaterial color="#27272a" /></mesh>
        </group>
      ))}
    </group>
  );
}

function CeilingFan({ position, fanOn = false, fanSpeed = 0 }) {
  const bladesRef = useRef();
  const radsPerFrame = fanOn && fanSpeed > 0 ? (fanSpeed / 5) * 0.18 : 0;
  useFrame(() => { if (bladesRef.current) bladesRef.current.rotation.y += radsPerFrame; });
  return (
    <group position={position}>
      <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.02, 0.02, 0.2, 8]} /><meshStandardMaterial color="#71717a" /></mesh>
      <mesh position={[0, 0, 0]}><cylinderGeometry args={[0.12, 0.12, 0.08, 16]} /><meshStandardMaterial color="#27272a" /></mesh>
      <group ref={bladesRef} position={[0, -0.01, 0]}>
        {[0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((angle, i) => (
          <group key={i} rotation={[0, angle, 0]}>
            <mesh position={[0.3, 0, 0]}><boxGeometry args={[0.55, 0.012, 0.08]} /><meshStandardMaterial color="#f8fafc" /></mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

function AirConditioner({ position, rotationY = 0, acOn = false, mode = 0 }) {
  const modeColor = { 0: "#38bdf8", 1: "#f97316", 2: "#22c55e", 3: "#22c55e" };
  const resolvedMode = typeof mode === "number" ? mode : 0;
  const dotEmissive = acOn ? (modeColor[resolvedMode] ?? "#38bdf8") : "#000000";
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh><boxGeometry args={[0.9, 0.3, 0.25]} /><meshStandardMaterial color="#f8fafc" roughness={0.3} /></mesh>
      <mesh position={[0, -0.1, 0.12]}><boxGeometry args={[0.8, 0.05, 0.05]} /><meshStandardMaterial color="#0f172a" roughness={0.8} /></mesh>
      <mesh position={[0.35, 0.05, 0.13]}><circleGeometry args={[0.025, 12]} /><meshStandardMaterial color={acOn ? "#f8fafc" : "#52525b"} emissive={dotEmissive} emissiveIntensity={acOn ? 1.5 : 0} /></mesh>
    </group>
  );
}

function CeilingLight({ position, lightOn = true, brightness = 100 }) {
  const intensity = lightOn ? Math.min(1.2, (brightness / 100) * 1.2) : 0;
  return (
    <mesh position={position}>
      <boxGeometry args={[0.3, 0.04, 0.3]} />
      <meshStandardMaterial color={lightOn ? "#f8fafc" : "#3f3f46"} emissive={lightOn ? "#fff9c4" : "#000000"} emissiveIntensity={intensity} />
    </mesh>
  );
}

function CCTVCamera({ position, rotationY = 0, rotation = 0, cameraOn = false }) {
  const panRad = (rotation * Math.PI) / 180;
  return (
    <group position={position} rotation={[0, rotationY + panRad, 0]}>
      <mesh position={[0, 0.05, 0]}><cylinderGeometry args={[0.08, 0.09, 0.1, 16]} /><meshStandardMaterial color="#f8fafc" /></mesh>
      <group position={[0, 0.16, 0]} rotation={[0, panRad, 0]}>
        <mesh><sphereGeometry args={[0.09, 16, 16]} /><meshStandardMaterial color="#f8fafc" /></mesh>
        <mesh position={[0, 0.01, 0.05]} rotation={[0.2, 0, 0]}><boxGeometry args={[0.09, 0.11, 0.04]} /><meshStandardMaterial color="#18181b" /></mesh>
        <mesh position={[0, 0.02, 0.07]}><sphereGeometry args={[0.025, 12, 12]} /><meshStandardMaterial color="#09090b" emissive={cameraOn ? "#ef4444" : "#000000"} emissiveIntensity={cameraOn ? 1.2 : 0} /></mesh>
      </group>
    </group>
  );
}

function AirPurifier({ position, rotationY = 0, purifierOn = false }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, 0.22, 0]}><boxGeometry args={[0.38, 0.45, 0.26]} /><meshStandardMaterial color="#f8fafc" /></mesh>
      <mesh position={[0, 0.32, 0.136]}><circleGeometry args={[0.05, 16]} /><meshStandardMaterial color="#18181b" emissive={purifierOn ? "#22c55e" : "#000000"} emissiveIntensity={purifierOn ? 1.2 : 0} /></mesh>
    </group>
  );
}

/* ─────────── RoomShell (unchanged logic) ─────────── */

function RoomShell({ room, position, selected, onSelect, devices = [], climate = null, selectedDeviceId, onSelectDevice }) {
  const [hovered, setHovered] = useState(false);
  const doorOpenRef = useRef(0);
  const color = stateColor(room.state?.temperature);
  const seatCount = room.deskCount ?? 20;
  const sideCount = Math.min(5, Math.round(seatCount * 0.25));
  const centerCount = Math.max(0, seatCount - sideCount * 2);
  const w = 9.4, d = 9.6, h = 2.9;
  const rowsZCenter = -1.56;
  const frontZ = d / 2 - 1.1;

  const getSettingValue = (device, key, fallback) => {
    if (!device) return fallback;
    const aliases = { targetTemp: "targetTemperature", targetTemperature: "targetTemperature", angle: "rotation", rotation: "rotation" };
    const names = [key, aliases[key]].filter(Boolean);
    for (const name of names) {
      const value = device.settings?.[name];
      if (value != null) return value;
    }
    const sensorKey = aliases[key] ?? key;
    return device.sensors ? getSensorValue(device, sensorKey, fallback) : fallback;
  };

  const getDeviceByType = (type) => devices.filter((d) => d.type === type);
  const fanDevices = getDeviceByType("Fan");
  const lightDevices = [...getDeviceByType("Light")].sort((a, b) => {
    const parseIndex = (device) => { const m = device?.name?.match(/(\d+)$/); return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER; };
    return parseIndex(a) - parseIndex(b);
  });
  const acDevices = getDeviceByType("AC");
  const cctvDevice = devices.find((d) => d.type === "CCTV Camera");
  const purifierDevice = devices.find((d) => d.type === "Air Purifier");

  const fanSettings = (i) => {
    const dev = fanDevices[i];
    return { fanOn: getSettingValue(dev, "fanOn", isDeviceOn(dev)), fanSpeed: getSettingValue(dev, "fanSpeed", getSensorValue(dev, "speed", 3)) };
  };
  const normalizeMode = (value) => {
    if (typeof value === "string") { const m = { cool: 0, heat: 1, fan: 2, auto: 2, dry: 3 }; return m[value.toLowerCase()] ?? 0; }
    return Number(value ?? 0);
  };
  const acSettings = (i) => {
    const dev = acDevices[i];
    return { acOn: getSettingValue(dev, "acOn", isDeviceOn(dev)), mode: normalizeMode(getSettingValue(dev, "mode", getSensorValue(dev, "mode", 0))) };
  };

  const cctvOn = getSettingValue(cctvDevice, "cameraOn", isDeviceOn(cctvDevice));
  const cctvRotation = getSettingValue(cctvDevice, "rotation", getSensorValue(cctvDevice, "rotation", 0));
  const purifierOn = getSettingValue(purifierDevice, "purifierOn", isDeviceOn(purifierDevice));

  return (
    <group
      position={position}
      onClick={(e) => { e.stopPropagation(); onSelect?.(room._id); }}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={(e) => { e.stopPropagation(); setHovered(false); document.body.style.cursor = "auto"; }}
    >
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[w, 0.12, d]} />
        <meshStandardMaterial color="#dbe4ee" roughness={0.9} emissive={color} emissiveIntensity={selected ? 0.22 : hovered ? 0.12 : 0.05} />
      </mesh>
      {/* Glass shell: depthWrite off so it never hides the climate layer (heat-map + particles) when viewed from above */}
      <mesh position={[-w / 2, h / 2, 0]}><boxGeometry args={[0.08, h, d]} /><meshStandardMaterial color="#cbd5e1" transparent depthWrite={false} opacity={0.35} /></mesh>
      <mesh position={[0, h / 2, -d / 2]}><boxGeometry args={[w, h, 0.08]} /><meshStandardMaterial color="#cbd5e1" transparent depthWrite={false} opacity={0.22} /></mesh>
      <mesh position={[0, h / 2, -d / 2 - 0.02]}><boxGeometry args={[w / 3.4, h, 0.001]} /><meshStandardMaterial color="#eab308" roughness={0.9} transparent depthWrite={false} opacity={0.8} /></mesh>
      <mesh position={[0, h, 0]}><boxGeometry args={[w, 0.08, d]} /><meshStandardMaterial color="#94a3b8" transparent depthWrite={false} opacity={0.15} /></mesh>
      <lineSegments>
        <edgesGeometry args={[new THREE.BoxGeometry(w, h, d)]} />
        <lineBasicMaterial color={selected ? color : "#64748b"} transparent opacity={selected ? 0.95 : hovered ? 0.65 : 0.38} />
      </lineSegments>

      <WallBench count={sideCount} x={-w / 2 + 0.325} zCenter={rowsZCenter} facing={-1} />
      <WallBench count={sideCount} x={w / 2 - 0.325} zCenter={rowsZCenter} facing={1} />
      <CenterIsland count={centerCount} zCenter={rowsZCenter} />
      <People occupancy={room.state?.occupancy ?? 0} seatCount={seatCount} zCenter={rowsZCenter} doorOpenRef={doorOpenRef} />
      <EntranceDoor position={[-w / 2 + 0.21, 0, d / 2 - 0.5]} rotationY={Math.PI / 2} openRef={doorOpenRef} />
      <StorageCabinet position={[-w / 2 + 0.21, 0, d / 2 - 2.3]} rotationY={Math.PI / 2} />
      <BreakoutCorner position={[w / 2 - 1.6, 0, frontZ - 0.2]} />
      <mesh position={[0, 1.7, d / 2 - 0.05]}><boxGeometry args={[1.4, 0.8, 0.05]} /><meshStandardMaterial color="#0a0a0a" roughness={0.2} metalness={0.5} /></mesh>
      {[-2.0, 2.0].map((wx, i) => (
        <group key={`back-win-${i}`} position={[wx, 1.6, -d / 2 + 0.02]} rotation={[0, Math.PI, 0]}>
          <mesh><boxGeometry args={[2.2, 1.8, 0.04]} /><meshStandardMaterial color="#94a3b8" transparent depthWrite={false} opacity={0.4} /></mesh>
          <mesh position={[0, 0.15, 0.02]}><boxGeometry args={[2.0, 1.5, 0.02]} /><meshStandardMaterial color="#f8fafc" roughness={0.9} /></mesh>
        </group>
      ))}
      {[
        { pos: [-w / 4, h - 0.18, frontZ - 1.5], i: 0 },
        { pos: [w / 4, h - 0.18, frontZ - 1.5], i: 1 },
        { pos: [-w / 4, h - 0.18, rowsZCenter], i: 2 },
      ].map(({ pos, i }) => (
        <SelectableDevice
          key={`fan-${i}`}
          deviceId={fanDevices[i]?._id}
          selectedDeviceId={selectedDeviceId}
          onSelectDevice={onSelectDevice}
        >
          <CeilingFan position={pos} fanOn={fanSettings(i).fanOn} fanSpeed={fanSettings(i).fanSpeed} />
        </SelectableDevice>
      ))}
      {[-2.8, 0, 2.8].flatMap((x, xi) =>
        [-3.0, 0, 3.0].map((z, zi) => {
          const dev = lightDevices[xi * 3 + zi];
          const lightOn = dev ? Boolean(getSettingValue(dev, "lightOn", isDeviceOn(dev))) : false;
          const brightness = dev ? Number(getSettingValue(dev, "brightness", getSensorValue(dev, "brightness", 100))) : 0;
          return (
            <SelectableDevice
              key={`light-${x}-${z}`}
              deviceId={dev?._id}
              selectedDeviceId={selectedDeviceId}
              onSelectDevice={onSelectDevice}
            >
              <CeilingLight position={[x, h - 0.04, z]} lightOn={lightOn} brightness={brightness} />
            </SelectableDevice>
          );
        })
      )}
      <SelectableDevice
        deviceId={cctvDevice?._id}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={onSelectDevice}
      >
        <CCTVCamera position={[4.7, 1.38, -4.7]} rotationY={0} rotation={cctvRotation} cameraOn={cctvOn} />
      </SelectableDevice>
      <SelectableDevice
        deviceId={acDevices[0]?._id}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={onSelectDevice}
      >
        <AirConditioner position={[1.5, 2.8, d / 2 - 0.08]} rotationY={Math.PI} acOn={acSettings(0).acOn} mode={acSettings(0).mode} />
      </SelectableDevice>
      <SelectableDevice
        deviceId={acDevices[1]?._id}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={onSelectDevice}
      >
        <AirConditioner position={[w / 2 - 0.08, 2.8, frontZ - 2.4]} rotationY={-Math.PI / 2} acOn={acSettings(1).acOn} mode={acSettings(1).mode} />
      </SelectableDevice>
      <SelectableDevice
        deviceId={purifierDevice?._id}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={onSelectDevice}
      >
        <AirPurifier position={[0.4, 0, d / 2 - 0.5]} rotationY={Math.PI} purifierOn={purifierOn} />
      </SelectableDevice>
      {/* Windy-style climate layer (airflow / temperature / humidity) */}
      {selected && climate?.slice && (
        <RoomClimate
          model={climate.model}
          slice={climate.slice}
          showParticles={climate.particles}
          opacity={climate.opacity}
        />
      )}
      <Text position={[0, h + 0.4, 0.8]} fontSize={0.28} color={selected ? "#f8fafc" : "#e2e8f0"} anchorX="center" outlineWidth={0.02} outlineColor="#000000">{room.name}</Text>
      <Text position={[0, h + 0.12, 0.8]} fontSize={0.18} color={color} anchorX="center" outlineWidth={0.015} outlineColor="#000000">
        {room.state?.temperature != null ? `${room.state.temperature} °C` : "NO LIVE DATA"}
      </Text>
    </group>
  );
}

/* ─────────── NEW: camera fit to room bounds ─────────── */

function CameraFit({ roomCount, columns, spacing }) {
  const { camera } = useThree();
  useEffect(() => {
    if (!roomCount) return;
    const rows = Math.ceil(roomCount / columns);
    const width = Math.max(columns * spacing, 14);
    const depth = Math.max(rows * spacing, 14);
    const radius = Math.max(width, depth) * 0.65;

    // Frame the room grid from a raised 3/4 angle
    camera.position.set(radius * 1.05, radius * 0.85, radius * 1.25);
    camera.lookAt(0, 1, 0);
    camera.updateProjectionMatrix();
  }, [roomCount, columns, spacing, camera]);
  return null;
}

/* ─────────── overlays ─────────── */

function SceneLoadingOverlay() {
  return (
    <div className="pointer-events-none absolute inset-0 z-[3] flex flex-col items-center justify-center gap-3 bg-ink-900/70 backdrop-blur-sm">
      <Loader2 className="h-7 w-7 animate-spin text-signal-400" />
      <p className="text-xs font-medium tracking-wide text-slate-300">Loading digital twin...</p>
    </div>
  );
}

function ContextLostOverlay({ onReload }) {
  return (
    <div className="absolute inset-0 z-[3] flex flex-col items-center justify-center gap-3 bg-ink-900/95 px-6 text-center backdrop-blur-sm">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-warn-500/10 text-warn-400">
        <AlertTriangle className="h-5 w-5" />
      </span>
      <div>
        <p className="text-sm font-medium text-slate-200">3D view lost its graphics context</p>
        <p className="mx-auto mt-1 max-w-xs text-xs text-slate-500">
          This can happen under limited GPU resources (e.g. a virtual machine or remote desktop).
        </p>
      </div>
      <button
        type="button"
        onClick={onReload}
        className="flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-signal-500/50 hover:text-signal-300"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        Reload 3D view
      </button>
    </div>
  );
}

/* ─────────── main export ─────────── */

export default function Room3D({
  rooms = [],
  selectedRoomId,
  selectedDeviceId,
  onSelectRoom,
  onSelectDevice,
  selectedRoomDevices = [],
  isLoading = false,
  fill = false,
  climate = null,
}) {
  const [canvasKey, setCanvasKey] = useState(0);
  const [contextLost, setContextLost] = useState(false);

  const handleCreated = useCallback(({ gl }) => {
    const canvas = gl.domElement;
    canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); setContextLost(true); });
    canvas.addEventListener("webglcontextrestored", () => setContextLost(false));
  }, []);

  const reloadCanvas = useCallback(() => {
    setContextLost(false);
    setCanvasKey((k) => k + 1);
  }, []);

  const columns = Math.max(1, Math.ceil(Math.sqrt(rooms.length)));
  const spacing = 4.7;

  if (!rooms.length) {
    return (
      <div className={fill ? "relative flex h-full w-full items-center justify-center bg-ink-950" : "relative flex h-64 flex-col items-center justify-center gap-3 rounded-2xl border border-ink-700 bg-ink-900"}>
        {isLoading ? (
          <>
            <Loader2 className="h-6 w-6 animate-spin text-signal-400" />
            <p className="text-sm text-slate-400">Loading digital twin...</p>
          </>
        ) : (
          <>
            <Box className="h-6 w-6 text-slate-500" />
            <p className="text-sm text-slate-500">No rooms to display yet.</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={fill ? "relative h-full w-full overflow-hidden" : "relative h-[420px] overflow-hidden rounded-2xl border border-ink-600 bg-ink-900 shadow-2xl shadow-black/30 sm:h-[520px]"}>
      {!fill && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] flex items-center gap-2.5 p-4 text-xs">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-ok-500" />
          </span>
          <span className="font-mono font-semibold tracking-wider text-slate-100">LIVE DIGITAL TWIN</span>
          <span className="ml-auto hidden items-center gap-1.5 text-slate-400 sm:flex">
            <MousePointerClick className="h-3.5 w-3.5" />
            Click a room to inspect
          </span>
        </div>
      )}

      <Suspense fallback={<SceneLoadingOverlay />}>
        <Canvas
          key={canvasKey}
          dpr={[1, 1.5]}
          camera={{ position: [16, 12, 18], fov: 46, near: 0.1, far: 2000 }}
          onCreated={handleCreated}
          gl={{ antialias: true, powerPreference: "high-performance" }}
          style={{ width: "100%", height: "100%", display: "block" }}
        >
          <color attach="background" args={["#07111f"]} />
          <fog attach="fog" args={["#07111f", 20, 60]} />
          <ambientLight intensity={0.7} />
          <directionalLight position={[7, 10, 6]} intensity={2.2} />
          <pointLight position={[0, 7, 0]} color="#38bdf8" intensity={18} distance={22} />
          <gridHelper args={[30, 30, "#1e3a5f", "#10243b"]} position={[0, -0.07, 0]} />

          <CameraFit roomCount={rooms.length} columns={columns} spacing={spacing} />

          {rooms.map((room, index) => {
            const col = index % columns;
            const row = Math.floor(index / columns);
            const rows = Math.ceil(rooms.length / columns);
            return (
              <RoomShell
                key={room._id}
                room={room}
                position={[
                  (col - (columns - 1) / 2) * spacing,
                  0,
                  (row - (rows - 1) / 2) * spacing,
                ]}
                selected={room._id === selectedRoomId}
                onSelect={onSelectRoom}
                selectedDeviceId={room._id === selectedRoomId ? selectedDeviceId : null}
                onSelectDevice={onSelectDevice}
                devices={room._id === selectedRoomId ? selectedRoomDevices : []}
                climate={room._id === selectedRoomId ? climate : null}
              />
            );
          })}

          <OrbitControls
            makeDefault
            target={[0, 1, 0]}
            minDistance={8}
            maxDistance={60}
            maxPolarAngle={Math.PI / 2.05}
          />
        </Canvas>
      </Suspense>

      {contextLost && <ContextLostOverlay onReload={reloadCanvas} />}

      {!fill && (
        <div className="pointer-events-none absolute inset-x-4 bottom-4 z-[2] flex flex-wrap gap-2 sm:gap-3">
          <span className="flex items-center gap-1.5 rounded-lg border border-ink-600/70 bg-ink-900/75 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur">
            <i className="h-2 w-2 rounded-full bg-signal-400" /> Cool &lt;25°C
          </span>
          <span className="flex items-center gap-1.5 rounded-lg border border-ink-600/70 bg-ink-900/75 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur">
            <i className="h-2 w-2 rounded-full bg-warn-500" /> Warning 25-30°C
          </span>
          <span className="flex items-center gap-1.5 rounded-lg border border-ink-600/70 bg-ink-900/75 px-2.5 py-1.5 text-[11px] text-slate-300 backdrop-blur">
            <i className="h-2 w-2 rounded-full bg-crit-500" /> Critical &gt;30°C
          </span>
        </div>
      )}
    </div>
  );
}