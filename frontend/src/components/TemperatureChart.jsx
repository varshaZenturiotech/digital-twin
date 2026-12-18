import { useMemo, useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ChevronLeft, ChevronRight, Thermometer, Droplets, Zap, Users, TrendingUp } from "lucide-react";

const PAGE_SIZE = 24;

// Mirrors CHART_OPTIONS / metricIconMap in App.jsx — kept local so this chart
// is a self-contained, metric-aware component rather than temperature-only.
const METRIC_META = {
  temperature: { label: "Temperature", unit: "°C", axisUnit: "°", icon: Thermometer, color: "#38bdf8", digits: 1 },
  humidity: { label: "Humidity", unit: "%", axisUnit: "%", icon: Droplets, color: "#38bdf8", digits: 0 },
  energy: { label: "Energy", unit: "kWh", axisUnit: " kWh", icon: Zap, color: "#38bdf8", digits: 2 },
  occupancy: { label: "Occupancy", unit: "people", axisUnit: " ppl", icon: Users, color: "#38bdf8", digits: 0 },
};

function CustomTooltip({ active, payload, label, meta }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-ink-600 bg-ink-900/95 px-3 py-2 shadow-xl backdrop-blur">
      <p className="font-mono text-[11px] text-slate-500">{label}</p>
      <p className="mt-0.5 flex items-baseline gap-1 font-mono text-sm font-semibold text-signal-300">
        {Number(payload[0].value).toFixed(meta.digits)}
        <span className="text-xs font-normal text-slate-400">{meta.unit}</span>
      </p>
    </div>
  );
}

const TemperatureChart = ({ readings, forecast = [], metricKey = "temperature" }) => {
  const meta = METRIC_META[metricKey] ?? METRIC_META.temperature;
  const MetaIcon = meta.icon;
  const pageCount = Math.max(1, Math.ceil(readings.length / PAGE_SIZE));
  const [page, setPage] = useState(pageCount - 1);
  const [trackedLength, setTrackedLength] = useState(readings.length);

  // Keep following the newest readings as they stream in via the socket, but
  // don't yank the user forward if they've paged back through history. This
  // adjusts state during render (React's documented pattern for syncing
  // state to a changed prop) rather than in an effect, so there's no extra
  // render or flash of the stale page.
  if (readings.length !== trackedLength) {
    const wasOnLastPage = page >= Math.max(1, Math.ceil(trackedLength / PAGE_SIZE)) - 1;
    setTrackedLength(readings.length);
    setPage(wasOnLastPage ? pageCount - 1 : Math.min(page, pageCount - 1));
  }

  const safePage = Math.min(page, pageCount - 1);
  const start = safePage * PAGE_SIZE;
  const pageReadings = readings.slice(start, start + PAGE_SIZE);

  const data = useMemo(() => {
    const historical = pageReadings.map((reading) => ({
      time: new Date(reading.timestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      value: reading.value,
      forecastValue: null,
    }));

    // The forecast curve is temperature-only (from the room physics model),
    // so it's only meaningful — and only passed in by the caller — when
    // metricKey is "temperature".
    const forecastData = (forecast ?? []).map((point) => ({
      time: point.t === 0 ? "Now" : `+${point.t}m`,
      value: null,
      forecastValue: point.temperature,
    }));

    return [...historical, ...forecastData];
  }, [pageReadings, forecast]);

  const avg = data.length
    ? (data.reduce((sum, d) => sum + (d.value ?? 0), 0) / data.length).toFixed(meta.digits)
    : "—";
  const isLive = safePage === pageCount - 1;

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-850/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal-500/10 text-signal-300">
            <TrendingUp className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-slate-200">{meta.label} History</h3>
            <p className="text-xs text-slate-500">
              {readings.length} reading{readings.length === 1 ? "" : "s"} · avg{" "}
              <span className="font-mono text-slate-400">{avg}{meta.unit}</span> this page
            </p>
          </div>
        </div>

        {isLive && readings.length > 0 && (
          <span className="flex items-center gap-1.5 rounded-full border border-ok-500/30 bg-ok-500/10 px-2.5 py-1 text-[11px] font-medium text-ok-400">
            <span className="h-1.5 w-1.5 rounded-full bg-ok-500 animate-pulse-ring" />
            Live
          </span>
        )}
      </div>

      <div className="mt-3 h-64 w-full sm:h-72">
        {data.length > 0 ? (
          <ResponsiveContainer>
            <AreaChart data={data} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="temperatureFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={meta.color} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={meta.color} stopOpacity={0} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke="#16283d" vertical={false} />

              <XAxis
                dataKey="time"
                stroke="#4a6580"
                tick={{ fill: "#64748b", fontSize: 11, fontFamily: "JetBrains Mono, monospace" }}
                tickLine={false}
                axisLine={{ stroke: "#16283d" }}
                minTickGap={24}
              />

              <YAxis
                stroke="#4a6580"
                tick={{ fill: "#64748b", fontSize: 11, fontFamily: "JetBrains Mono, monospace" }}
                tickLine={false}
                axisLine={false}
                width={40}
                domain={["dataMin - 2", "dataMax + 2"]}
                unit={meta.axisUnit}
              />

              <Tooltip content={<CustomTooltip meta={meta} />} cursor={{ stroke: "#2c4867", strokeWidth: 1 }} />

              <Area
                type="monotone"
                dataKey="value"
                stroke={meta.color}
                strokeWidth={2}
                fill="url(#temperatureFill)"
                dot={false}
                activeDot={{ r: 4, fill: meta.color, stroke: "#0a1420", strokeWidth: 2 }}
                isAnimationActive={false}
              />
              {forecast?.length > 0 && (
                <Area
                  type="monotone"
                  dataKey="forecastValue"
                  stroke="#fbbf24"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  fill="none"
                  dot={false}
                  activeDot={{ r: 4, fill: "#fbbf24", stroke: "#0a1420", strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-500">
            <MetaIcon className="h-6 w-6" />
            <p className="text-sm">No {meta.label.toLowerCase()} readings yet</p>
          </div>
        )}
      </div>

      {pageCount > 1 && (
        <div className="mt-3 flex items-center justify-between border-t border-ink-700 pt-3">
          <p className="text-xs text-slate-500">
            Showing{" "}
            <span className="font-mono text-slate-400">
              {start + 1}–{Math.min(start + PAGE_SIZE, readings.length)}
            </span>{" "}
            of <span className="font-mono text-slate-400">{readings.length}</span>
          </p>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              className="flex items-center gap-1 rounded-lg border border-ink-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-signal-500/50 hover:text-signal-300 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <span className="px-1 font-mono text-xs text-slate-500">
              {safePage + 1} / {pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={safePage >= pageCount - 1}
              className="flex items-center gap-1 rounded-lg border border-ink-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-signal-500/50 hover:text-signal-300 disabled:pointer-events-none disabled:opacity-30"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TemperatureChart;