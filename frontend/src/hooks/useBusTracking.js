import { useState, useEffect, useCallback, useRef } from 'react';
import { useSocket } from '../context/SocketContext';
import { locationAPI } from '../services/api';

/**
 * Hook for tracking a specific bus in real-time via Socket.IO.
 * Falls back to polling if socket is unavailable.
 */
export const useBusTracking = (busId) => {
  const { subscribeToBus, unsubscribeFromBus, socket, connected } = useSocket();
  const [location, setLocation] = useState(null);
  const [eta, setEta] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const pollingRef = useRef(null);

  // Fetch initial location
  const fetchInitialLocation = useCallback(async () => {
    if (!busId) return;
    try {
      const { data } = await locationAPI.getLiveBusLocation(busId);
      if (data.data.lastLocation) {
        setLocation(data.data.lastLocation);
      }
    } catch (err) {
      console.error('Failed to fetch bus location:', err);
    } finally {
      setIsLoading(false);
    }
  }, [busId]);

  useEffect(() => {
    if (!busId) return;

    fetchInitialLocation();

    if (connected && socket) {
      // Real-time via Socket.IO
      subscribeToBus(busId);
      const handleUpdate = (data) => {
        setLocation({ lat: data.lat, lng: data.lng, speed: data.speed, heading: data.heading, timestamp: data.timestamp });
        if (data.eta) setEta(data.eta);
      };
      socket.on('location_update', handleUpdate);
      return () => {
        socket.off('location_update', handleUpdate);
        unsubscribeFromBus(busId);
      };
    } else {
      // Polling fallback every 10 seconds
      pollingRef.current = setInterval(fetchInitialLocation, 10000);
      return () => clearInterval(pollingRef.current);
    }
  }, [busId, connected]);

  return { location, eta, isLoading };
};

/**
 * Hook for getting the driver's current GPS position continuously.
 */
export const useGeolocation = (options = {}) => {
  const [position, setPosition] = useState(null);
  const [error, setError] = useState(null);
  const watchIdRef = useRef(null);

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      return;
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speed: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0, // m/s → km/h
          heading: pos.coords.heading || 0,
          timestamp: new Date().toISOString(),
        });
        setError(null);
      },
      (err) => setError(err.message),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000, ...options }
    );

    return () => {
      if (watchIdRef.current) navigator.geolocation.clearWatch(watchIdRef.current);
    };
  }, []);

  return { position, error };
};

/**
 * Hook for admin dashboard stats with auto-refresh.
 */
export const useAdminStats = (refreshInterval = 30000) => {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchStats = useCallback(async () => {
    try {
      const { adminAPI } = await import('../services/api');
      const { data } = await adminAPI.getStats();
      setStats(data.data);
    } catch (err) {
      console.error('Failed to fetch admin stats:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, refreshInterval);
    return () => clearInterval(interval);
  }, [fetchStats, refreshInterval]);

  return { stats, loading, refetch: fetchStats };
};
