import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

const fmt = (ms) => {
  if (ms == null) return null;
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 2) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  return `${min}m ago`;
};

export default function LiveStatusPill({ connected, lastUpdated }) {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const relative = fmt(lastUpdated);

  if (!connected) {
    return (
      <div
        className="flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 shadow-xl backdrop-blur-md"
        title="Realtime stream unavailable — trying to reconnect"
        aria-live="polite"
      >
        <WifiOff className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">CONNECTION LOST</span>
        <span className="sm:hidden">OFFLINE</span>
        <span className="hidden text-amber-200/80 sm:inline">Reconnecting...</span>
      </div>
    );
  }

  return (
    <div
      className="flex items-center gap-2 rounded-full border border-ok-500/30 bg-ok-500/10 px-3 py-1.5 text-xs font-medium text-ok-400 shadow-xl backdrop-blur-md"
      title="Realtime stream active"
      aria-live="polite"
    >
      <span className="relative flex h-2.5 w-2.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok-400 opacity-80" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-ok-500" />
      </span>
      <span className="hidden sm:inline">LIVE</span>
      {relative && (
        <>
          <span className="hidden text-slate-400 sm:inline">·</span>
          <span className="hidden font-normal text-slate-400 sm:inline">Last updated {relative}</span>
        </>
      )}
    </div>
  );
}