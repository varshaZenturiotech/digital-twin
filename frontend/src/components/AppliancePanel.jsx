import { useEffect, useRef, useState } from "react";
import {
  Lightbulb,
  Wind,
  Fan as FanIcon,
  Tv,
  Sparkles,
  Camera,
  Zap,
  Loader2,
  SlidersHorizontal,
  X,
  Minus,
  Plus
} from "lucide-react";
import {
  APPLIANCE_TYPE_LIST as APPLIANCE_TYPES,
  AC_MODE,
  AC_MODE_LABELS,
  getSensor,
  getSensorValue,
  isDeviceOn
} from "../utils/appliances";

export { APPLIANCE_TYPES as APPLIANCE_TYPE_LIST };

const APPLIANCE_META = {
  Light: { icon: Lightbulb, onColor: "text-amber-300", onBg: "bg-amber-500/15" },
  AC: { icon: Wind, onColor: "text-signal-300", onBg: "bg-signal-500/15" },
  Fan: { icon: FanIcon, onColor: "text-ok-400", onBg: "bg-ok-500/15" },
  TV: { icon: Tv, onColor: "text-signal-300", onBg: "bg-signal-500/15" },
  "Air Purifier": { icon: Sparkles, onColor: "text-ok-400", onBg: "bg-ok-500/15" },
  "CCTV Camera": { icon: Camera, onColor: "text-crit-400", onBg: "bg-crit-500/15" }
};

// Types with an expandable device controller. TV and Air Purifier stay
// on/off-only for now — easy to extend the same way later.
const CONTROLLABLE_TYPES = new Set(["AC", "Fan", "Light", "CCTV Camera"]);

// A slider/stepper's value updates the local UI immediately (so dragging
// feels responsive) but only calls onCommit `delay`ms after the last
// change, so a drag doesn't fire a network request per pixel.
function useDebouncedCommit(value, onCommit, delay = 250) {
  const [local, setLocal] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  const timeoutRef = useRef(null);

  // Adjust state during render when the external value changes (e.g. a
  // revert on failure, or another tab's change arriving over the socket) —
  // React's documented pattern for this, avoiding a setState-in-effect
  // render cascade.
  if (value !== prevValue) {
    setPrevValue(value);
    setLocal(value);
  }

  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  const set = (next) => {
    setLocal(next);
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onCommit(next), delay);
  };

  return [local, set];
}

function SliderControl({ label, value, unit, min, max, step = 1, pending, onCommit }) {
  const [local, setLocal] = useDebouncedCommit(value, onCommit);
  return (
    <div className="flex-1 min-w-[140px]">
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono text-slate-200">
          {local}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={local}
        disabled={pending}
        onChange={(e) => setLocal(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-ink-700 accent-signal-400 disabled:cursor-not-allowed disabled:opacity-50"
      />
    </div>
  );
}

function ACControls({ device, pendingSensorIds, onChange }) {
  const targetSensor = getSensor(device, "targetTemperature");
  const modeSensor = getSensor(device, "mode");
  const targetTemp = getSensorValue(device, "targetTemperature", 24);
  const mode = getSensorValue(device, "mode", AC_MODE.COOL);
  const targetPending = targetSensor && pendingSensorIds.has(targetSensor._id);

  const step = (delta) => {
    if (!targetSensor) return;
    const next = Math.min(30, Math.max(16, targetTemp + delta));
    onChange(targetSensor._id, next);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div>
        <p className="mb-1 text-[11px] text-slate-400">Target temperature</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={targetPending}
            onClick={() => step(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-600 text-slate-300 transition-colors hover:border-signal-500/50 hover:text-signal-300 disabled:opacity-40"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="w-14 text-center font-mono text-sm text-slate-100">{targetTemp}°C</span>
          <button
            type="button"
            disabled={targetPending}
            onClick={() => step(1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-600 text-slate-300 transition-colors hover:border-signal-500/50 hover:text-signal-300 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div>
        <p className="mb-1 text-[11px] text-slate-400">Mode</p>
        <div className="flex items-center gap-1.5">
          {Object.entries(AC_MODE_LABELS).map(([value, label]) => {
            const active = mode === Number(value);
            return (
              <button
                key={value}
                type="button"
                onClick={() => modeSensor && onChange(modeSensor._id, Number(value))}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-signal-500/50 bg-signal-500/15 text-signal-300"
                    : "border-ink-600 text-slate-400 hover:border-ink-500 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function FanControls({ device, pendingSensorIds, onChange }) {
  const speedSensor = getSensor(device, "speed");
  if (!speedSensor) return null;
  return (
    <SliderControl
      label="Speed"
      value={getSensorValue(device, "speed", 3)}
      unit="/5"
      min={1}
      max={5}
      pending={pendingSensorIds.has(speedSensor._id)}
      onCommit={(next) => onChange(speedSensor._id, next)}
    />
  );
}

function LightControls({ device, pendingSensorIds, onChange }) {
  const brightnessSensor = getSensor(device, "brightness");
  if (!brightnessSensor) return null;
  return (
    <SliderControl
      label="Brightness"
      value={getSensorValue(device, "brightness", 80)}
      unit="%"
      min={0}
      max={100}
      step={5}
      pending={pendingSensorIds.has(brightnessSensor._id)}
      onCommit={(next) => onChange(brightnessSensor._id, next)}
    />
  );
}

function CCTVControls({ device, pendingSensorIds, onChange }) {
  const rotationSensor = getSensor(device, "rotation");
  if (!rotationSensor) return null;
  return (
    <SliderControl
      label="Pan"
      value={getSensorValue(device, "rotation", 90)}
      unit="°"
      min={0}
      max={180}
      step={5}
      pending={pendingSensorIds.has(rotationSensor._id)}
      onCommit={(next) => onChange(rotationSensor._id, next)}
    />
  );
}

const CONTROLS_BY_TYPE = {
  AC: ACControls,
  Fan: FanControls,
  Light: LightControls,
  "CCTV Camera": CCTVControls
};

function ApplianceTile({ device, pending, expanded, onTogglePower, onToggleExpand }) {
  const powerSensor = getSensor(device, "power");
  const on = isDeviceOn(device);
  const meta = APPLIANCE_META[device.type] ?? { icon: Zap, onColor: "text-signal-300", onBg: "bg-signal-500/15" };
  const Icon = meta.icon;
  const controllable = CONTROLLABLE_TYPES.has(device.type);

  return (
    <div
      className={`group relative flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-center transition-all duration-150 ${
        expanded
          ? "border-signal-500/50 bg-ink-800"
          : on
          ? "border-ink-600 bg-ink-800/80 hover:border-signal-500/40"
          : "border-ink-700 bg-ink-900/60 opacity-60 hover:opacity-80"
      }`}
    >
      <button
        type="button"
        disabled={!powerSensor || pending}
        onClick={() => powerSensor && onTogglePower(powerSensor._id, on ? 0 : 1)}
        title={`${device.name} — click to turn ${on ? "off" : "on"}`}
        className="flex flex-col items-center gap-1.5 disabled:cursor-not-allowed"
      >
        <span className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${on ? meta.onBg : "bg-ink-700/60"}`}>
          <Icon className={`h-4 w-4 ${on ? meta.onColor : "text-slate-500"}`} />
        </span>
        <span className="max-w-19 truncate text-[11px] font-medium text-slate-300">
          {device.name.split(" — ")[0]}
        </span>
        <span className={`text-[10px] font-medium ${on ? "text-ok-400" : "text-slate-500"}`}>
          {on ? "On" : "Off"}
        </span>
      </button>

      {controllable && (
        <button
          type="button"
          onClick={() => onToggleExpand(device._id)}
          title="Adjust settings"
          className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-md transition-colors ${
            expanded ? "bg-signal-500/20 text-signal-300" : "text-slate-500 hover:bg-ink-700 hover:text-slate-300"
          }`}
        >
          <SlidersHorizontal className="h-3 w-3" />
        </button>
      )}

      {pending && (
        <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-ink-950/50">
          <Loader2 className="h-4 w-4 animate-spin text-signal-400" />
        </span>
      )}
    </div>
  );
}

// Compact grid of every appliance in the room with an at-a-glance on/off
// state, a click-to-toggle control, and — for AC/Fan/Light/CCTV — an
// expandable device controller (target temp & mode, speed, brightness,
// pan angle) that feeds the same live sensor pipeline everything else uses.
export default function AppliancePanel({ devices = [], pendingSensorIds, onToggle }) {
  const [expandedId, setExpandedId] = useState(null);

  const appliances = devices.filter((d) => APPLIANCE_TYPES.includes(d.type));
  if (appliances.length === 0) return null;

  const onCount = appliances.filter(isDeviceOn).length;

  const groups = APPLIANCE_TYPES.map((type) => ({
    type,
    items: appliances.filter((d) => d.type === type)
  })).filter((g) => g.items.length > 0);

  const expandedDevice = appliances.find((d) => d._id === expandedId);
  const ExpandedControls = expandedDevice ? CONTROLS_BY_TYPE[expandedDevice.type] : null;

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-850/60 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-200">Appliances</h3>
        <span className="rounded-full bg-ink-800 px-2 py-0.5 font-mono text-[11px] text-slate-400">
          {onCount} / {appliances.length} on
        </span>
      </div>

      <div className="space-y-3">
        {groups.map((group) => (
          <div key={group.type}>
            <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
              {group.type}
              {group.items.length > 1 ? ` (${group.items.length})` : ""}
            </p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-7">
              {group.items.map((device) => {
                const powerSensor = getSensor(device, "power");
                return (
                  <ApplianceTile
                    key={device._id}
                    device={device}
                    pending={powerSensor ? pendingSensorIds.has(powerSensor._id) : false}
                    expanded={device._id === expandedId}
                    onTogglePower={onToggle}
                    onToggleExpand={(id) => setExpandedId((current) => (current === id ? null : id))}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {expandedDevice && ExpandedControls && (
        <div className="mt-3 rounded-xl border border-signal-500/30 bg-ink-900/60 p-3 animate-fade-in">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-medium text-slate-200">
              {expandedDevice.name.split(" — ")[0]}
            </p>
            <button
              type="button"
              onClick={() => setExpandedId(null)}
              className="text-slate-500 hover:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <ExpandedControls device={expandedDevice} pendingSensorIds={pendingSensorIds} onChange={onToggle} />
        </div>
      )}
    </div>
  );
}