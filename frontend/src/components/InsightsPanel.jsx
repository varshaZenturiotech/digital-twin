import { useState } from "react";
import { ShieldAlert, CheckCircle2, RotateCcw, Loader2 } from "lucide-react";

const severityTone = {
  low: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  medium: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  high: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  critical: "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

const severityLabel = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

const describeValue = (value) => {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "number") return Number.isInteger(value) ? `${value}` : value.toFixed(1);
  return String(value);
};

const formatPreviousSettings = (previousSettings = {}) => {
  const entries = Object.entries(previousSettings)
    .filter(([, value]) => value !== undefined && value !== null)
    .slice(0, 3);
  if (!entries.length) return "previous settings";
  return entries.map(([key, value]) => `${key}: ${describeValue(value)}`).join(" · ");
};

// Runs an async action, tracking "busy" / error so a click always gives feedback.
const useAction = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err?.message || "Could not apply the change.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
};

const InsightCard = ({ item, onApply, onUndo }) => {
  const { busy, error, run } = useAction();
  const canApply = Boolean(item.deviceId && item.nextSettings);
  return (
    <div className="rounded-xl border border-ink-700 bg-ink-850/80 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-100">{item.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.reason}</p>
                </div>
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${severityTone[item.severity] ?? severityTone.medium}`}>
                  {severityLabel[item.severity] ?? "Medium"}
                </span>
              </div>

              {item.benefit?.summary && (
                <p className="mt-2 text-[11px] font-medium text-signal-300">
                  {item.action}: {item.benefit.summary}
                </p>
              )}

              <div className="mt-2 flex items-start gap-2 rounded-lg border border-ink-700 bg-ink-900/70 px-2.5 py-2 text-[11px] text-slate-300">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 text-slate-400" />
                <span>{item.action}</span>
              </div>

              {item.previousSettings && (
                <p className="mt-2 text-[10px] text-slate-500">
                  Previous: {formatPreviousSettings(item.previousSettings)}
                </p>
              )}

              {(canApply || item.previousSettings) && (
              <div className="mt-3 flex items-center gap-2">
                {canApply && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => onApply?.(item.deviceId, item.nextSettings))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-signal-500/40 bg-signal-500/10 px-2.5 py-1.5 text-[11px] font-medium text-signal-300 transition-colors hover:bg-signal-500/15 disabled:cursor-wait disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    {busy ? "Applying…" : "Apply"}
                  </button>
                )}

                {canApply && item.previousSettings && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => onUndo?.(item.deviceId, item.previousSettings))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-ink-500 hover:text-slate-200 disabled:cursor-wait disabled:opacity-60"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Undo
                  </button>
                )}
              </div>
              )}
              {error && <p className="mt-2 text-[11px] text-crit-400">{error}</p>}
            </div>
  );
};

const InsightsPanel = ({ insights = [], onApply, onUndo, loading = false, error = "" }) => {
  if (loading && !insights.length) {
    return <p className="text-sm text-slate-400">Loading suggestions…</p>;
  }

  if (error && !insights.length) {
    return <p className="text-sm text-crit-400">{error}</p>;
  }

  if (!insights.length) {
    return <p className="text-sm text-ok-300">Room is in a good range.</p>;
  }

  return (
    <div className="space-y-2">
      {insights.map((item) => (
        <InsightCard key={item.id} item={item} onApply={onApply} onUndo={onUndo} />
      ))}
    </div>
  );
};

export default InsightsPanel;