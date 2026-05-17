import React, { useEffect, useState, useCallback } from 'react';
import Sidebar from '../components/common/Sidebar';
import LiveMap from '../components/map/LiveMap';
import ETAPanel from '../components/dashboard/ETAPanel';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { locationAPI, routeAPI } from '../services/api';
import { useBusTracking } from '../hooks/useBusTracking';
import toast from 'react-hot-toast';

const MAX_ALERTS = 5;

// ── Trip Status Banner ────────────────────────────────────────────────────────
const TripStatusBanner = ({ bus }) => {
  if (!bus) return null;
  if (bus.isOnTrip) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.35)',
        borderRadius: 10, padding: '10px 16px', marginBottom: 16, fontSize: 14,
      }}>
        <span style={{ fontSize: 18 }}>🟢</span>
        <div>
          <span style={{ fontWeight: 700, color: 'var(--success)' }}>Bus {bus.busNumber} is On Trip</span>
          <span style={{ color: 'var(--text-secondary)', marginLeft: 12, fontSize: 13 }}>
            Speed: {bus.lastLocation?.speed ?? 0} km/h
            {bus.lastLocation?.timestamp && ` · Last update: ${new Date(bus.lastLocation.timestamp).toLocaleTimeString()}`}
          </span>
        </div>
      </div>
    );
  }
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10,
      background: 'rgba(100,116,139,0.1)', border: '1px solid rgba(100,116,139,0.2)',
      borderRadius: 10, padding: '10px 16px', marginBottom: 16, fontSize: 14,
    }}>
      <span style={{ fontSize: 18 }}>⚪</span>
      <span style={{ color: 'var(--text-secondary)' }}>Bus <b style={{ color: 'var(--text-primary)' }}>{bus.busNumber}</b> is currently idle / not on trip</span>
    </div>
  );
};

const StudentDashboard = () => {
  const { user } = useAuth();
  const { socket, connected } = useSocket();

  const [route,          setRoute]          = useState(null);
  const [buses,          setBuses]          = useState([]);
  const [selectedBusId,  setSelectedBusId]  = useState(null);
  const [loading,        setLoading]        = useState(true);
  const [alerts,         setAlerts]         = useState([]);

  const { eta } = useBusTracking(selectedBusId);

  const addAlert = useCallback((type, msg) => {
    setAlerts((prev) => [{ id: Date.now(), type, msg, time: new Date() }, ...prev.slice(0, MAX_ALERTS - 1)]);
  }, []);

  // Load enrolled route + live buses
  useEffect(() => {
    if (!user?.enrolledRouteId && !user?.enrolledRoute) { setLoading(false); return; }
    const routeId = user.enrolledRouteId ?? user.enrolledRoute?._id ?? user.enrolledRoute;

    Promise.all([routeAPI.getOne(routeId), locationAPI.getAllBusesOnRoute(routeId)])
      .then(([routeRes, busesRes]) => {
        setRoute(routeRes.data.data.route);
        const fetchedBuses = busesRes.data.data.buses;
        setBuses(fetchedBuses);
        if (fetchedBuses.length > 0) setSelectedBusId(fetchedBuses[0].id);
      })
      .catch(() => toast.error('Failed to load route info'))
      .finally(() => setLoading(false));
  }, [user?.enrolledRouteId, user?.enrolledRoute]);

  // Live location updates from socket
  useEffect(() => {
    if (!socket || !selectedBusId) return;
    const handler = (data) => {
      if (String(data.busId) !== String(selectedBusId)) return;
      setBuses((prev) =>
        prev.map((b) =>
          String(b.id) === String(selectedBusId)
            ? { ...b, lastLocation: { lat: data.lat, lng: data.lng, speed: data.speed, heading: data.heading, timestamp: data.timestamp } }
            : b
        )
      );
    };
    socket.on('location_update', handler);
    return () => socket.off('location_update', handler);
  }, [socket, selectedBusId]);

  // Trip event alerts
  useEffect(() => {
    if (!socket) return;
    const onTripStarted = (data) => {
      // Reflect on-trip status in bus list
      setBuses(prev => prev.map(b => String(b.id) === String(data.busId) ? { ...b, isOnTrip: true } : b));
      const msg = `Bus ${data.busNumber} has started its trip!`;
      toast.success(msg, { icon: '🚌' });
      addAlert('success', msg);
    };
    const onTripEnded = (data) => {
      setBuses(prev => prev.map(b => String(b.id) === String(data.busId) ? { ...b, isOnTrip: false } : b));
      const msg = `Bus ${data.busNumber} trip has ended.`;
      toast(msg, { icon: '🏁' });
      addAlert('info', msg);
    };
    const onEmergency = (data) => {
      const msg = `🚨 EMERGENCY on bus ${data.busNumber}`;
      toast.error(msg, { duration: 10_000 });
      addAlert('danger', msg);
    };
    socket.on('trip_started', onTripStarted);
    socket.on('trip_ended', onTripEnded);
    socket.on('emergency_alert', onEmergency);
    return () => {
      socket.off('trip_started', onTripStarted);
      socket.off('trip_ended', onTripEnded);
      socket.off('emergency_alert', onEmergency);
    };
  }, [socket, addAlert]);

  const selectedBus = buses.find((b) => String(b.id) === String(selectedBusId));
  const enrolledRouteId = user?.enrolledRouteId ?? user?.enrolledRoute;

  // Parse stops safely
  const routeStops = route?.stops
    ? (Array.isArray(route.stops) ? route.stops : (() => { try { return JSON.parse(route.stops); } catch { return []; } })())
    : [];

  if (loading) return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="spinner" />
      </main>
    </div>
  );

  if (!enrolledRouteId) return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: 400, padding: 40 }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🚌</div>
          <div style={{ fontWeight: 700, fontSize: 20, marginBottom: 8 }}>No Route Enrolled</div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
            You haven't been enrolled to any bus route yet. Please contact your admin.
          </div>
        </div>
      </main>
    </div>
  );

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 className="page-title">Live Bus Tracking</h1>
            <p className="page-subtitle">
              {route ? `Route: ${route.routeName} (${route.routeNumber})` : 'Loading route...'}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span className={`status-dot ${connected ? 'online' : 'offline'}`} />
            <span style={{ color: 'var(--text-secondary)' }}>{connected ? 'Real-time' : 'Offline'}</span>
          </div>
        </div>

        {/* ── FIX: On Trip status banner ── */}
        <TripStatusBanner bus={selectedBus} />

        {/* ── FIX: Route Info card ── */}
        {route && (
          <div className="card card-sm" style={{ marginBottom: 16, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Route</div>
              <div style={{ fontWeight: 700 }}>{route.routeName}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Number</div>
              <div style={{ fontFamily: 'monospace' }}>{route.routeNumber}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Timing</div>
              <div>{route.startTime} – {route.endTime}</div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Stops</div>
              <div>{routeStops.length} stops</div>
            </div>
            {route.totalDistance && (
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Distance</div>
                <div>{route.totalDistance} km</div>
              </div>
            )}
            {/* ── FIX: student's stop highlighted in route info ── */}
            {user.busStop && (
              <div style={{ marginLeft: 'auto' }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>Your Stop</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block' }} />
                  <span style={{ fontWeight: 600, color: 'var(--accent)' }}>{user.busStop}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Alert strip */}
        {alerts.length > 0 && (
          <div style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {alerts.map((alert) => (
              <div
                key={alert.id}
                style={{
                  background: alert.type === 'danger' ? 'rgba(239,68,68,0.1)' : alert.type === 'success' ? 'rgba(34,197,94,0.1)' : 'rgba(59,130,246,0.08)',
                  border: `1px solid ${alert.type === 'danger' ? 'rgba(239,68,68,0.3)' : alert.type === 'success' ? 'rgba(34,197,94,0.3)' : 'rgba(59,130,246,0.2)'}`,
                  borderRadius: 8, padding: '10px 14px', fontSize: 13,
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                }}
              >
                <span>{alert.msg}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{alert.time.toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        )}

        {/* Bus selector (only shown when multiple buses on route) */}
        {buses.length > 1 && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
            {buses.map((bus) => (
              <button
                key={bus.id}
                className={`btn btn-sm ${String(selectedBusId) === String(bus.id) ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setSelectedBusId(bus.id)}
              >
                🚌 {bus.busNumber}
                <span className={`badge ${bus.isOnTrip ? 'badge-success' : 'badge-default'}`} style={{ marginLeft: 4 }}>
                  {bus.isOnTrip ? '🟢 On Trip' : 'Idle'}
                </span>
              </button>
            ))}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 20, alignItems: 'start' }}>
          <div>
            <LiveMap buses={buses} stops={routeStops} trackingBusId={selectedBusId} height="520px" />
          </div>

          <ETAPanel eta={eta} busNumber={selectedBus?.busNumber} isOnTrip={selectedBus?.isOnTrip} />
        </div>

        {/* ── FIX: Route stops table with proper student stop highlight ── */}
        {routeStops.length > 0 && (
          <div className="card" style={{ marginTop: 20 }}>
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>Route Stops — {route.routeName}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16 }}>
              {route.startTime} → {route.endTime} &nbsp;·&nbsp; {routeStops.length} stops
              {user.busStop && <> &nbsp;·&nbsp; <span style={{ color: 'var(--accent)' }}>📍 Your stop: <b>{user.busStop}</b></span></>}
            </div>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr><th>#</th><th>Stop Name</th><th>Scheduled Time</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {[...routeStops].sort((a, b) => (a.order || 0) - (b.order || 0)).map((stop, i) => {
                    const isYours = stop.name === user.busStop;
                    const isNear  = stop.name === user.nearStop;
                    return (
                      <tr
                        key={i}
                        style={{
                          background: isYours ? 'rgba(59,130,246,0.1)' : isNear ? 'rgba(234,179,8,0.07)' : undefined,
                          fontWeight: isYours ? 600 : undefined,
                        }}
                      >
                        <td style={{ color: 'var(--text-muted)' }}>{stop.order}</td>
                        <td>
                          {stop.name}
                          {isYours && <span className="badge badge-info" style={{ marginLeft: 8 }}>📍 Your Stop</span>}
                          {isNear  && <span className="badge badge-warning" style={{ marginLeft: 8 }}>🏠 Near Home</span>}
                        </td>
                        <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13 }}>{stop.scheduledArrival || '—'}</td>
                        <td>
                          {isYours
                            ? <span className="badge badge-info">Boarding</span>
                            : <span className="badge badge-default">Stop</span>
                          }
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default StudentDashboard;
