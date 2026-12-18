import { useState } from "react";
import { CheckCircle2, HelpCircle, Loader2 } from "lucide-react";

const severityTone = {
  low: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  medium: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  high: "border-orange-500/30 bg-orange-500/10 text-orange-300",
};

const severityLabel = { low: "Low", medium: "Medium", high: "High" };

const formatSettings = (settings = {}) =>
  Object.entries(settings)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${typeof v === "boolean" ? (v ? "On" : "Off") : v}`)
    .join(" · ");

// A recommendation that wouldn't change anything is not worth an Apply button.
const changesSomething = (d) =>
  Object.entries(d.recommended ?? {}).some(([k, v]) => d.current?.[k] !== v);

const RecommendationCard = ({ item, onApply }) => {
  const [whyOpen, setWhyOpen] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const apply = async (d) => {
    if (busyId) return;
    setBusyId(d.deviceId);
    setError("");
    try {
      await onApply?.(d.deviceId, d.recommended);
    } catch (err) {
      setError(err?.message || "Could not apply the change.");
    } finally {
      setBusyId(null);
    }
  };
  const impact = item.expectedImpact ?? {};
  const hasImpact = impact.estimatedPowerReductionKw != null;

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

      {hasImpact && (
        <p className="mt-2 text-[11px] font-medium text-signal-300">
          Estimated power reduction: {impact.estimatedPowerReductionKw.toFixed(2)} kW
          {impact.estimatedEnergySavingKwhOver1h != null && (
            <span className="text-slate-400"> · ~{impact.estimatedEnergySavingKwhOver1h.toFixed(2)} kWh saved over 1h</span>
          )}
        </p>
      )}

      <div className="mt-2 space-y-1">
        {(item.devices ?? []).map((d) => (
          <p key={d.deviceId} className="text-[10px] text-slate-500">
            {d.deviceName}: {formatSettings(d.current)} → {formatSettings(d.recommended)}
          </p>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-2">
        {item.actionable && (item.devices ?? []).filter(changesSomething).map((d) => (
          <button
            key={d.deviceId}
            type="button"
            disabled={busyId != null}
            onClick={() => apply(d)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-signal-500/40 bg-signal-500/10 px-2.5 py-1.5 text-[11px] font-medium text-signal-300 transition-colors hover:bg-signal-500/15 disabled:cursor-wait disabled:opacity-60"
          >
            {busyId === d.deviceId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {busyId === d.deviceId ? "Applying…" : `Apply ${(item.devices?.length ?? 1) > 1 ? d.deviceName : ""}`}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setWhyOpen((v) => !v)}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-800/70 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-ink-500 hover:text-slate-200"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          Why am I seeing this?
        </button>
      </div>

      {error && <p className="mt-2 text-[11px] text-crit-400">{error}</p>}

      {whyOpen && item.explanation && (
        <div className="mt-2 rounded-lg border border-ink-700 bg-ink-900/70 px-2.5 py-2 text-[11px] text-slate-300">
          {Object.entries(item.explanation).map(([key, value]) => (
            <p key={key}>
              <span className="text-slate-500">{key}:</span> {String(value)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
};

const RecommendationsPanel = ({ recommendations = [], onApply, loading = false, error = "" }) => {
  if (loading && !recommendations.length) {
    return <p className="text-sm text-slate-400">Loading recommendations…</p>;
  }

  if (error && !recommendations.length) {
    return <p className="text-sm text-crit-400">{error}</p>;
  }

  if (!recommendations.length) {
    return (
      <p className="text-sm text-slate-400">
        <span className="font-semibold text-slate-200">Recommendations</span> — no changes needed right now.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {recommendations.map((item) => (
        <RecommendationCard key={item.id + (item.devices?.[0]?.deviceId ?? "")} item={item} onApply={onApply} />
      ))}
    </div>
  );
};

export default RecommendationsPanel;