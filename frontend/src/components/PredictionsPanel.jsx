import { AlertTriangle } from "lucide-react";

const fmt = (v, digits = 1) => (v == null ? "—" : Number(v).toFixed(digits));

const PredictionsPanel = ({ prediction, loading = false, error = "" }) => {
  if (loading && !prediction) {
    return <p className="text-sm text-slate-400">Loading predictions…</p>;
  }

  if (!prediction) {
    return <p className={`text-sm ${error ? "text-crit-400" : "text-slate-400"}`}>{error || "No prediction available yet."}</p>;
  }

  const { current, predictions = [], warnings = [] } = prediction;

  return (
    <div className="space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
            <div />
            {predictions.map((p) => (
              <div key={p.minutes} className="text-slate-500">{p.minutes} min</div>
            ))}

            <div className="text-left text-slate-400">Temp</div>
            {predictions.map((p) => (
              <div key={p.minutes} className="font-mono text-slate-200">{fmt(p.temperature)}°C</div>
            ))}

            <div className="text-left text-slate-400">Humidity</div>
            {predictions.map((p) => (
              <div key={p.minutes} className="font-mono text-slate-200">{fmt(p.humidity, 0)}%</div>
            ))}

            <div className="text-left text-slate-400">Power</div>
            {predictions.map((p) => (
              <div key={p.minutes} className="font-mono text-slate-200">{fmt(p.energy, 2)} kW</div>
            ))}
          </div>

          {current && (
            <p className="text-[10px] text-slate-500">
              Now: {fmt(current.temperature)}°C · {fmt(current.humidity, 0)}% · {fmt(current.energy, 2)} kW
            </p>
          )}

          {warnings.map((w) => (
            <div key={w.metric} className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {w.title} — predicted {fmt(w.predictedValue)} in {w.horizonMinutes} min (threshold {fmt(w.threshold)}).
              </span>
            </div>
          ))}
    </div>
  );
};

export default PredictionsPanel;