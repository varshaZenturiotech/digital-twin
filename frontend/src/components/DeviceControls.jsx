import { useState, useCallback, useMemo, useRef } from "react";
import {
  Wind, Lightbulb, Tv, Camera, Thermometer, Power, Gauge, ChevronDown,
  RotateCcw, Zap, Users, ShieldCheck,
} from "lucide-react";
import { controlDevice } from "../services/api";

// Icon per device type
const DEVICE_ICONS = {
  AC: Wind,
  Fan: Gauge,
  Light: Lightbulb,
  TV: Tv,
  "CCTV Camera": Camera,
  "Air Purifier": Wind,
};

// ─── tiny shared UI atoms ──────────────────────────────────────────────────────

function Toggle({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors duration-200 focus:outline-none ${
        on ? "border-ok-500 bg-ok-500/80" : "border-ink-500 bg-ink-700"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          on ? "translate-x-4" : "translate-x-0.5"
        }`}
      />
      <span className="sr-only">{label}</span>
    </button>
  );
}

function Slider({ value, min, max, step = 1, onChange, disabled }) {
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-ink-600 accent-signal-400 disabled:cursor-not-allowed disabled:opacity-40"
    />
  );
}

function ModeBtn({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-2 py-0.5 text-[11px] font-medium capitalize transition-colors ${
        active
          ? "bg-signal-500/20 text-signal-300 ring-1 ring-signal-500/40"
          : "text-slate-400 hover:text-slate-200"
      }`}
    >
      {children}
    </button>
  );
}

// Local control state that follows the device's settings. Panels keep a local
// copy so sliders feel instant, but when the settings change from outside
// (Apply on a suggestion/recommendation, a socket update, another tab) the
// copy is reset so the panel never shows a stale value.
function useSyncedSettings(settings, toLocal) {
  const fromSettings = toLocal(settings);
  const key = JSON.stringify(fromSettings);
  const [local, setLocal] = useState(fromSettings);
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setLocal(fromSettings);
  }
  return [local, setLocal];
}

// ─── per-type control panels ───────────────────────────────────────────────────

function ACPanel({ settings, onCommit }) {
  const [local, setLocal] = useSyncedSettings(settings, (s) => ({
    acOn: s.acOn ?? false,
    targetTemperature: s.targetTemperature ?? s.targetTemp ?? 24,
    mode: s.mode ?? "cool",
  }));

  const apply = useCallback(
    (patch) => {
      const next = { ...local, ...patch };
      setLocal(next);
      onCommit(next);
    },
    [local, setLocal, onCommit]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Power className="h-3.5 w-3.5" /> Power
        </span>
        <Toggle on={local.acOn} onChange={(v) => apply({ acOn: v })} label="AC power" />
      </div>

      <div className={local.acOn ? "" : "pointer-events-none opacity-40"}>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs text-slate-400">
            <Thermometer className="mr-1 inline h-3.5 w-3.5" />
            Set temp
          </span>
          <span className="font-mono text-xs font-semibold text-slate-200">
            {local.targetTemperature}°C
          </span>
        </div>
        <Slider
          value={local.targetTemperature}
          min={16}
          max={30}
          disabled={!local.acOn}
          onChange={(v) => apply({ targetTemperature: v })}
        />
        <div className="mt-2 flex gap-1.5">
          {["cool", "heat", "fan", "auto"].map((m) => (
            <ModeBtn key={m} active={local.mode === m} onClick={() => apply({ mode: m })}>
              {m}
            </ModeBtn>
          ))}
        </div>
      </div>
    </div>
  );
}

function FanPanel({ settings, onCommit }) {
  const [local, setLocal] = useSyncedSettings(settings, (s) => ({
    fanOn: s.fanOn ?? false,
    fanSpeed: s.fanSpeed ?? 3,
  }));

  const apply = useCallback(
    (patch) => {
      const next = { ...local, ...patch };
      setLocal(next);
      onCommit(next);
    },
    [local, setLocal, onCommit]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Power className="h-3.5 w-3.5" /> Power
        </span>
        <Toggle on={local.fanOn} onChange={(v) => apply({ fanOn: v, fanSpeed: v ? 3 : 0 })} label="Fan power" />
      </div>
      <div className={local.fanOn ? "" : "pointer-events-none opacity-40"}>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs text-slate-400">Speed</span>
          <span className="font-mono text-xs font-semibold text-slate-200">
            {local.fanSpeed === 0 ? "Off" : `${local.fanSpeed} / 5`}
          </span>
        </div>
        <Slider
          value={local.fanSpeed}
          min={0}
          max={5}
          disabled={!local.fanOn}
          onChange={(v) => apply({ fanSpeed: v, fanOn: v > 0 })}
        />
        <div className="mt-2 flex gap-1.5">
          {[1, 2, 3, 4, 5].map((spd) => (
            <ModeBtn
              key={spd}
              active={local.fanSpeed === spd}
              onClick={() => apply({ fanSpeed: spd, fanOn: true })}
            >
              {spd}
            </ModeBtn>
          ))}
        </div>
      </div>
    </div>
  );
}

function LightPanel({ settings, onCommit }) {
  const [local, setLocal] = useSyncedSettings(settings, (s) => ({
    lightOn: s.lightOn ?? false,
    brightness: s.brightness ?? 100,
  }));

  const apply = useCallback(
    (patch) => {
      const next = { ...local, ...patch };
      setLocal(next);
      onCommit(next);
    },
    [local, setLocal, onCommit]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Power className="h-3.5 w-3.5" /> Power
        </span>
        <Toggle on={local.lightOn} onChange={(v) => apply({ lightOn: v })} label="Light power" />
      </div>
      <div className={local.lightOn ? "" : "pointer-events-none opacity-40"}>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs text-slate-400">Brightness</span>
          <span className="font-mono text-xs font-semibold text-slate-200">{local.brightness}%</span>
        </div>
        <Slider
          value={local.brightness}
          min={5}
          max={100}
          disabled={!local.lightOn}
          onChange={(v) => apply({ brightness: v })}
        />
      </div>
    </div>
  );
}

function CameraPanel({ settings, onCommit }) {
  const [local, setLocal] = useSyncedSettings(settings, (s) => ({
    cameraOn: s.cameraOn ?? false,
    rotation: s.rotation ?? s.angle ?? 0,
  }));

  const apply = useCallback(
    (patch) => {
      const next = { ...local, ...patch };
      setLocal(next);
      onCommit(next);
    },
    [local, setLocal, onCommit]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Power className="h-3.5 w-3.5" /> Power
        </span>
        <Toggle on={local.cameraOn} onChange={(v) => apply({ cameraOn: v })} label="Camera power" />
      </div>
      <div className={local.cameraOn ? "" : "pointer-events-none opacity-40"}>
        <div className="mb-1 flex items-center justify-between">
          <span className="flex items-center gap-1 text-xs text-slate-400">
            <RotateCcw className="h-3.5 w-3.5" /> Pan angle
          </span>
          <span className="font-mono text-xs font-semibold text-slate-200">
            {local.rotation > 0 ? `+${local.rotation}°` : `${local.rotation}°`}
          </span>
        </div>
        <Slider
          value={local.rotation}
          min={-90}
          max={90}
          disabled={!local.cameraOn}
          onChange={(v) => apply({ rotation: v })}
        />
        <div className="mt-1 flex justify-between text-[10px] text-slate-500">
          <span>−90° (left)</span>
          <span>0° (center)</span>
          <span>+90° (right)</span>
        </div>
      </div>
    </div>
  );
}

function PurifierPanel({ settings, onCommit }) {
  const [local, setLocal] = useSyncedSettings(settings, (s) => ({
    purifierOn: s.purifierOn ?? false,
    purifierSpeed: s.purifierSpeed ?? "auto",
  }));

  const apply = useCallback(
    (patch) => {
      const next = { ...local, ...patch };
      setLocal(next);
      onCommit(next);
    },
    [local, setLocal, onCommit]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Power className="h-3.5 w-3.5" /> Power
        </span>
        <Toggle on={local.purifierOn} onChange={(v) => apply({ purifierOn: v })} label="Purifier power" />
      </div>
      <div className={local.purifierOn ? "" : "pointer-events-none opacity-40"}>
        <p className="mb-1.5 text-xs text-slate-400">Speed</p>
        <div className="flex gap-1.5">
          {["low", "medium", "high", "auto"].map((spd) => (
            <ModeBtn
              key={spd}
              active={local.purifierSpeed === spd}
              onClick={() => apply({ purifierSpeed: spd })}
            >
              {spd}
            </ModeBtn>
          ))}
        </div>
      </div>
    </div>
  );
}

function TVPanel({ settings, onCommit }) {
  const [local, setLocal] = useSyncedSettings(settings, (s) => ({
    tvOn: s.tvOn ?? false,
    volume: s.volume ?? 30,
  }));

  const apply = useCallback(
    (patch) => {
      const next = { ...local, ...patch };
      setLocal(next);
      onCommit(next);
    },
    [local, setLocal, onCommit]
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs text-slate-400">
          <Power className="h-3.5 w-3.5" /> Power
        </span>
        <Toggle on={local.tvOn} onChange={(v) => apply({ tvOn: v })} label="TV power" />
      </div>
      <div className={local.tvOn ? "" : "pointer-events-none opacity-40"}>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs text-slate-400">Volume</span>
          <span className="font-mono text-xs font-semibold text-slate-200">{local.volume}</span>
        </div>
        <Slider
          value={local.volume}
          min={0}
          max={100}
          disabled={!local.tvOn}
          onChange={(v) => apply({ volume: v })}
        />
      </div>
    </div>
  );
}

// Map device type → panel component
const PANELS = {
  AC: ACPanel,
  Fan: FanPanel,
  Light: LightPanel,
  "CCTV Camera": CameraPanel,
  "Air Purifier": PurifierPanel,
  TV: TVPanel,
};

// ─── DeviceCard ────────────────────────────────────────────────────────────────

// ─── DeviceCard (adds selection focus + scroll-into-view) ──────────────────────

function DeviceCard({ device, onStateChange, selected, onSelect }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const cardRef = useRef(null);
  const Panel = PANELS[device.type];

  const handleCommit = useCallback(
    async (newSettings) => {
      setSaving(true);
      setError(null);
      try {
        const res = await controlDevice(device._id, newSettings);
        onStateChange?.(res.data.state, res.data.device);
      } catch (err) {
        setError("Failed to send command");
        console.error("controlDevice error:", err);
      } finally {
        setSaving(false);
      }
    },
    [device._id, onStateChange]
  );

  if (!Panel) return null;
  const Icon = DEVICE_ICONS[device.type] ?? Zap;

  const isExpanded = selected || open;

  return (
    <div
      ref={cardRef}
      className={`overflow-hidden rounded-xl border bg-ink-900/60 transition-colors ${
        selected
          ? "border-signal-500/60 ring-1 ring-signal-500/40"
          : "border-ink-700"
      }`}
    >
      <button
        type="button"
        onClick={() => {
          onSelect?.(device._id);
          if (selected) {
            cardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          }
          setOpen((o) => !o);
        }}
        aria-expanded={isExpanded}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-ink-800/50"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-signal-500/10 text-signal-400">
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-200">
          {device.name.split(" — ")[0]}
        </span>
        <span className="hidden truncate text-[10px] uppercase tracking-wider text-slate-500 sm:inline">
          {device.type}
        </span>
        {saving && <span className="mr-1 h-2 w-2 animate-pulse rounded-full bg-signal-400" />}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform duration-200 ${
            isExpanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {isExpanded && (
        <div className="border-t border-ink-700 px-3 py-3">
          <Panel settings={device.settings ?? {}} onCommit={handleCommit} />
          {error && <p className="mt-2 text-[11px] text-crit-400">{error}</p>}
        </div>
      )}
    </div>
  );
}

// ─── Category grouping ────────────────────────────────────────────────────────

const CATEGORIES = [
  { id: "cooling",       label: "Cooling",        types: ["AC"],             Icon: Wind,        accent: "text-signal-300" },
  { id: "fans",          label: "Fans",           types: ["Fan"],            Icon: Gauge,       accent: "text-ok-400" },
  { id: "lighting",      label: "Lighting",       types: ["Light"],          Icon: Lightbulb,   accent: "text-amber-300" },
  { id: "entertainment", label: "Entertainment",  types: ["TV"],             Icon: Tv,          accent: "text-signal-300" },
  { id: "air",           label: "Air Quality",    types: ["Air Purifier"],   Icon: Users,       accent: "text-ok-400" },
  { id: "security",      label: "Security",       types: ["CCTV Camera"],    Icon: ShieldCheck, accent: "text-crit-400" },
];

function CategorySection({ category, devices, selectedDeviceId, onSelectDevice, onStateChange, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const { Icon } = category;

  if (devices.length === 0) return null;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 transition-colors hover:text-slate-300"
      >
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
        />
        <Icon className={`h-3.5 w-3.5 ${category.accent}`} />
        <span>{category.label}</span>
        <span className="ml-auto rounded-full bg-ink-800 px-1.5 py-0.5 font-mono text-[10px] font-normal text-slate-400">
          {devices.length}
        </span>
      </button>

      {open && (
        <div className="mt-1.5 space-y-2">
          {devices.map((device) => (
            <DeviceCard
              key={device._id}
              device={device}
              onStateChange={onStateChange}
              selected={device._id === selectedDeviceId}
              onSelect={onSelectDevice}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── DeviceControls (exported) ────────────────────────────────────────────────

const DeviceControls = ({ devices = [], onStateChange, selectedDeviceId, onSelectDevice }) => {
  const controlDevices = useMemo(() => devices.filter((d) => !!PANELS[d.type]), [devices]);

  if (controlDevices.length === 0) return null;

  return (
    <section className="rounded-2xl border border-ink-700 bg-ink-850/60 p-4 sm:p-5">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-200">
        <Zap className="h-4 w-4 text-signal-400" />
        Device Controls
      </h2>

      <div className="space-y-3">
        {CATEGORIES.map((category) => {
          const group = controlDevices.filter((d) => category.types.includes(d.type));
          if (group.length === 0) return null;
          // Keep the section holding the selected device open by default.
          const containsSelected = group.some((d) => d._id === selectedDeviceId);
          return (
            <CategorySection
              key={category.id}
              category={category}
              devices={group}
              selectedDeviceId={selectedDeviceId}
              onSelectDevice={onSelectDevice}
              onStateChange={onStateChange}
              defaultOpen={containsSelected || category.id === "lighting" || category.id === "cooling"}
            />
          );
        })}
      </div>
    </section>
  );
};

export default DeviceControls;