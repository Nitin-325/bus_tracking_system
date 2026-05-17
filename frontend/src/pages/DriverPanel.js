import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import Sidebar from '../components/common/Sidebar';
import LiveMap from '../components/map/LiveMap';
import DriverCommunications from '../components/common/DriverCommunications';
import { driverAPI, locationAPI, notificationAPI } from '../services/api';
import toast from 'react-hot-toast';
import { useSocket } from '../context/SocketContext';

// ── Constants ─────────────────────────────────────────────────────────────────
const GPS_INTERVAL_MS      = 4000;   // send location every 4 s
const STOP_RADIUS_M        = 80;     // metres to auto-detect stop arrival
const DEVIATION_RADIUS_M   = 300;    // metres off-route before alert
const SPEED_SAMPLE_COUNT   = 5;      // rolling-average speed samples

// ── Haversine distance (metres) ───────────────────────────────────────────────
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const φ1 = (lat1 * Math.PI) / 180, φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;
  const a  = Math.sin(Δφ/2)**2 + Math.cos(φ1)*Math.cos(φ2)*Math.sin(Δλ/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Time formatter ─────────────────────────────────────────────────────────────
const fmt = s => [
  Math.floor(s / 3600),
  Math.floor((s % 3600) / 60),
  s % 60
].map(n => String(n).padStart(2, '0')).join(':');

// ── Distance formatter ────────────────────────────────────────────────────────
const fmtDist = m => m >= 1000 ? `${(m/1000).toFixed(1)} km` : `${Math.round(m)} m`;

// ── Parse stops JSON ─────────────────────────────────────────────────────────
function parseStops(stops) {
  if (!stops) return [];
  if (Array.isArray(stops)) return stops;
  try { return JSON.parse(stops); } catch { return []; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

const GPSBadge = ({ position, gpsError }) => {
  if (gpsError) return (
    <span style={{ background:'#7f1d1d', color:'#fca5a5', borderRadius:20, padding:'3px 10px', fontSize:11, fontWeight:600 }}>
      ⚠ GPS ERROR
    </span>
  );
  if (!position) return (
    <span style={{ background:'rgba(245,158,11,0.15)', color:'#f59e0b', borderRadius:20, padding:'3px 10px', fontSize:11, fontWeight:600 }}>
      ⏳ ACQUIRING GPS…
    </span>
  );
  return (
    <span style={{ background:'rgba(34,197,94,0.15)', color:'#22c55e', borderRadius:20, padding:'3px 10px', fontSize:11, fontWeight:600, display:'inline-flex', alignItems:'center', gap:5 }}>
      <span style={{ width:7, height:7, borderRadius:'50%', background:'#22c55e', display:'inline-block', animation:'pulse 1.5s infinite' }}/>
      GPS LIVE
    </span>
  );
};

const StatBox = ({ label, value, unit, icon, color = '#60a5fa' }) => (
  <div style={{
    background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.07)',
    borderRadius:12, padding:'14px 16px', display:'flex', flexDirection:'column', gap:4,
  }}>
    <div style={{ fontSize:11, color:'rgba(255,255,255,0.4)', textTransform:'uppercase', letterSpacing:1 }}>{icon} {label}</div>
    <div style={{ fontSize:24, fontWeight:800, fontFamily:'JetBrains Mono,monospace', color }}>
      {value}<span style={{ fontSize:12, fontWeight:400, marginLeft:4, color:'rgba(255,255,255,0.4)' }}>{unit}</span>
    </div>
  </div>
);

const TripBtn = ({ label, icon, color, onClick, disabled, large }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    style={{
      background: disabled ? 'rgba(255,255,255,0.05)' : color,
      border: 'none', borderRadius: large ? 14 : 10,
      color: disabled ? 'rgba(255,255,255,0.3)' : '#fff',
      fontWeight: 700, fontSize: large ? 16 : 14,
      padding: large ? '16px 28px' : '12px 20px',
      cursor: disabled ? 'not-allowed' : 'pointer',
      display: 'inline-flex', alignItems: 'center', gap: 8,
      transition: 'all 0.2s', boxShadow: disabled ? 'none' : `0 4px 20px ${color}55`,
      letterSpacing: 0.5,
    }}
  >
    {icon} {label}
  </button>
);

const StopBadge = ({ stop, idx, status, onOverride }) => {
  const colors = { completed: '#22c55e', reached: '#f59e0b', pending: 'rgba(255,255,255,0.25)' };
  const icons  = { completed: '✅', reached: '📍', pending: '⏳' };
  return (
    <div style={{
      display:'flex', alignItems:'center', gap:10,
      background: status === 'reached' ? 'rgba(245,158,11,0.12)' : 'rgba(255,255,255,0.03)',
      border: `1px solid ${status === 'reached' ? 'rgba(245,158,11,0.35)' : 'rgba(255,255,255,0.07)'}`,
      borderRadius:10, padding:'10px 14px', marginBottom:6, transition:'all 0.3s',
    }}>
      <div style={{ width:26, height:26, borderRadius:'50%', background:colors[status], display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, flexShrink:0, fontWeight:700, color:'#000' }}>
        {status === 'pending' ? idx + 1 : icons[status]}
      </div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontWeight:600, fontSize:13, color:status === 'completed' ? 'rgba(255,255,255,0.4)' : '#fff', textDecoration: status === 'completed' ? 'line-through' : 'none' }}>
          {stop.name}
        </div>
        {stop.scheduledArrival && (
          <div style={{ fontSize:11, color:'rgba(255,255,255,0.35)', marginTop:1 }}>ETA: {stop.scheduledArrival}</div>
        )}
      </div>
      {status === 'pending' && (
        <button onClick={() => onOverride(idx)} style={{ background:'rgba(255,255,255,0.07)', border:'none', borderRadius:6, color:'rgba(255,255,255,0.5)', padding:'4px 8px', fontSize:11, cursor:'pointer' }}>
          Mark ✓
        </button>
      )}
      {status === 'reached' && (
        <button onClick={() => onOverride(idx)} style={{ background:'rgba(34,197,94,0.2)', border:'none', borderRadius:6, color:'#22c55e', padding:'4px 8px', fontSize:11, cursor:'pointer' }}>
          Complete
        </button>
      )}
    </div>
  );
};

const AlertBanner = ({ alerts, onDismiss }) => {
  if (!alerts.length) return null;
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:8, marginBottom:16 }}>
      {alerts.map((a, i) => (
        <div key={i} style={{
          background:`${a.color}18`, border:`1px solid ${a.color}55`,
          borderRadius:10, padding:'10px 16px', display:'flex', alignItems:'center', gap:10, fontSize:13,
        }}>
          <span style={{ fontSize:18 }}>{a.icon}</span>
          <span style={{ flex:1, color:'rgba(255,255,255,0.85)' }}>{a.text}</span>
          <button onClick={() => onDismiss(i)} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.35)', cursor:'pointer', fontSize:16 }}>✕</button>
        </div>
      ))}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Main DriverPanel
// ─────────────────────────────────────────────────────────────────────────────
const DriverPanel = () => {
  // ── Server state ─────────────────────────────────────────────────────────
  const [bus,     setBus]     = useState(null);
  const [loading, setLoading] = useState(true);

  // ── GPS / trip state ──────────────────────────────────────────────────────
  const [position,     setPosition]     = useState(null);
  const [gpsError,     setGpsError]     = useState(null);
  const [tripActive,   setTripActive]   = useState(false);
  const [tripPaused,   setTripPaused]   = useState(false);
  const [tripDuration, setTripDuration] = useState(0);
  const [distanceCov,  setDistanceCov]  = useState(0);   // metres
  const [updatesCount, setUpdatesCount] = useState(0);
  const [lastSent,     setLastSent]     = useState(null);
  const [speedSamples, setSpeedSamples] = useState([]);
  const [avgSpeed,     setAvgSpeed]     = useState(0);

  // ── Stop state ────────────────────────────────────────────────────────────
  const [stopStatuses, setStopStatuses] = useState([]);  // 'pending'|'reached'|'completed'
  const [nextStopIdx,  setNextStopIdx]  = useState(0);

  // ── Alerts ────────────────────────────────────────────────────────────────
  const [alerts, setAlerts] = useState([]);

  // ── Emergency modal ───────────────────────────────────────────────────────
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emergencyMsg,  setEmergencyMsg]  = useState('');
  const [sendingEmerg,  setSendingEmerg]  = useState(false);

  // ── Refs (mutable, no re-render) ──────────────────────────────────────────
  const posRef          = useRef(null);
  const prevPosRef      = useRef(null);
  const watchRef        = useRef(null);
  const gpsIntervalRef  = useRef(null);
  const durationRef     = useRef(null);
  const tripStartRef    = useRef(null);
  const pausedElapsed   = useRef(0);
  const deviationAlertedRef = useRef(false);
  const missedStopAlert = useRef({});

  const { socket } = useSocket();

  // ── Parse stops once ─────────────────────────────────────────────────────
  const busStops = useMemo(() => {
    const raw = parseStops(bus?.assignedRoute?.stops);
    return [...raw].sort((a, b) => (a.order || 0) - (b.order || 0));
  }, [bus?.assignedRoute?.stops]);

  // ── Init stop statuses when stops change ──────────────────────────────────
  useEffect(() => {
    if (busStops.length > 0) {
      setStopStatuses(busStops.map(() => 'pending'));
      setNextStopIdx(0);
    }
  }, [busStops.length]);

  // ── Load bus ──────────────────────────────────────────────────────────────
  useEffect(() => {
    driverAPI.getMyBus()
      .then(({ data }) => {
        const b = data.data.bus;
        setBus(b);
        setTripActive(b.isOnTrip);
        if (b.isOnTrip) tripStartRef.current = Date.now();
      })
      .catch(err => toast.error(err.response?.data?.message || 'Failed to load bus'))
      .finally(() => setLoading(false));
  }, []);

  // ── Alert helper ──────────────────────────────────────────────────────────
  const pushAlert = useCallback((icon, text, color = '#f59e0b') => {
    setAlerts(prev => [{ icon, text, color }, ...prev.slice(0, 4)]);
  }, []);

  // ── Load incoming admin notifications from DB on mount ────────────────────
  useEffect(() => {
    notificationAPI.getUnread().then(r => {
      const data = r.data?.data?.notifications || r.data?.notifications || [];
      data.slice(0, 5).forEach(n => {
        pushAlert('📣', `${n.title}: ${n.body || n.message || ''}`, '#3b82f6');
      });
    }).catch(() => {});
  }, [pushAlert]);

  // ── Listen for incoming admin notifications via socket ────────────────────
  useEffect(() => {
    if (!socket) return;
    const onNotification = (d) => {
      if (!d) return;
      pushAlert('📣', `${d.title || 'Admin'}: ${d.body || d.message || ''}`, '#3b82f6');
      toast(`📣 ${d.title}`, { duration: 5000 });
    };
    const onEmergency = (d) => {
      pushAlert('🚨', `Emergency: ${d.message || d.body || ''}`, '#ef4444');
    };
    socket.on('notification', onNotification);
    socket.on('emergency_alert', onEmergency);
    return () => {
      socket.off('notification', onNotification);
      socket.off('emergency_alert', onEmergency);
    };
  }, [socket, pushAlert]);

  // ── GPS watch ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation not supported by this browser.');
      pushAlert('🚫', 'GPS not supported — manual mode only.', '#ef4444');
      return;
    }
    watchRef.current = navigator.geolocation.watchPosition(
      pos => {
        const p = {
          lat:      pos.coords.latitude,
          lng:      pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speed:    pos.coords.speed != null ? Math.round(pos.coords.speed * 3.6) : 0,
          heading:  pos.coords.heading ?? 0,
        };
        posRef.current = p;
        setPosition(p);
        setGpsError(null);

        // Rolling average speed
        setSpeedSamples(prev => {
          const next = [...prev.slice(-(SPEED_SAMPLE_COUNT - 1)), p.speed];
          const avg  = Math.round(next.reduce((a, b) => a + b, 0) / next.length);
          setAvgSpeed(avg);
          return next;
        });

        // Distance tracking (only during active, non-paused trip)
        if (tripActive && !tripPaused && prevPosRef.current) {
          const d = haversine(prevPosRef.current.lat, prevPosRef.current.lng, p.lat, p.lng);
          if (d < 500) setDistanceCov(prev => prev + d); // ignore GPS jumps > 500m
        }
        prevPosRef.current = p;
      },
      err => {
        const msg = err.code === 1
          ? 'GPS permission denied — please allow location access.'
          : `GPS error: ${err.message}`;
        setGpsError(msg);
        pushAlert('📡', msg, '#ef4444');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 }
    );
    return () => {
      if (watchRef.current) navigator.geolocation.clearWatch(watchRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripActive, tripPaused]);

  // ── Auto-detect stop arrival ───────────────────────────────────────────────
  useEffect(() => {
    if (!position || !tripActive || tripPaused) return;
    const idx = nextStopIdx;
    if (idx >= busStops.length) return;
    const stop = busStops[idx];
    if (!stop?.lat || !stop?.lng) return;
    const dist = haversine(position.lat, position.lng, stop.lat, stop.lng);

    if (dist <= STOP_RADIUS_M && stopStatuses[idx] === 'pending') {
      setStopStatuses(prev => prev.map((s, i) => i === idx ? 'reached' : s));
      toast.success(`📍 Arrived: ${stop.name}`, { duration: 5000 });
      pushAlert('📍', `Arrived at stop: ${stop.name}`, '#f59e0b');
    }

    // Deviation check — are we too far from the NEXT stop's direct corridor?
    if (dist > DEVIATION_RADIUS_M && !deviationAlertedRef.current) {
      deviationAlertedRef.current = true;
      pushAlert('⚠️', `Possible route deviation — ${fmtDist(dist)} from "${stop.name}"`, '#ef4444');
      setTimeout(() => { deviationAlertedRef.current = false; }, 60000);
    }
  }, [position, nextStopIdx, busStops, stopStatuses, tripActive, tripPaused, pushAlert]);

  // ── GPS send interval ─────────────────────────────────────────────────────
  const sendGPS = useCallback(async () => {
    const pos = posRef.current;
    if (!bus?.id || !pos || tripPaused) return;
    try {
      await locationAPI.updateLocation({
        busId: bus.id, lat: pos.lat, lng: pos.lng,
        speed: pos.speed, heading: pos.heading, accuracy: pos.accuracy,
      });
      setLastSent(new Date());
      setUpdatesCount(c => c + 1);
    } catch { /* network blip */ }
  }, [bus?.id, tripPaused]);

  useEffect(() => {
    clearInterval(gpsIntervalRef.current);
    if (tripActive && !tripPaused) {
      gpsIntervalRef.current = setInterval(sendGPS, GPS_INTERVAL_MS);
    }
    return () => clearInterval(gpsIntervalRef.current);
  }, [tripActive, tripPaused, sendGPS]);

  // ── Trip duration ticker ───────────────────────────────────────────────────
  useEffect(() => {
    clearInterval(durationRef.current);
    if (tripActive && !tripPaused && tripStartRef.current) {
      durationRef.current = setInterval(() => {
        setTripDuration(pausedElapsed.current + Math.floor((Date.now() - tripStartRef.current) / 1000));
      }, 1000);
    }
    return () => clearInterval(durationRef.current);
  }, [tripActive, tripPaused]);

  // ── Trip control ──────────────────────────────────────────────────────────
  const startTrip = async () => {
    if (!posRef.current) return toast.error('Waiting for GPS signal…');
    try {
      const { data } = await driverAPI.startTrip();
      setBus(data.data.bus);
      setTripActive(true);
      setTripPaused(false);
      tripStartRef.current = Date.now();
      pausedElapsed.current = 0;
      setTripDuration(0);
      setDistanceCov(0);
      setUpdatesCount(0);
      setStopStatuses(busStops.map(() => 'pending'));
      setNextStopIdx(0);
      toast.success('🟢 Trip started — GPS transmitting!');
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to start trip'); }
  };

  const pauseTrip = () => {
    setTripPaused(p => {
      const nowPaused = !p;
      if (nowPaused) {
        pausedElapsed.current += Math.floor((Date.now() - tripStartRef.current) / 1000);
        toast('⏸ Trip paused', { icon: '⏸' });
      } else {
        tripStartRef.current = Date.now();
        toast('▶ Trip resumed', { icon: '▶' });
      }
      return nowPaused;
    });
  };

  const endTrip = async () => {
    if (!window.confirm('End this trip?')) return;
    try {
      const { data } = await driverAPI.endTrip();
      setBus(data.data.bus);
      setTripActive(false);
      setTripPaused(false);
      clearInterval(gpsIntervalRef.current);
      clearInterval(durationRef.current);
      toast.success('🏁 Trip ended. Great job!');
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to end trip'); }
  };

  // ── Manual stop override ──────────────────────────────────────────────────
  const handleStopOverride = useCallback((idx) => {
    setStopStatuses(prev => {
      const next = [...prev];
      if (next[idx] === 'pending')  next[idx] = 'reached';
      else if (next[idx] === 'reached') {
        next[idx] = 'completed';
        setNextStopIdx(idx + 1);
      }
      return next;
    });
  }, []);

  // ── ETA to next stop ──────────────────────────────────────────────────────
  const etaToNext = useMemo(() => {
    if (!position || nextStopIdx >= busStops.length) return null;
    const stop = busStops[nextStopIdx];
    if (!stop?.lat || !stop?.lng) return null;
    const dist   = haversine(position.lat, position.lng, stop.lat, stop.lng);
    const speed  = avgSpeed > 2 ? avgSpeed : 25; // assume 25 km/h if standing
    const secs   = Math.round((dist / 1000) / speed * 3600);
    return { stopName: stop.name, dist, secs };
  }, [position, nextStopIdx, busStops, avgSpeed]);

  // ── Emergency ─────────────────────────────────────────────────────────────
  const sendEmergency = async () => {
    if (!emergencyMsg.trim()) return toast.error('Describe the emergency');
    setSendingEmerg(true);
    try {
      await driverAPI.emergency({
        message: emergencyMsg,
        lat: posRef.current?.lat ?? 0,
        lng: posRef.current?.lng ?? 0,
      });
      // Also emit via socket for instant delivery to admins
      socket?.emit('driver_notification', {
        type: 'breakdown',
        title: '🚨 Emergency Alert',
        body: emergencyMsg,
        busId: bus?.id,
        busNumber: bus?.busNumber,
        priority: 'critical',
      });
      toast.error('🚨 Emergency alert sent to all admins!', { duration: 8000 });
      setEmergencyOpen(false);
      setEmergencyMsg('');
    } catch {
      toast.error('Failed to send emergency');
    } finally {
      setSendingEmerg(false);
    }
  };

  // ── Map buses data ────────────────────────────────────────────────────────
  const mapBuses = useMemo(() => {
    if (!bus) return [];
    return position
      ? [{ ...bus, lastLocation: { lat: position.lat, lng: position.lng, speed: position.speed, heading: position.heading } }]
      : (bus?.lastLocation ? [bus] : []);
  }, [bus, position]);

  // ── Completed / remaining stops count ─────────────────────────────────────
  const completedCount = stopStatuses.filter(s => s === 'completed').length;
  const totalStops     = busStops.length;

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="app-layout"><Sidebar />
      <main className="main-content" style={{ display:'flex', alignItems:'center', justifyContent:'center' }}>
        <div className="spinner"/>
      </main>
    </div>
  );

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content" style={{ padding:'20px 24px' }}>

        {/* ── Header ── */}
        <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:20, flexWrap:'wrap', gap:12 }}>
          <div>
            <h1 style={{ margin:0, fontSize:24, fontWeight:800, color:'#fff', letterSpacing:-0.5 }}>
              🚌 Driver Dashboard
            </h1>
            <p style={{ margin:'4px 0 0', color:'rgba(255,255,255,0.45)', fontSize:14 }}>
              {bus ? `${bus.busNumber} · ${bus.assignedRoute?.routeName || 'No Route Assigned'}` : 'No bus assigned'}
            </p>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <GPSBadge position={position} gpsError={gpsError} />
            {tripActive && !tripPaused && (
              <span style={{ background:'rgba(34,197,94,0.15)', color:'#22c55e', borderRadius:20, padding:'3px 10px', fontSize:11, fontWeight:600 }}>
                🟢 ON TRIP
              </span>
            )}
            {tripPaused && (
              <span style={{ background:'rgba(245,158,11,0.15)', color:'#f59e0b', borderRadius:20, padding:'3px 10px', fontSize:11, fontWeight:600 }}>
                ⏸ PAUSED
              </span>
            )}
          </div>
        </div>

        {/* ── Alerts ── */}
        <AlertBanner alerts={alerts} onDismiss={i => setAlerts(prev => prev.filter((_,j) => j !== i))} />

        {!bus ? (
          /* ── No bus assigned ── */
          <div style={{ textAlign:'center', padding:'60px 20px', background:'rgba(255,255,255,0.02)', borderRadius:16, border:'1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ fontSize:56, marginBottom:16 }}>🚌</div>
            <div style={{ fontWeight:700, fontSize:20, color:'#fff', marginBottom:8 }}>No Bus Assigned</div>
            <div style={{ color:'rgba(255,255,255,0.45)', fontSize:14 }}>Contact your administrator to assign a bus to your account.</div>
          </div>
        ) : (
          <>
            {/* ── Bus Info Banner ── */}
            <div style={{
              background:'linear-gradient(135deg, rgba(59,130,246,0.15), rgba(99,102,241,0.08))',
              border:'1px solid rgba(59,130,246,0.25)', borderRadius:14,
              padding:'16px 20px', marginBottom:20,
              display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))', gap:12,
            }}>
              {[
                { label:'Bus Number',   value: bus.busNumber,                          icon:'🚌' },
                { label:'Route',        value: bus.assignedRoute?.routeName || '—',    icon:'🗺️' },
                { label:'Start Point',  value: busStops[0]?.name || '—',              icon:'🟢' },
                { label:'End Point',    value: busStops[busStops.length-1]?.name||'—', icon:'🏁' },
                { label:'Capacity',     value: `${bus.currentOccupancy||0}/${bus.capacity}`, icon:'👥' },
              ].map(({ label, value, icon }) => (
                <div key={label}>
                  <div style={{ fontSize:11, color:'rgba(255,255,255,0.4)', marginBottom:3, textTransform:'uppercase', letterSpacing:0.5 }}>{icon} {label}</div>
                  <div style={{ fontWeight:700, fontSize:14, color:'#fff' }}>{value}</div>
                </div>
              ))}
            </div>

            {/* ── Stats Grid ── */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))', gap:10, marginBottom:20 }}>
              <StatBox icon="🚀" label="Speed"        value={avgSpeed}       unit="km/h"  color="#60a5fa" />
              <StatBox icon="⏱" label="Duration"     value={fmt(tripDuration)} unit=""   color="#22c55e" />
              <StatBox icon="📏" label="Distance"     value={fmtDist(distanceCov)} unit="" color="#f59e0b" />
              <StatBox icon="📡" label="GPS Updates"  value={updatesCount}   unit="sent"  color="#a78bfa" />
              <StatBox icon="🚏" label="Stops Done"   value={`${completedCount}/${totalStops}`} unit="" color="#34d399" />
              {etaToNext && (
                <StatBox icon="⏳" label="ETA Next Stop" value={fmt(etaToNext.secs)} unit="" color="#fb923c" />
              )}
            </div>

            {/* ── Trip Controls ── */}
            <div style={{
              background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.07)',
              borderRadius:14, padding:'18px 20px', marginBottom:20,
            }}>
              <div style={{ fontWeight:700, fontSize:15, color:'#fff', marginBottom:14 }}>Trip Control</div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:10, alignItems:'center' }}>
                {!tripActive ? (
                  <TripBtn large label="Start Trip" icon="▶" color="#16a34a" onClick={startTrip} />
                ) : (
                  <>
                    <TripBtn large label={tripPaused ? "Resume Trip" : "Pause Trip"} icon={tripPaused ? "▶" : "⏸"} color="#d97706" onClick={pauseTrip} />
                    <TripBtn large label="End Trip" icon="⏹" color="#dc2626" onClick={endTrip} />
                  </>
                )}
                <TripBtn label="🚨 Emergency" icon="" color="#7f1d1d" onClick={() => setEmergencyOpen(true)} />
              </div>

              {tripActive && (
                <div style={{ marginTop:14, fontSize:12, color:'rgba(255,255,255,0.4)', display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
                  <span>
                    {tripPaused
                      ? '⏸ Paused — GPS not transmitting'
                      : `📡 Transmitting every ${GPS_INTERVAL_MS/1000}s`
                    }
                  </span>
                  {lastSent && !tripPaused && (
                    <span>Last sent: {lastSent.toLocaleTimeString()}</span>
                  )}
                  {etaToNext && (
                    <span style={{ color:'#fb923c' }}>
                      🚏 Next: <b>{etaToNext.stopName}</b> in {fmt(etaToNext.secs)} ({fmtDist(etaToNext.dist)})
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* ── Live Map ── */}
            <div style={{ borderRadius:14, overflow:'hidden', border:'1px solid rgba(255,255,255,0.08)', marginBottom:20 }}>
              <LiveMap
                buses={mapBuses}
                stops={busStops}
                trackingBusId={bus.id}
                driverLocation={position}
                height="440px"
                showUserLocation={false}
              />
            </div>

            {/* ── Stop List ── */}
            {busStops.length > 0 && (
              <div style={{
                background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.07)',
                borderRadius:14, padding:'18px 20px', marginBottom:20,
              }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
                  <div style={{ fontWeight:700, fontSize:15, color:'#fff' }}>
                    🚏 Stops — {bus.assignedRoute?.routeName}
                  </div>
                  <div style={{ fontSize:12, color:'rgba(255,255,255,0.4)' }}>
                    {completedCount}/{totalStops} completed
                  </div>
                </div>
                <div style={{ maxHeight:340, overflowY:'auto', paddingRight:4 }}>
                  {busStops.map((stop, idx) => (
                    <StopBadge
                      key={idx}
                      stop={stop}
                      idx={idx}
                      status={stopStatuses[idx] || 'pending'}
                      onOverride={handleStopOverride}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* ── GPS info box ── */}
            {position && (
              <div style={{
                background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.06)',
                borderRadius:12, padding:'12px 16px', fontSize:12, color:'rgba(255,255,255,0.4)',
                display:'flex', flexWrap:'wrap', gap:16,
              }}>
                <span>📍 Lat: <b style={{ color:'rgba(255,255,255,0.7)' }}>{position.lat.toFixed(6)}</b></span>
                <span>📍 Lng: <b style={{ color:'rgba(255,255,255,0.7)' }}>{position.lng.toFixed(6)}</b></span>
                <span>🎯 Accuracy: <b style={{ color:'rgba(255,255,255,0.7)' }}>±{Math.round(position.accuracy||0)}m</b></span>
                <span>🧭 Heading: <b style={{ color:'rgba(255,255,255,0.7)' }}>{Math.round(position.heading||0)}°</b></span>
              </div>
            )}
          </>
        )}

        {/* ── Notify Students Panel ── */}
        {bus && (
          <div style={{ marginBottom: 20 }}>
            <DriverCommunications driverBusId={bus?.id} />
          </div>
        )}

        {/* ── Emergency Modal ── */}
        {emergencyOpen && (
          <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.85)', zIndex:2000, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
            <div style={{
              background:'#1a0a0a', border:'2px solid #dc2626', borderRadius:16,
              padding:28, width:440, maxWidth:'95vw',
            }}>
              <div style={{ fontWeight:800, fontSize:20, color:'#ef4444', marginBottom:6 }}>🚨 Emergency Alert</div>
              <p style={{ fontSize:13, color:'rgba(255,255,255,0.55)', marginBottom:18 }}>
                This will immediately alert all admins with your GPS location.
              </p>
              <textarea
                rows={3}
                value={emergencyMsg}
                onChange={e => setEmergencyMsg(e.target.value)}
                placeholder="Describe the emergency (e.g. accident, breakdown, medical emergency)…"
                style={{
                  width:'100%', boxSizing:'border-box',
                  background:'rgba(255,255,255,0.05)', border:'1px solid rgba(220,38,38,0.4)',
                  borderRadius:10, color:'#fff', padding:'12px 14px', fontSize:14, resize:'vertical',
                  marginBottom:16, outline:'none',
                }}
              />
              <div style={{ display:'flex', gap:10 }}>
                <button onClick={() => { setEmergencyOpen(false); setEmergencyMsg(''); }}
                  style={{ flex:1, background:'rgba(255,255,255,0.07)', border:'none', borderRadius:10, color:'rgba(255,255,255,0.7)', padding:'12px', cursor:'pointer', fontWeight:600 }}>
                  Cancel
                </button>
                <button onClick={sendEmergency} disabled={sendingEmerg}
                  style={{ flex:1, background:'#dc2626', border:'none', borderRadius:10, color:'#fff', padding:'12px', cursor:'pointer', fontWeight:700, opacity: sendingEmerg ? 0.6 : 1 }}>
                  {sendingEmerg ? 'Sending…' : '🚨 SEND ALERT'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pulse animation */}
        <style>{`
          @keyframes pulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.5; transform: scale(1.4); }
          }
        `}</style>
      </main>
    </div>
  );
};

export default DriverPanel;
