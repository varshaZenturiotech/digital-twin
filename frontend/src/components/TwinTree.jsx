import { useMemo, useState } from "react";
import {
  Building2,
  Layers,
  DoorOpen,
  ChevronRight,
  ChevronLeft,
  Wifi,
  WifiOff,
  Thermometer,
} from "lucide-react";

const DEVICES_PER_PAGE = 3;

// People count reads better as a whole number ("5 people", not "5.00
// people"); every other sensor unit (°C, %, kWh) is shown to 2 decimals.
function formatSensorValue(value, unit) {
  if (typeof value !== "number" || Number.isNaN(value)) return value;
  if (unit === "people") return Math.round(value).toString();
  return value.toFixed(2);
}

function StatusDot({ offline }) {
  return (
    <span className="relative flex h-2 w-2 shrink-0">
      {!offline && (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok-400 opacity-60" />
      )}
      <span
        className={`relative inline-flex h-2 w-2 rounded-full ${
          offline ? "bg-crit-500" : "bg-ok-500"
        }`}
      />
    </span>
  );
}

function DeviceSensorList({ devices }) {
  const [page, setPage] = useState(0);

  const pageCount = Math.max(1, Math.ceil(devices.length / DEVICES_PER_PAGE));
  const safePage = Math.min(page, pageCount - 1);
  const start = safePage * DEVICES_PER_PAGE;
  const visible = devices.slice(start, start + DEVICES_PER_PAGE);

  return (
    <div className="ml-6 mb-2 space-y-1.5 border-l border-ink-700 pl-4 animate-fade-in">
      {visible.map((device) => {
        const offline = device.status === "OFFLINE";
        return (
          <div
            key={device._id}
            className="rounded-lg border border-ink-700/70 bg-ink-900/60 px-2.5 py-2"
          >
            <div className="flex items-center gap-2">
              <StatusDot offline={offline} />
              <p className="truncate text-xs font-medium text-slate-300">{device.name}</p>
              {offline ? (
                <WifiOff className="ml-auto h-3 w-3 shrink-0 text-crit-400" />
              ) : (
                <Wifi className="ml-auto h-3 w-3 shrink-0 text-ok-400/70" />
              )}
            </div>

            {device.sensors.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 pl-4">
                {device.sensors.map((sensor) => (
                  <span key={sensor._id} className="flex items-center gap-1 text-[11px] text-slate-500">
                    <span className="h-1 w-1 rounded-full bg-ink-500" />
                    <span className="capitalize text-slate-400">{sensor.name.split(" — ")[0]}</span>
                    <span className="font-mono text-slate-300">
                      {sensor.latestReading
                        ? `${formatSensorValue(sensor.latestReading.value, sensor.unit)}${sensor.unit ? ` ${sensor.unit}` : ""}`
                        : "—"}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {devices.length > DEVICES_PER_PAGE && (
        <div className="flex items-center justify-between pt-0.5">
          <p className="text-[11px] text-slate-500">
            {start + 1}–{Math.min(start + DEVICES_PER_PAGE, devices.length)} of {devices.length}
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              aria-label="Previous devices"
              className="rounded-md border border-ink-700 p-1 text-slate-400 transition-colors hover:border-signal-500/50 hover:text-signal-300 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={safePage >= pageCount - 1}
              aria-label="Next devices"
              className="rounded-md border border-ink-700 p-1 text-slate-400 transition-colors hover:border-signal-500/50 hover:text-signal-300 disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function RoomRow({ room, selected, onSelectRoom, selectedRoomDevices }) {
  return (
    <div>
      <button
        type="button"
        onClick={() => onSelectRoom?.(room._id)}
        aria-current={selected ? "true" : undefined}
        className={`group flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-sm transition-all duration-150 ${
          selected
            ? "border-signal-500/40 bg-signal-500/10 text-slate-100"
            : "border-transparent text-slate-300 hover:border-ink-600 hover:bg-ink-800/70"
        }`}
      >
        <DoorOpen
          className={`h-4 w-4 shrink-0 ${selected ? "text-signal-300" : "text-slate-500 group-hover:text-slate-400"}`}
        />
        <span className="truncate">{room.name}</span>

        {room.state?.temperature != null && (
          <span className="ml-auto flex items-center gap-1 rounded-full bg-ink-900/70 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
            <Thermometer className="h-3 w-3 text-slate-500" />
            {formatSensorValue(room.state.temperature)}°C
          </span>
        )}
      </button>

      {selected && selectedRoomDevices?.length > 0 && (
        <DeviceSensorList key={room._id} devices={selectedRoomDevices} />
      )}
    </div>
  );
}

function CollapsibleSection({ open, onToggle, icon: Icon, label, iconClass, children }) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left text-[13px] font-semibold text-slate-200 transition-colors hover:text-signal-300"
      >
        <ChevronRight
          className={`h-3.5 w-3.5 text-slate-500 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
        />
        <Icon className={`h-3.5 w-3.5 ${iconClass}`} />
        <span className="truncate">{label}</span>
      </button>

      {open && <div className="mt-1 space-y-1">{children}</div>}
    </div>
  );
}

const TwinTree = ({ buildings, selectedRoomId, selectedRoomDevices, onSelectRoom }) => {
  const [collapsed, setCollapsed] = useState(() => new Set());

  const toggle = (key) =>
    setCollapsed((current) => {
      const next = new Set(current);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  const roomCount = useMemo(
    () => buildings.reduce((sum, b) => sum + b.floors.reduce((s, f) => s + f.rooms.length, 0), 0),
    [buildings]
  );

  if (buildings.length === 0) {
    return (
      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-200">Digital Twin Structure</h2>
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-8 animate-pulse rounded-lg bg-ink-800/70" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-200">Digital Twin Structure</h2>
        <span className="rounded-full bg-ink-800 px-2 py-0.5 font-mono text-[11px] text-slate-400">
          {roomCount} rooms
        </span>
      </div>

      <div className="space-y-3">
        {buildings.map((building) => (
          <CollapsibleSection
            key={building._id}
            open={!collapsed.has(building._id)}
            onToggle={() => toggle(building._id)}
            icon={Building2}
            iconClass="text-signal-400"
            label={building.name}
          >
            <div className="ml-2.5 space-y-2 border-l border-ink-700 pl-3">
              {building.floors?.map((floor) => (
                <CollapsibleSection
                  key={floor._id}
                  open={!collapsed.has(floor._id)}
                  onToggle={() => toggle(floor._id)}
                  icon={Layers}
                  iconClass="text-slate-400"
                  label={floor.name}
                >
                  <div className="ml-2.5 space-y-1 border-l border-ink-700/70 pl-3">
                    {floor.rooms?.map((room) => (
                      <RoomRow
                        key={room._id}
                        room={room}
                        selected={room._id === selectedRoomId}
                        onSelectRoom={onSelectRoom}
                        selectedRoomDevices={selectedRoomDevices}
                      />
                    ))}
                  </div>
                </CollapsibleSection>
              ))}
            </div>
          </CollapsibleSection>
        ))}
      </div>
    </div>
  );
};

export default TwinTree;