import { Thermometer, Droplets, Users, Zap, Clock } from "lucide-react";

const format = (value, digits) => {
  if (value === null || value === undefined) return "—";
  return typeof value === "number" && digits !== undefined
    ? value.toFixed(digits)
    : value;
};

// Temperature is the one metric the twin already assigns meaning to (see the
// legend under the 3D view), so it's the only card whose accent reacts to its
// value. The others carry a fixed identity color instead of an invented threshold.
const temperatureTone = (value) => {
  if (value == null) return "neutral";
  if (value < 25) return "ok";
  if (value <= 30) return "warn";
  return "crit";
};

const TONE_STYLES = {
  neutral: {
    ring: "ring-ink-600",
    iconWrap: "bg-signal-500/10 text-signal-300",
    glow: "",
  },
  ok: {
    ring: "ring-ok-500/40",
    iconWrap: "bg-ok-500/10 text-ok-400",
    glow: "shadow-[0_0_0_1px_rgb(34_197_94_/_0.12)]",
  },
  warn: {
    ring: "ring-warn-500/40",
    iconWrap: "bg-warn-500/10 text-warn-400",
    glow: "shadow-[0_0_0_1px_rgb(245_158_11_/_0.15)]",
  },
  crit: {
    ring: "ring-crit-500/50",
    iconWrap: "bg-crit-500/10 text-crit-400",
    glow: "shadow-[0_0_0_1px_rgb(239_68_68_/_0.18)]",
  },
};

function MetricCard({ icon: Icon, label, value, unit, tone = "neutral", accentClass }) {
  const styles = TONE_STYLES[tone];
  return (
    <div
      className={`group relative overflow-hidden rounded-2xl border border-ink-700 bg-ink-850/80 p-4 ring-1 transition-all duration-200 hover:-translate-y-0.5 hover:border-ink-600 ${styles.ring} ${styles.glow}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-slate-400">{label}</p>
          <p className="mt-2 flex items-baseline gap-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {format(value, unit === "°C" ? 1 : undefined)}
            {value != null && unit && (
              <span className="text-sm font-normal text-slate-400">{unit}</span>
            )}
          </p>
        </div>

        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accentClass ?? styles.iconWrap}`}
        >
          <Icon className="h-5 w-5" strokeWidth={2} />
        </span>
      </div>

      {tone !== "neutral" && (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-0.5 ${
            tone === "ok" ? "bg-ok-500" : tone === "warn" ? "bg-warn-500" : "bg-crit-500"
          }`}
        />
      )}
    </div>
  );
}

const StateCards = ({ state }) => {
  if (!state) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-23 animate-pulse rounded-2xl border border-ink-700 bg-ink-850/60"
          />
        ))}
      </div>
    );
  }

  const tempTone = temperatureTone(state.temperature);

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard
          icon={Thermometer}
          label="Temperature"
          value={state.temperature}
          unit="°C"
          tone={tempTone}
        />
        <MetricCard
          icon={Droplets}
          label="Humidity"
          value={state.humidity}
          unit="%"
          accentClass="bg-signal-500/10 text-signal-300"
        />
        <MetricCard
          icon={Users}
          label="Occupancy"
          value={state.occupancy}
          unit="people"
          accentClass="bg-violet-500/10 text-violet-300"
        />
        <MetricCard
          icon={Zap}
          label="Energy"
          value={state.energy}
          unit="kWh"
          accentClass="bg-amber-500/10 text-amber-300"
        />
      </div>

      {state.updatedAt && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
          <Clock className="h-3.5 w-3.5" />
          Updated{" "}
          <span className="font-mono text-slate-400">
            {new Date(state.updatedAt).toLocaleTimeString()}
          </span>
        </p>
      )}
    </div>
  );
};

export default StateCards;