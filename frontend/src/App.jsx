// App.jsx
import { useEffect, useState, useCallback, useMemo } from "react";
import {
  Activity,
  Building2,
  Droplets,
  Gauge,
  History,
  Lightbulb,
  Target,
  TrendingUp,
  Thermometer,
  Users,
  Zap,
} from "lucide-react";
import {
  getBuildingsTree,
  getRoomDetail,
  getSensorHistory,
  getRoomForecast,
  controlDevice,
  applyRoomRecommendation,
} from "./services/api";
import TwinTree from "./components/TwinTree";
import TemperatureChart from "./components/TemperatureChart";
import Room3D from "./components/Room3D";
import DeviceControls from "./components/DeviceControls";
import ClimatePanel from "./components/ClimatePanel";
import InsightsPanel from "./components/InsightsPanel";
import RecommendationsPanel from "./components/RecommendationsPanel";
import PredictionsPanel from "./components/PredictionsPanel";
import LiveStatusPill from "./components/LiveStatusPill";
import useRoomSocket from "./hooks/useRoomSocket";
import useRoomInsights from "./hooks/useRoomInsights";
import { applySensorValuesToSettings } from "./utils/appliances";
import { buildClimateModel, buildSlice } from "./utils/roomClimate";

const CHART_OPTIONS = [
  { key: "temperature", label: "Temperature", unit: "°C" },
  { key: "humidity", label: "Humidity", unit: "%" },
  { key: "energy", label: "Energy", unit: "kWh" },
  { key: "occupancy", label: "Occupancy", unit: "people" },
];

const INTELLIGENCE_TABS = [
  {
    key: "suggestions",
    label: "Suggestions",
    subtitle: "Sorted by impact",
    icon: Lightbulb,
    tint: "bg-amber-500/10 text-amber-300",
  },
  {
    key: "recommendations",
    label: "Recommendations",
    subtitle: "Proposed actions, sorted by impact",
    icon: Target,
    tint: "bg-signal-500/10 text-signal-300",
  },
  {
    key: "predictions",
    label: "Predictions",
    subtitle: "Rule-based simulation, not machine learning",
    icon: TrendingUp,
    tint: "bg-sky-500/10 text-sky-300",
  },
];

const formatRelativeTime = (value) => {
  if (!value) return "No data";
  const diffSeconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (diffSeconds < 10) return "just now";
  if (diffSeconds < 60) return `${diffSeconds}s ago`;
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
};

const metricIconMap = {
  temperature: Thermometer,
  humidity: Droplets,
  energy: Zap,
  occupancy: Users,
};

const metricTone = (key, value) => {
  if (value == null) return "neutral";
  if (key === "temperature") {
    if (value < 21 || value > 25) return "warn";
    return "ok";
  }
  if (key === "humidity") {
    if (value < 35 || value > 65) return "warn";
    return "ok";
  }
  if (key === "energy") {
    if (value > 2.5) return "warn";
    return "ok";
  }
  if (key === "occupancy") {
    if (value > 12) return "warn";
    return "ok";
  }
  return "neutral";
};

const toneClasses = {
  ok: "text-ok-400 bg-ok-500/10 border-ok-500/30",
  warn: "text-warn-400 bg-warn-500/10 border-warn-500/30",
  neutral: "text-slate-300 bg-slate-500/10 border-slate-500/30",
};

function RoomOverviewCard({ label, value, unit, hint, icon: Icon, tone = "neutral" }) {
  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-900/85 p-3.5 shadow-xl backdrop-blur-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-[0.2em] text-slate-500">{label}</p>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
              {value == null ? "—" : Number(value).toFixed(label === "Temperature" ? 1 : 0)}
            </span>
            {unit && <span className="text-sm text-slate-400">{unit}</span>}
          </div>
          {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
        </div>
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl border ${toneClasses[tone]}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
    </div>
  );
}

function RoomStatusCard({ roomState }) {
  if (!roomState) {
    return (
      <div className="rounded-2xl border border-ink-700 bg-ink-900/85 p-4 shadow-xl backdrop-blur-md">
        <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">Room status</p>
        <div className="mt-3 h-4 w-24 animate-pulse rounded-full bg-ink-700" />
      </div>
    );
  }

  const issues = [];
  if (roomState.temperature != null && (roomState.temperature < 21 || roomState.temperature > 25)) {
    issues.push(`Temperature ${roomState.temperature.toFixed(1)}°C is outside comfort range.`);
  }
  if (roomState.humidity != null && (roomState.humidity < 35 || roomState.humidity > 65)) {
    issues.push(`Humidity ${roomState.humidity.toFixed(0)}% is outside the target band.`);
  }
  if (roomState.occupancy != null && roomState.occupancy > 12) {
    issues.push(`Occupancy ${roomState.occupancy} exceeds the standing limit.`);
  }

  const label = issues.length ? "Attention Required" : "Normal";
  const tone = issues.length ? "warn" : "ok";

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-900/85 p-4 shadow-xl backdrop-blur-md">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">Room status</p>
          <div className="mt-2 flex items-center gap-2">
            <span className={`inline-flex h-2.5 w-2.5 rounded-full ${tone === "ok" ? "bg-ok-500" : "bg-warn-500"}`} />
            <span className="text-sm font-semibold text-slate-100">{label}</span>
          </div>
        </div>
        <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${toneClasses[tone]}`}>
          {tone === "ok" ? "Normal" : "Watch"}
        </span>
      </div>
      <div className="mt-3 space-y-1.5 text-[12px] text-slate-400">
        <p>{issues.length ? issues[0] : "Temperature, humidity, and occupancy remain within the configured comfort bands."}</p>
        <p className="flex items-center gap-1.5 text-slate-500">
          <Activity className="h-3.5 w-3.5" />
          Devices {roomState.energy != null ? "Online" : "Awaiting telemetry"}
        </p>
      </div>
    </div>
  );
}

function MetricChartPanel({ metricKey, data, loading, error }) {
  const option = CHART_OPTIONS.find((option) => option.key === metricKey) ?? CHART_OPTIONS[0];
  const values = data.filter((point) => point.value != null && !Number.isNaN(Number(point.value)));

  if (loading) {
    return (
      <div className="rounded-2xl border border-ink-700 bg-ink-900/80 p-4 text-sm text-slate-400 shadow-xl backdrop-blur-md">
        Loading {option.label.toLowerCase()} history...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-ink-700 bg-ink-900/80 p-4 text-sm text-crit-400 shadow-xl backdrop-blur-md">
        {error}
      </div>
    );
  }

  if (!values.length) {
    return (
      <div className="rounded-2xl border border-ink-700 bg-ink-900/80 p-4 text-sm text-slate-400 shadow-xl backdrop-blur-md">
        No historical data available.
      </div>
    );
  }

  const maxValue = Math.max(...values.map((point) => Number(point.value)));
  const minValue = Math.min(...values.map((point) => Number(point.value)));

  return (
    <div className="rounded-2xl border border-ink-700 bg-ink-900/80 p-4 shadow-xl backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal-500/10 text-signal-300">
            {(() => {
              const Icon = metricIconMap[metricKey] ?? Gauge;
              return <Icon className="h-4 w-4" />;
            })()}
          </span>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">{option.label}</h3>
            <p className="text-[11px] text-slate-500">
              Latest: {values[values.length - 1].value.toFixed(
                metricKey === "temperature" ? 1 : metricKey === "humidity" ? 0 : 2
              )}{" "}
              {option.unit}
            </p>
          </div>
        </div>
        <div className="rounded-full border border-slate-600 bg-slate-900/80 px-2 py-1 text-[10px] text-slate-400">
          {maxValue.toFixed(metricKey === "temperature" ? 1 : metricKey === "humidity" ? 0 : 2)} /{" "}
          {minValue.toFixed(metricKey === "temperature" ? 1 : metricKey === "humidity" ? 0 : 2)}
        </div>
      </div>
      <div className="space-y-2">
        {values.slice(-8).map((point, index) => (
          <div
            key={`${point.timestamp ?? index}`}
            className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-lg border border-ink-700 bg-ink-850/50 px-2.5 py-2"
          >
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-signal-400" />
              <span className="text-[11px] text-slate-400">
                {point.time ?? new Date(point.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-200 tabular-nums">
              {Number(point.value).toFixed(metricKey === "temperature" ? 1 : metricKey === "humidity" ? 0 : 2)}{" "}
              {option.unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function App() {
  const [buildings, setBuildings] = useState([]);
  const [buildingsLoading, setBuildingsLoading] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState(null);
  const [selectedDeviceId, setSelectedDeviceId] = useState(null);
  const [roomDetail, setRoomDetail] = useState(null);
  const [tempReadings, setTempReadings] = useState([]);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [dockView, setDockView] = useState(null);
  const [climate, setClimate] = useState({ layer: "off", particles: true, height: 1.1, opacity: 0.72 });
  const [forecastMinutes, setForecastMinutes] = useState(0);
  const [forecastCurve, setForecastCurve] = useState([]);
  const [chartMetric, setChartMetric] = useState("temperature");
  const [chartRange, setChartRange] = useState("1h");
  const [historyByMetric, setHistoryByMetric] = useState({
    temperature: [],
    humidity: [],
    energy: [],
    occupancy: [],
  });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  const loadBuildings = useCallback(async () => {
    try {
      const response = await getBuildingsTree();
      setBuildings(response.data);
      setSelectedRoomId(
        (current) => current ?? response.data[0]?.floors?.[0]?.rooms?.[0]?._id ?? null
      );
    } catch (error) {
      console.error("Failed to load building tree:", error);
    } finally {
      setBuildingsLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadBuildings(); }, [loadBuildings]);

  const loadRoomDetail = useCallback(async (roomId) => {
    if (!roomId) {
      setRoomDetail(null);
      setTempReadings([]);
      setHistoryByMetric({ temperature: [], humidity: [], energy: [], occupancy: [] });
      return;
    }
    try {
      const response = await getRoomDetail(roomId);
      const syncedDevices = (response.data.devices ?? []).map((device) => ({
        ...device,
        settings: applySensorValuesToSettings(device),
      }));
      setRoomDetail({ ...response.data, devices: syncedDevices });

      const sensorMap = new Map();
      syncedDevices.forEach((device) => {
        (device.sensors ?? []).forEach((sensor) => {
          if (!sensorMap.has(sensor.type)) {
            sensorMap.set(sensor.type, sensor);
          }
        });
      });

      const nextHistory = { temperature: [], humidity: [], energy: [], occupancy: [] };
      const sensorTypes = ["temperature", "humidity", "energy", "occupancy"];
      setHistoryLoading(true);
      setHistoryError("");

      await Promise.all(
        sensorTypes.map(async (type) => {
          const sensor = sensorMap.get(type);
          if (!sensor?._id) return;
          try {
            const history = await getSensorHistory(sensor._id);
            nextHistory[type] = (history.data ?? []).map((entry) => ({
              timestamp: entry.timestamp,
              value: entry.value,
              time: new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            }));
          } catch (error) {
            console.error(`Failed to load ${type} history:`, error);
          }
        })
      );

      setHistoryByMetric(nextHistory);
      setTempReadings(nextHistory.temperature);
    } catch (error) {
      console.error("Failed to load room detail:", error);
      setHistoryError("Unable to load room telemetry.");
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { loadRoomDetail(selectedRoomId); }, [selectedRoomId, loadRoomDetail]);

  const handleRoomStateUpdated = useCallback((data) => {
    setBuildings((current) =>
      current.map((building) => ({
        ...building,
        floors: building.floors.map((floor) => ({
          ...floor,
          rooms: floor.rooms.map((room) =>
            room._id === data.roomId ? { ...room, state: data.state } : room
          ),
        })),
      }))
    );
    setRoomDetail((current) =>
      current && current.room._id === data.roomId ? { ...current, state: data.state } : current
    );
  }, []);

  const handleReadingAdded = useCallback((data, currentRoomId) => {
    setRoomDetail((current) => {
      if (!current || current.room._id !== data.roomId?.toString()) return current;
      const nextDevices = current.devices.map((device) => {
        if (device._id !== data.deviceId?.toString()) return device;
        const nextSensors = (device.sensors ?? []).map((sensor) =>
          sensor._id === data.sensorId
            ? { ...sensor, latestReading: { value: data.value, timestamp: data.timestamp } }
            : sensor
        );
        return {
          ...device,
          sensors: nextSensors,
          settings: applySensorValuesToSettings({ ...device, sensors: nextSensors }),
        };
      });
      return { ...current, devices: nextDevices };
    });

    if (data.roomId !== currentRoomId || data.type !== "temperature") return;
    setTempReadings((current) => [...current, { value: data.value, timestamp: data.timestamp }]);
  }, []);

  const handleDeviceSettingsUpdated = useCallback((data) => {
    setRoomDetail((current) => {
      if (!current || current.room._id !== data.roomId?.toString()) return current;
      return {
        ...current,
        devices: current.devices.map((d) =>
          d._id === data.deviceId?.toString() ? { ...d, settings: data.settings } : d
        ),
      };
    });
  }, []);

  const { socketConnected, lastUpdated } = useRoomSocket({
    selectedRoomId,
    onRoomStateUpdated: handleRoomStateUpdated,
    onReadingAdded: handleReadingAdded,
    onDeviceSettingsUpdated: handleDeviceSettingsUpdated,
  });

  const {
    insights, insightsLoading, insightsError,
    recommendations, recommendationsLoading, recommendationsError,
    prediction, predictionsLoading, predictionsError,
    refreshAllInsights,
  } = useRoomInsights(selectedRoomId);

  const handle3DRoomSelect = useCallback((roomId) => {
    setSelectedRoomId(roomId);
    setSelectedDeviceId(null);
  }, []);
  const handleDeviceSelect = useCallback((deviceId) => {
    setSelectedDeviceId((current) => (current === deviceId ? null : deviceId));
  }, []);

  const handleDeviceStateChange = useCallback(
    (newState, updatedDevice) => {
      setRoomDetail((current) => {
        if (!current) return current;
        return {
          ...current,
          state: newState,
          devices: updatedDevice
            ? current.devices.map((d) =>
                d._id === updatedDevice._id.toString()
                  ? { ...d, settings: updatedDevice.settings }
                  : d
              )
            : current.devices,
        };
      });
      setBuildings((current) =>
        current.map((building) => ({
          ...building,
          floors: building.floors.map((floor) => ({
            ...floor,
            rooms: floor.rooms.map((room) =>
              room._id === selectedRoomId ? { ...room, state: newState } : room
            ),
          })),
        }))
      );
      if (newState?.temperature != null) {
        setTempReadings((current) => [
          ...current,
          { value: newState.temperature, timestamp: new Date().toISOString() },
        ]);
      }
      refreshAllInsights();
    },
    [selectedRoomId, refreshAllInsights]
  );

  const apiErrorMessage = (error) =>
    error?.response?.data?.message ?? error?.message ?? "Could not apply the change.";

  // Suggestions tab: Apply / Undo. Uses the same path as the Device Controls
  // panel, so the room, device cards and 3D scene update straight away.
  // Errors are re-thrown so the panel can show them next to the button.
  const handleRecommendationAction = useCallback(
    async (deviceId, nextSettings) => {
      if (!deviceId || !nextSettings) return;
      try {
        const res = await controlDevice(deviceId, nextSettings);
        handleDeviceStateChange(res.data?.data?.state, res.data?.data?.device);
      } catch (error) {
        console.error("Failed to apply suggestion:", error);
        throw new Error(apiErrorMessage(error), { cause: error });
      }
    },
    [handleDeviceStateChange]
  );

  // Recommendations tab: Apply (validated server-side).
  const handleApplyRecommendation = useCallback(
    async (deviceId, recommendedSettings) => {
      if (!selectedRoomId || !deviceId || !recommendedSettings) return;
      try {
        const res = await applyRoomRecommendation(selectedRoomId, deviceId, recommendedSettings);
        handleDeviceStateChange(res.data?.state, res.data?.device);
      } catch (error) {
        console.error("Failed to apply recommendation:", error);
        throw new Error(apiErrorMessage(error), { cause: error });
      }
    },
    [selectedRoomId, handleDeviceStateChange]
  );

  const roomState = roomDetail?.state;
  const roomDevices = roomDetail?.devices;
  const deskCount = roomDetail?.room?.deskCount;

  const overviewCards = [
    { key: "temperature", label: "Temperature", value: roomState?.temperature, unit: "°C", icon: Thermometer, tone: metricTone("temperature", roomState?.temperature), hint: roomState?.updatedAt ? `Updated ${formatRelativeTime(roomState.updatedAt)}` : "Awaiting telemetry" },
    { key: "humidity", label: "Humidity", value: roomState?.humidity, unit: "%", icon: Droplets, tone: metricTone("humidity", roomState?.humidity), hint: roomState?.updatedAt ? `Updated ${formatRelativeTime(roomState.updatedAt)}` : "Awaiting telemetry" },
    { key: "occupancy", label: "Occupancy", value: roomState?.occupancy, unit: "people", icon: Users, tone: metricTone("occupancy", roomState?.occupancy), hint: roomState?.occupancy != null ? `${roomState.occupancy} people in room` : "No occupancy data" },
    { key: "energy", label: "Energy", value: roomState?.energy, unit: "kWh", icon: Zap, tone: metricTone("energy", roomState?.energy), hint: roomState?.energy != null ? "Current estimated load" : "No energy data" },
  ];

  const selectedHistory = historyByMetric[chartMetric] ?? [];
  const visibleHistory = selectedHistory;

  useEffect(() => {
    if (!selectedRoomId || !roomState) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForecastCurve([]);
      return;
    }
    const loadForecast = async () => {
      try {
        if (forecastMinutes === 0) { setForecastCurve([]); return; }
        const response = await getRoomForecast(selectedRoomId, forecastMinutes);
        setForecastCurve(response?.data?.curve ?? []);
      } catch (error) {
        console.error("Failed to load room forecast:", error);
        setForecastCurve([]);
      }
    };
    loadForecast();
  }, [selectedRoomId, roomState, forecastMinutes]);

  const forecastState = useMemo(() => {
    if (forecastMinutes === 0 || !forecastCurve.length) return roomState ?? null;
    const finalPoint = forecastCurve[forecastCurve.length - 1];
    if (!finalPoint) return roomState ?? null;
    return {
      ...(roomState ?? {}),
      temperature: finalPoint.temperature,
      humidity: finalPoint.humidity,
      energy: finalPoint.energy,
    };
  }, [forecastCurve, forecastMinutes, roomState]);

  const climateModel = useMemo(
    () => (forecastState ? buildClimateModel(forecastState, roomDevices ?? [], { seatCount: deskCount ?? 20 }) : null),
    [forecastState, roomDevices, deskCount]
  );
  const climateSlice = useMemo(
    () => (climateModel && climate.layer !== "off" ? buildSlice(climateModel, climate.layer, climate.height) : null),
    [climateModel, climate.layer, climate.height]
  );
  const climateForScene = useMemo(
    () => (climateModel && climateSlice
      ? { model: climateModel, slice: climateSlice, particles: climate.particles, opacity: climate.opacity }
      : null),
    [climateModel, climateSlice, climate.particles, climate.opacity]
  );

  const allRooms = buildings.flatMap((b) => b.floors.flatMap((f) => f.rooms));

  const breadcrumb = (() => {
    if (!roomDetail) return null;
    for (const building of buildings) {
      for (const floor of building.floors) {
        if (floor.rooms.some((r) => r._id === roomDetail.room._id)) {
          return `${building.name} / ${floor.name}`;
        }
      }
    }
    return null;
  })();

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-ink-950 text-slate-200">
      {/* ── Top bar ── */}
      <header className="z-30 flex shrink-0 items-center justify-between gap-3 border-b border-ink-800 bg-ink-900/85 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-ink-600 bg-ink-850 text-signal-400">
            <Building2 className="h-4 w-4" />
          </span>
          <div className="min-w-0 leading-tight">
            <h1 className="truncate text-sm font-bold tracking-tight text-slate-50">
              Digital Twin Dashboard
            </h1>
            <p className="truncate text-[11px] text-slate-500">
              {roomDetail?.room?.name ?? "Loading room"}
              {breadcrumb ? <span className="text-slate-600"> · {breadcrumb}</span> : null}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-2.5 rounded-full border border-ink-700 bg-ink-900/85 px-3 py-1.5 text-[11px] lg:flex">
            <span className="flex items-center gap-1.5 text-slate-300">
              <i className="h-2 w-2 rounded-full bg-signal-400" /> Comfort
            </span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <i className="h-2 w-2 rounded-full bg-warn-500" /> Watch
            </span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <i className="h-2 w-2 rounded-full bg-crit-500" /> Critical
            </span>
          </div>
          <LiveStatusPill connected={socketConnected} lastUpdated={lastUpdated} />
        </div>
      </header>

      {/* ── Body ── */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left: structure tree */}
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-r border-ink-800 bg-ink-900/50 p-4 scrollbar-twin lg:block">
          <TwinTree
            buildings={buildings}
            selectedRoomId={selectedRoomId}
            selectedRoomDevices={roomDetail?.devices}
            onSelectRoom={setSelectedRoomId}
          />
        </aside>

        {/* Center: 3D viewport */}
        <main className="relative min-w-0 flex-1 overflow-hidden">
          <div className="absolute inset-0">
            <Room3D
              rooms={allRooms}
              selectedRoomId={selectedRoomId}
              selectedDeviceId={selectedDeviceId}
              onSelectRoom={handle3DRoomSelect}
              onSelectDevice={handleDeviceSelect}
              selectedRoomDevices={roomDetail?.devices ?? []}
              isLoading={buildingsLoading}
              climate={climateForScene}
              fill
            />
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-ink-950/60 via-transparent to-ink-950/70" />

          {/* KPI strip — single source of truth for live metrics */}
          {roomState && (
            <div className="pointer-events-none absolute inset-x-3 top-3 lg:inset-x-4 lg:top-4">
              <div className="grid gap-3 xl:grid-cols-[1.6fr_1fr]">
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  {overviewCards.map(({ key, ...card }) => (
                    <RoomOverviewCard key={key} {...card} />
                  ))}
                </div>
                <RoomStatusCard roomState={roomState} />
              </div>
            </div>
          )}

          {/* Climate pill */}
          <div className="pointer-events-none absolute bottom-3 left-3 lg:bottom-4 lg:left-4">
            <ClimatePanel
              climate={climate}
              onChange={setClimate}
              slice={climateSlice}
              disabled={!climateModel}
              forecastMinutes={forecastMinutes}
              onForecastMinutesChange={setForecastMinutes}
            />
          </div>
        </main>

        {/* Right: device controls */}
        {roomDetail?.devices?.length > 0 && (
          <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-ink-800 bg-ink-900/50 p-4 scrollbar-twin xl:block">
            <DeviceControls
              devices={roomDetail.devices}
              selectedDeviceId={selectedDeviceId}
              onSelectDevice={handleDeviceSelect}
              onStateChange={handleDeviceStateChange}
            />
          </aside>
        )}
      </div>

      {/* ── Bottom "Room intelligence" dock ── */}
      {selectedRoomId && (
  <footer
    className={`z-30 flex shrink-0 flex-col border-t border-ink-800 bg-ink-900/90 backdrop-blur-md transition-[max-height] duration-300 ease-out ${
      dockExpanded ? "max-h-[42vh]" : "max-h-[46px]"
    }`}
  >
    {/* Header row — always visible */}
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-800 px-3 py-1.5">
      <div className="flex items-center gap-1 rounded-lg border border-ink-700 bg-ink-850 p-0.5">
        <button
          type="button"
          onClick={() => {
            if (dockView === "intelligence" && dockExpanded) {
              setDockExpanded(false);
              setDockView(null);
            } else {
              setDockView("intelligence");
              setDockExpanded(true);
            }
          }}
          aria-pressed={dockView === "intelligence" && dockExpanded}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            dockView === "intelligence" && dockExpanded
              ? "bg-signal-500/15 text-signal-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          Room intelligence
          {/* Status dot to hint there's content */}
          {insights?.length > 0 && (
            <span className="ml-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            if (dockView === "history" && dockExpanded) {
              setDockExpanded(false);
              setDockView(null);
            } else {
              setDockView("history");
              setDockExpanded(true);
            }
          }}
          aria-pressed={dockView === "history" && dockExpanded}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            dockView === "history" && dockExpanded
              ? "bg-signal-500/15 text-signal-300"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Room history
          {historyByMetric[chartMetric]?.length > 0 && (
            <span className="ml-1 h-1.5 w-1.5 rounded-full bg-sky-400" />
          )}
        </button>
      </div>

      {/* Hint + expand/collapse chevron */}
      <div className="flex items-center gap-2">
        {!dockExpanded && (
          <span className="hidden text-[10px] text-slate-500 sm:inline">
            {insights?.length > 0
              ? `${insights.length} insight${insights.length === 1 ? "" : "s"} available`
              : "Click a tab to expand"}
          </span>
        )}
        <button
          type="button"
          onClick={() => setDockExpanded((v) => !v)}
          aria-label={dockExpanded ? "Collapse panel" : "Expand panel"}
          className="flex h-6 w-6 items-center justify-center rounded-md border border-ink-700 bg-ink-850 text-slate-400 transition-colors hover:text-slate-200"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className={`h-3.5 w-3.5 transition-transform duration-300 ${
              dockExpanded ? "rotate-180" : ""
            }`}
          >
            <path d="M6 15l6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>

    {/* Collapsible content */}
    <div
      className={`min-h-0 flex-1 overflow-hidden transition-opacity duration-200 ${
        dockExpanded ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <div className="h-full overflow-y-auto p-3 scrollbar-twin">
        {dockView === "intelligence" && (
          <div className="grid gap-3 lg:grid-cols-3">
            {INTELLIGENCE_TABS.map((tab) => {
              const TabIcon = tab.icon;
              return (
                <div
                  key={tab.key}
                  className="rounded-2xl border border-ink-700 bg-ink-900/85 p-4 shadow-xl backdrop-blur-md"
                >
                  <div className="mb-3 flex items-center gap-2">
                    <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tab.tint}`}>
                      <TabIcon className="h-4 w-4" />
                    </span>
                    <div className="text-left">
                      <h3 className="text-sm font-semibold text-slate-100">{tab.label}</h3>
                      <p className="text-[11px] text-slate-500">{tab.subtitle}</p>
                    </div>
                  </div>

                  {tab.key === "suggestions" && (
                    <InsightsPanel
                      insights={insights}
                      loading={insightsLoading}
                      error={insightsError}
                      onApply={handleRecommendationAction}
                      onUndo={(deviceId, previousSettings) =>
                        handleRecommendationAction(deviceId, previousSettings)
                      }
                    />
                  )}
                  {tab.key === "recommendations" && (
                    <RecommendationsPanel
                      recommendations={recommendations}
                      loading={recommendationsLoading}
                      error={recommendationsError}
                      onApply={handleApplyRecommendation}
                    />
                  )}
                  {tab.key === "predictions" && (
                    <PredictionsPanel
                      prediction={prediction}
                      loading={predictionsLoading}
                      error={predictionsError}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {dockView === "history" && (
          <div className="rounded-2xl border border-ink-700 bg-ink-900/80 p-4 shadow-xl">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {CHART_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setChartMetric(option.key)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                      chartMetric === option.key
                        ? "border-signal-500/40 bg-signal-500/10 text-signal-300"
                        : "border-ink-700 bg-ink-850 text-slate-300 hover:border-ink-500"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 xl:grid-cols-[1.5fr_0.9fr]">
              <div className="rounded-2xl border border-ink-700 bg-ink-850/80 p-3">
                {(chartMetric === "temperature" ? tempReadings : visibleHistory).length > 0 ? (
                  <TemperatureChart
                    readings={chartMetric === "temperature" ? tempReadings : visibleHistory}
                    forecast={chartMetric === "temperature" ? forecastCurve : []}
                    metricKey={chartMetric}
                  />
                ) : (
                  <div className="flex h-64 items-center justify-center text-sm text-slate-500">
                    No historical data available.
                  </div>
                )}
              </div>
              <MetricChartPanel
                metricKey={chartMetric}
                data={visibleHistory.length ? visibleHistory : historyByMetric[chartMetric] ?? []}
                loading={historyLoading}
                error={historyError || ""}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  </footer>
)}
    </div>
  );
}

export default App;