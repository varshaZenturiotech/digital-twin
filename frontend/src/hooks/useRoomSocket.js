import { useEffect, useRef, useState } from "react";
import socket from "../services/socket";
import { applySensorValuesToSettings } from "../utils/appliances";

/**
 * Centralises every Socket.IO listener the dashboard needs and exposes the
 * connection state + a "last updated" timestamp for the LIVE pill.
 *
 * Callers pass stable callbacks (useCallback) so listeners are not re-bound
 * on every render.
 */
export default function useRoomSocket({
  selectedRoomId,
  onRoomStateUpdated,
  onReadingAdded,
  onDeviceSettingsUpdated,
}) {
  const [socketConnected, setSocketConnected] = useState(() => socket.connected);
  const [lastUpdated, setLastUpdated] = useState(null);

  const cbRef = useRef({});
  const roomRef = useRef(selectedRoomId);

  useEffect(() => {
    cbRef.current = { onRoomStateUpdated, onReadingAdded, onDeviceSettingsUpdated };
    roomRef.current = selectedRoomId;
  }, [selectedRoomId, onRoomStateUpdated, onReadingAdded, onDeviceSettingsUpdated]);

  useEffect(() => {
    const stamp = () => setLastUpdated(Date.now());

    const handleRoomStateUpdated = (data) => {
      cbRef.current.onRoomStateUpdated?.(data);
      stamp();
    };

    const handleReadingAdded = (data) => {
      cbRef.current.onReadingAdded?.(data, roomRef.current);
      stamp();
    };

    const handleDeviceSettingsUpdated = (data) => {
      cbRef.current.onDeviceSettingsUpdated?.(data);
      stamp();
    };

    const handleConnect = () => setSocketConnected(true);
    const handleDisconnect = () => setSocketConnected(false);

    socket.on("roomStateUpdated", handleRoomStateUpdated);
    socket.on("sensorReadingAdded", handleReadingAdded);
    socket.on("deviceSettingsUpdated", handleDeviceSettingsUpdated);
    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);

    return () => {
      socket.off("roomStateUpdated", handleRoomStateUpdated);
      socket.off("sensorReadingAdded", handleReadingAdded);
      socket.off("deviceSettingsUpdated", handleDeviceSettingsUpdated);
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
    };
  }, []);

  return {
    socketConnected,
    lastUpdated,
    stampLastUpdated: () => setLastUpdated(Date.now()),
    applySensorValuesToSettings, // convenience for callers
  };
}