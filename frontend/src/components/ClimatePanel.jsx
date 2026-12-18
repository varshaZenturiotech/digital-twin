import { useState } from "react";
import { Wind, Thermometer, Droplets, EyeOff, X } from "lucide-react";
import { LAYERS, ROOM, paletteCss } from "../utils/roomClimate";

const LAYER_BUTTONS = [
  { id: "off", label: "Off", Icon: EyeOff },
  { id: "wind", label: "Airflow", Icon: Wind },
  { id: "temperature", label: "Temp", Icon: Thermometer },
  { id: "humidity", label: "Humidity", Icon: Droplets },
];

const HEIGHT_PRESETS = [
  { label: "Floor", value: 0.3 },
  { label: "Desk", value: 0.9 },
  { label: "Head", value: 1.3 },
  { label: "Ceiling", value: 2.5 },
];

const fmt = (v, digits) => (digits === 0 ? Math.round(v).toString() : v.toFixed(digits));

export default function ClimatePanel({
  climate,
  onChange,
  slice,
  disabled = false,
  forecastMinutes = 0,
  onForecastMinutesChange,
}) {
  const [open, setOpen] = useState(false);
  const set = (patch) => onChange({ ...climate, ...patch });
  const active = climate.layer !== "off";
  const meta = active ? LAYERS[climate.layer] : null;

  const forecastOptions = [
    { label: "Now", value: 0 },
    { label: "+15 min", value: 15 },
    { label: "+30 min", value: 30 },
    { label: "+60 min", value: 60 },
  ];

  // ── Collapsed state: single pill button ──────────────────────────────
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/85 px-4 py-2 text-xs font-medium text-slate-200 shadow-2xl backdrop-blur-md transition-colors hover:border-signal-500/50 hover:text-signal-300"
      >
        <Wind className="h-3.5 w-3.5 text-signal-400" />
        <span>Climate Layers</span>
        {active && (
          <span className="rounded-full bg-signal-500/20 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-signal-300">
            {climate.layer}
          </span>
        )}
      </button>
    );
  }

  // ── Expanded state: full panel with close button ─────────────────────
  return (
    <div className="pointer-events-auto w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-ink-700 bg-ink-900/90 p-3 shadow-2xl backdrop-blur-md">
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Wind className="h-3 w-3 text-signal-400" />
          Climate Layers
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close climate panel"
          className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-ink-800 hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* layer pills */}
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-ink-950/60 p-1" role="tablist" aria-label="Room climate layer">
        {LAYER_BUTTONS.map(({ id, label, Icon }) => {
          const on = climate.layer === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={on}
              disabled={disabled && id !== "off"}
              onClick={() => set({ layer: id })}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                on
                  ? "bg-signal-500/20 text-signal-300 ring-1 ring-signal-500/40"
                  : "text-slate-400 hover:bg-ink-800 hover:text-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      {active && (
        <div className="mt-3 space-y-3">
          <div>
            <div className="h-2.5 w-full rounded-full ring-1 ring-white/10" style={{ background: paletteCss(climate.layer) }} />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
              {slice ? (
                <>
                  <span>{fmt(slice.min, meta.digits)}</span>
                  <span className="text-slate-500">{meta.label} · {meta.unit}</span>
                  <span>{fmt(slice.max, meta.digits)}</span>
                </>
              ) : (
                <span>Waiting for live data…</span>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Slice height</span>
              <span className="font-mono text-slate-200">{climate.height.toFixed(1)} m</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={ROOM.h - 0.2}
              step={0.1}
              value={climate.height}
              onChange={(e) => set({ height: Number(e.target.value) })}
              className="w-full accent-sky-400"
              aria-label="Slice height in metres"
            />
            <div className="mt-1.5 flex gap-1">
              {HEIGHT_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => set({ height: p.value })}
                  className={`flex-1 rounded-md border px-1.5 py-1 text-[10px] transition-colors ${
                    Math.abs(climate.height - p.value) < 0.05
                      ? "border-signal-500/50 bg-signal-500/10 text-signal-300"
                      : "border-ink-700 text-slate-400 hover:border-ink-500 hover:text-slate-200"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={climate.particles}
                onChange={(e) => set({ particles: e.target.checked })}
                className="h-3.5 w-3.5 accent-sky-400"
              />
              Air particles
            </label>
            <div className="ml-auto flex items-center gap-2 text-[11px] text-slate-400">
              Opacity
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={climate.opacity}
                onChange={(e) => set({ opacity: Number(e.target.value) })}
                className="w-20 accent-sky-400"
                aria-label="Heat-map opacity"
              />
            </div>
          </div>

          {/* <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400">Forecast horizon</span>
              <span className="text-[10px] text-slate-500">Estimate, based on current settings</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {forecastOptions.map(({ label, value }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onForecastMinutesChange?.(value)}
                  className={`rounded-md border px-1.5 py-1 text-[10px] transition-colors ${
                    forecastMinutes === value
                      ? "border-signal-500/50 bg-signal-500/10 text-signal-300"
                      : "border-ink-700 text-slate-400 hover:border-ink-500 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div> */}
        </div>
      )}
    </div>
  );
}