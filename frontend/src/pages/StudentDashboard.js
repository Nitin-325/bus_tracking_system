import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Sidebar from '../components/common/Sidebar';
import LiveMap from '../components/map/LiveMap';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { locationAPI, routeAPI, busAPI, attendanceAPI, notificationAPI } from '../services/api';
import toast from 'react-hot-toast';

const MAX_ALERTS = 5;

function parseStops(stops) {
  if (!stops) return [];
  if (Array.isArray(stops)) return stops;
  try { return JSON.parse(stops); } catch { return []; }
}

// ── Haversine distance in km ──────────────────────────────────────────────────
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Find the student's home stop on the route ─────────────────────────────────
// Strategy:
//   1. Exact name match against user.busStop  (e.g. "Mehrun" === "Mehrun")
//   2. Case-insensitive exact match
//   3. Coordinate proximity using stored homeLocationLat/Lng
//   4. Fallback: first mid-route stop
// We never do partial / substring matching — that causes "Nearest to: X" confusion.
function findNearestStop(stops, busStopName, homeCoords) {
  if (!stops?.length) return null;

  const sorted = [...stops].sort((a, b) => (a.order || 0) - (b.order || 0));

  // 1. Exact match (case-sensitive)
  if (busStopName) {
    const exact = sorted.find(s => s.name === busStopName);
    if (exact) return exact;

    // 2. Case-insensitive exact match
    const needle = busStopName.toLowerCase().trim();
    const iexact = sorted.find(s => s.name?.toLowerCase().trim() === needle);
    if (iexact) return iexact;
  }

  // 3. Coordinate proximity (uses homeLocationLat/Lng stored at registration)
  if (homeCoords?.lat && homeCoords?.lng) {
    let best = null, bestD = Infinity;
    for (const s of sorted) {
      const lat = parseFloat(s.lat ?? s.latitude);
      const lng = parseFloat(s.lng ?? s.longitude);
      if (isNaN(lat) || isNaN(lng)) continue;
      const d = haversineKm(homeCoords.lat, homeCoords.lng, lat, lng);
      if (d < bestD) { bestD = d; best = s; }
    }
    if (best) return best;
  }

  // 4. Fallback: first mid-route stop
  const mid = sorted.filter((_, i) => i > 0 && i < sorted.length - 1);
  return mid[0] || sorted[0];
}




// ── Compute ETA from bus position to all route stops ─────────────────────────
function computeETA(busLoc, stops) {
  if (!busLoc?.lat || !stops?.length) return null;
  const sorted = [...stops].sort((a, b) => (a.order || 0) - (b.order || 0));
  const speed = Math.max(busLoc.speed || 20, 5); // km/h, min 5

  const allStops = sorted.map(stop => {
    const sLat = parseFloat(stop.lat ?? stop.latitude);
    const sLng = parseFloat(stop.lng ?? stop.longitude);
    if (isNaN(sLat) || isNaN(sLng)) return null;
    const distKm = haversineKm(busLoc.lat, busLoc.lng, sLat, sLng);
    const etaMin = Math.round((distKm / speed) * 60);
    const etaTime = new Date(Date.now() + etaMin * 60 * 1000);
    return {
      stopName: stop.name,
      distanceKm: distKm.toFixed(2),
      etaMinutes: etaMin,
      etaTime: etaTime.toISOString(),
      order: stop.order || 0,
    };
  }).filter(Boolean);

  // Find the "next" stop: closest stop that the bus hasn't passed yet
  // (i.e., min distance that is >= 0.05 km ahead)
  const ahead = allStops.filter(s => parseFloat(s.distanceKm) > 0.05);
  const nextStop = ahead.length > 0
    ? ahead.reduce((a, b) => parseFloat(a.distanceKm) < parseFloat(b.distanceKm) ? a : b)
    : allStops[0];

  return {
    nextStop,
    allStops,
    calculatedAt: new Date().toISOString(),
  };
}

// ── Home Stop Card ────────────────────────────────────────────────────────────
// Shows the exact stop the student chose at registration (user.busStop).
// routeStops is the full sorted stop list so we can show the mini route context.
const HomeStopCard = ({ stop, busStop, routeStops, route }) => {
  // The canonical display name is always the registered busStop name
  const displayName = busStop || stop?.name || 'Not assigned';
  const hasMatch    = !!stop;   // did we find this stop inside the enrolled route?

  // Build a short "SSBT Bambhori → GH Raisoni Institute" style route label
  const sorted = routeStops ? [...routeStops].sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
  const routeLabel = sorted.length >= 2
    ? `${sorted[0].name} → ${sorted[sorted.length - 1].name}`
    : route?.routeName || null;

  // Find the adjacent stops (prev / next) relative to the matched stop
  const stopIdx   = hasMatch ? sorted.findIndex(s => s.name === stop.name) : -1;
  const prevStop  = stopIdx > 0 ? sorted[stopIdx - 1] : null;
  const nextStop  = stopIdx >= 0 && stopIdx < sorted.length - 1 ? sorted[stopIdx + 1] : null;

  return (
    <div style={{
      background: 'linear-gradient(135deg, rgba(59,130,246,0.15), rgba(139,92,246,0.1))',
      border: '1px solid rgba(59,130,246,0.25)',
      borderRadius: 14, padding: '16px 20px', marginBottom: 16,
    }}>
      {/* Top row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 12,
          background: 'rgba(59,130,246,0.2)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 22, flexShrink: 0,
        }}>📍</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>
            Your Home Stop / Pickup Point
          </div>
          {/* Exact stop name from registration — always shown */}
          <div style={{ fontWeight: 700, fontSize: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {displayName}
          </div>
          {/* Route context line */}
          {routeLabel && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 4 }}>
              <span>🚌</span>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{routeLabel}</span>
            </div>
          )}
          {hasMatch && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              Stop #{stop.order} on route
              {stop.scheduledArrival ? ' · ' + stop.scheduledArrival : ''}
            </div>
          )}
        </div>
        {hasMatch
          ? <span className="badge badge-info" style={{ flexShrink: 0 }}>📍 Your Stop</span>
          : busStop
            ? <span className="badge badge-warning" style={{ flexShrink: 0 }}>⚠ Unmatched</span>
            : null
        }
      </div>

      {/* Mini route strip — prev → YOUR STOP → next */}
      {hasMatch && (prevStop || nextStop) && (
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 0, overflowX: 'auto' }}>
          {/* Prev stop */}
          {prevStop && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--border)', border: '2px solid var(--text-muted)', flexShrink: 0 }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{prevStop.name}</span>
              <div style={{ width: 28, height: 2, background: 'rgba(59,130,246,0.3)', flexShrink: 0 }} />
            </div>
          )}
          {/* YOUR stop (highlighted) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <div style={{ width: 14, height: 14, borderRadius: '50%', background: 'var(--accent)', border: '3px solid var(--accent)', boxShadow: '0 0 0 3px rgba(59,130,246,0.25)', flexShrink: 0 }} />
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)', whiteSpace: 'nowrap' }}>{stop.name}</span>
          </div>
          {/* Next stop */}
          {nextStop && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <div style={{ width: 28, height: 2, background: 'rgba(59,130,246,0.3)', flexShrink: 0 }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{nextStop.name}</span>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--border)', border: '2px solid var(--text-muted)', flexShrink: 0 }} />
            </div>
          )}
        </div>
      )}

      {/* Not found on route — show registered name with warning */}
      {!hasMatch && busStop && (
        <div style={{ marginTop: 10, fontSize: 12, color: 'var(--warning)', background: 'rgba(245,158,11,0.08)', borderRadius: 8, padding: '8px 12px' }}>
          ⚠ "{busStop}" was not found on your enrolled route. Contact admin to verify your stop assignment.
        </div>
      )}
    </div>
  );
};

// ── Bus Info Card ─────────────────────────────────────────────────────────────
const BusInfoCard = ({ bus, route, homeStop }) => {
  if (!bus) return null;
  const loc = bus.lastLocation;
  return (
    <div style={{ background: 'var(--card)', borderRadius: 14, border: '1px solid var(--border)', padding: '16px 20px', marginBottom: 16 }}>
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span>🚌</span> Your Assigned Bus
        {bus.isOnTrip && (
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#22c55e', display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#22c55e', display: 'inline-block', animation: 'pulse 1.5s infinite' }} />
            Live
          </span>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        {[
          { icon: '🚌', value: bus.busNumber, label: 'Bus Number' },
          { icon: bus.isOnTrip ? '🟢' : '⚪', value: bus.isOnTrip ? 'On Trip' : 'Idle', label: 'Status' },
          { icon: '💨', value: `${loc?.speed ?? 0} km/h`, label: 'Speed' },
        ].map(item => (
          <div key={item.label} style={{ textAlign: 'center', padding: '12px 8px', background: 'var(--bg-secondary)', borderRadius: 10 }}>
            <div style={{ fontSize: 20, marginBottom: 4 }}>{item.icon}</div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{item.value}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.label}</div>
          </div>
        ))}
      </div>
      {route && (
        <div style={{ marginTop: 12, padding: '10px 14px', background: 'rgba(59,130,246,0.08)', borderRadius: 10, fontSize: 13 }}>
          <span style={{ color: 'var(--text-muted)' }}>Route: </span>
          <span style={{ fontWeight: 600 }}>{route.routeNumber} — {route.routeName}</span>
          <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>{route.totalDistance}km · ~{route.estimatedDuration}min</span>
        </div>
      )}
      {homeStop && loc?.lat && (
        <div style={{ marginTop: 8, padding: '8px 14px', background: 'rgba(34,197,94,0.08)', borderRadius: 10, fontSize: 12, color: 'var(--text-secondary)' }}>
          📍 Your stop <strong>{homeStop.name}</strong> is approximately{' '}
          <strong>{haversineKm(loc.lat, loc.lng, parseFloat(homeStop.lat ?? homeStop.latitude), parseFloat(homeStop.lng ?? homeStop.longitude)).toFixed(1)} km</strong> from bus
        </div>
      )}
    </div>
  );
};

// ── ETA Panel — computed locally, never shows "Calculating..." ────────────────
const ETAPanel = ({ bus, stops, homeStop }) => {
  const eta = useMemo(() => {
    if (!bus?.isOnTrip || !bus?.lastLocation?.lat) return null;
    return computeETA(bus.lastLocation, stops);
  }, [bus, stops]);

  if (!bus?.isOnTrip) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '32px' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>🅿️</div>
        <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Bus is not active</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
          Tracking begins when the bus starts its trip.
        </div>
      </div>
    );
  }

  if (!eta) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '32px' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>📡</div>
        <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Waiting for bus location…</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>Will update automatically.</div>
      </div>
    );
  }

  // Highlight the student's home stop ETA
  const homeETA = homeStop
    ? eta.allStops.find(s => s.stopName === homeStop.name)
    : null;

  return (
    <div className="card" style={{ maxHeight: 520, overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Arrival Estimates</div>
        <span className="badge badge-success">🟢 Live</span>
      </div>

      {/* Home stop ETA highlight */}
      {homeETA && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(59,130,246,0.15), rgba(139,92,246,0.1))',
          border: '1px solid rgba(59,130,246,0.35)',
          borderRadius: 12, padding: '14px 16px', marginBottom: 16,
        }}>
          <div style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 700, marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            📍 Your Stop
          </div>
          <div style={{ fontWeight: 700, fontSize: 17 }}>{homeETA.stopName}</div>
          <div style={{ display: 'flex', gap: 20, marginTop: 10 }}>
            <div>
              <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--accent)', lineHeight: 1 }}>{homeETA.etaMinutes}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>minutes away</div>
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>
                {new Date(homeETA.etaTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>arrival time</div>
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>{homeETA.distanceKm} km</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>distance</div>
            </div>
          </div>
        </div>
      )}

      {/* Next stop */}
      {eta.nextStop && (!homeETA || eta.nextStop.stopName !== homeETA.stopName) && (
        <div style={{ background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)', borderRadius: 10, padding: '12px 14px', marginBottom: 14 }}>
          <div style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 600, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Next Stop</div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{eta.nextStop.stopName}</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            {eta.nextStop.etaMinutes} min · {new Date(eta.nextStop.etaTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {eta.nextStop.distanceKm} km
          </div>
        </div>
      )}

      {/* All stops timeline */}
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.05em' }}>All Stops</div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {eta.allStops.sort((a, b) => a.order - b.order).map((stop, i) => {
          const isHome = stop.stopName === homeStop?.name;
          const isNext = stop.stopName === eta.nextStop?.stopName;
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 18, flexShrink: 0 }}>
                <div style={{
                  width: isHome ? 14 : isNext ? 12 : 9, height: isHome ? 14 : isNext ? 12 : 9,
                  borderRadius: '50%',
                  background: isHome ? 'var(--accent)' : isNext ? '#22c55e' : 'var(--border)',
                  border: `2px solid ${isHome ? 'var(--accent)' : isNext ? '#22c55e' : 'var(--text-muted)'}`,
                  marginTop: 4, flexShrink: 0, transition: 'all 0.2s',
                }} />
                {i < eta.allStops.length - 1 && (
                  <div style={{ width: 2, height: 32, background: isHome ? 'rgba(59,130,246,0.3)' : 'var(--border)', marginTop: 2 }} />
                )}
              </div>
              <div style={{ flex: 1, paddingBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{
                    fontWeight: isHome ? 700 : isNext ? 600 : 400,
                    fontSize: isHome ? 13 : 12,
                    color: isHome ? 'var(--accent)' : isNext ? 'var(--text-primary)' : 'var(--text-secondary)',
                    display: 'flex', alignItems: 'center', gap: 4,
                  }}>
                    {isHome && '📍 '}{stop.stopName}
                    {isHome && <span style={{ fontSize: 10, background: 'rgba(59,130,246,0.15)', borderRadius: 4, padding: '1px 5px', marginLeft: 4 }}>Your stop</span>}
                  </div>
                  <div style={{ fontSize: 12, color: isHome ? 'var(--accent)' : 'var(--text-muted)', fontWeight: isHome ? 600 : 400 }}>
                    {stop.etaMinutes}m · {new Date(stop.etaTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6, textAlign: 'right' }}>
        Updated just now
      </div>
    </div>
  );
};

// ── Attendance Card ───────────────────────────────────────────────────────────
const AttendanceCard = ({ user, buses, homeStop }) => {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [todayRecord, setTodayRecord] = useState(null);

  useEffect(() => {
    attendanceAPI.getMyHistory({ limit: 30 }).then(({ data }) => {
      const recs = data.data.records || [];
      setRecords(recs);
      const today = new Date().toISOString().slice(0, 10);
      setTodayRecord(recs.find(r => r.date?.slice(0, 10) === today || new Date(r.date).toLocaleDateString() === new Date().toLocaleDateString()));
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const getBusId = () => buses?.length > 0 ? buses[0].id : user?.assignedBusId || null;

  const handleCheckIn = async () => {
    const busId = getBusId();
    if (!busId) return toast.error('No bus assigned yet. Contact admin.');
    setCheckingIn(true);
    try {
      const { data } = await attendanceAPI.checkIn({ busId, stopName: homeStop?.name || user.busStop, method: 'manual' });
      const rec = data.data.attendance;
      setTodayRecord(rec);
      setRecords(prev => [rec, ...prev.filter(r => r.id !== rec.id)]);
      toast.success('✅ Checked in! Have a safe journey!');
    } catch (err) { toast.error(err.response?.data?.message || 'Check-in failed'); }
    finally { setCheckingIn(false); }
  };

  const handleCheckOut = async () => {
    const busId = getBusId();
    if (!busId) return toast.error('No bus assigned yet.');
    setCheckingOut(true);
    try {
      const { data } = await attendanceAPI.checkOut({ busId, stopName: homeStop?.name || user.busStop });
      const rec = data.data.attendance;
      setTodayRecord(rec);
      setRecords(prev => prev.map(r => r.id === rec.id ? rec : r));
      toast.success('🏁 Checked out! See you tomorrow!');
    } catch (err) { toast.error(err.response?.data?.message || 'Check-out failed'); }
    finally { setCheckingOut(false); }
  };

  const presentDays = records.filter(r => r.present).length;
  const pct = records.length ? Math.round((presentDays / records.length) * 100) : 0;
  const todayCheckedIn = !!todayRecord?.checkInTime;
  const todayCheckedOut = !!todayRecord?.checkOutTime;

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span>📋</span> Attendance
        <Link to="/student/attendance" style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--accent)', fontWeight: 500 }}>View Full History →</Link>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10, marginBottom: 16 }}>
        {[
          { label: 'Total Days', value: records.length, icon: '📅', color: '#3b82f6' },
          { label: 'Present', value: presentDays, icon: '✅', color: '#22c55e' },
          { label: 'Rate', value: `${pct}%`, icon: '📊', color: pct >= 75 ? '#22c55e' : pct >= 50 ? '#f59e0b' : '#ef4444' },
        ].map(s => (
          <div key={s.label} style={{ background: 'var(--bg-secondary)', borderRadius: 10, padding: '12px 10px', textAlign: 'center' }}>
            <div style={{ fontSize: 18, marginBottom: 4 }}>{s.icon}</div>
            <div style={{ fontWeight: 700, fontSize: 18, color: s.color }}>{loading ? '...' : s.value}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.label}</div>
          </div>
        ))}
      </div>
      {records.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
            <span>Attendance Progress</span>
            <span style={{ color: pct >= 75 ? 'var(--success)' : 'var(--warning)' }}>{pct >= 75 ? '✓ Good' : '⚠ Low'}</span>
          </div>
          <div style={{ height: 6, background: 'var(--bg-secondary)', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct}%`, background: pct >= 75 ? 'var(--success)' : pct >= 50 ? 'var(--warning)' : 'var(--danger)', borderRadius: 3, transition: 'width 0.5s' }} />
          </div>
        </div>
      )}
      <div style={{ background: 'var(--bg-secondary)', borderRadius: 12, padding: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10, color: 'var(--text-secondary)' }}>
          Today — {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}
        </div>
        {todayRecord && (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ background: 'rgba(34,197,94,0.15)', border: '1px solid rgba(34,197,94,0.25)', borderRadius: 8, padding: '6px 12px', fontSize: 12 }}>
              ✅ In: {todayRecord.checkInTime ? new Date(todayRecord.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
            </div>
            {todayRecord.checkOutTime && (
              <div style={{ background: 'rgba(59,130,246,0.15)', border: '1px solid rgba(59,130,246,0.25)', borderRadius: 8, padding: '6px 12px', fontSize: 12 }}>
                🏁 Out: {new Date(todayRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            )}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-success" style={{ flex: 1 }} onClick={handleCheckIn} disabled={checkingIn || todayCheckedIn}>
            {checkingIn ? '⏳ Checking in...' : todayCheckedIn ? '✅ Checked In' : '✅ Check In'}
          </button>
          <button className="btn btn-ghost" style={{ flex: 1 }} onClick={handleCheckOut} disabled={checkingOut || !todayCheckedIn || todayCheckedOut}>
            {checkingOut ? '⏳...' : todayCheckedOut ? '🏁 Checked Out' : '🏁 Check Out'}
          </button>
        </div>
        {!todayCheckedIn && (
          <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8, textAlign: 'center' }}>
            Mark attendance when the bus picks you up from {homeStop?.name || user.busStop || 'your stop'}
          </p>
        )}
      </div>
    </div>
  );
};

// ── Route Info Tab ────────────────────────────────────────────────────────────
// Safely parse daysOfOperation regardless of whether it's a string, array, or null
function parseDays(days) {
  if (!days) return [];
  if (Array.isArray(days)) return days;
  if (typeof days === 'string') {
    try { const parsed = JSON.parse(days); return Array.isArray(parsed) ? parsed : []; }
    catch { return days.split(',').map(d => d.trim()).filter(Boolean); }
  }
  return [];
}

const RouteInfoTab = ({ route, routeStops, homeStop, user }) => {
  if (!route) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 40 }}>
        <div style={{ fontSize: 36, marginBottom: 12 }}>🗺</div>
        <div style={{ fontWeight: 600 }}>Route info not available</div>
        <div style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>Contact admin if this persists.</div>
      </div>
    );
  }

  const sorted = [...routeStops].sort((a, b) => (a.order || 0) - (b.order || 0));
  const days = parseDays(route.daysOfOperation);
  const isHomeStop = (stop) => {
    if (!homeStop) return false;
    return stop.name === homeStop.name;
  };

  return (
    <div>
      {/* Route summary */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          🗺 Route Details
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 10, marginBottom: 14 }}>
          {[
            { label: 'Route Number', value: route.routeNumber },
            { label: 'Route Name', value: route.routeName },
            { label: 'Morning Start', value: route.startTime || '09:00' },
            { label: 'Evening Start', value: '16:00' },
            { label: 'Distance', value: `${route.totalDistance || 0} km` },
            { label: 'Est. Duration', value: `${route.estimatedDuration || 0} min` },
          ].map(item => (
            <div key={item.label} style={{ background: 'var(--bg-secondary)', borderRadius: 10, padding: '12px 14px' }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 3 }}>{item.label}</div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{item.value}</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', background: 'var(--bg-secondary)', borderRadius: 10, padding: '10px 14px' }}>
          🗓 Operates: {days.join(', ') || 'Mon–Sat'}
        </div>
      </div>

      {/* Bus schedule */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>🕐 Bus Schedule</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {[
            { service: 'Morning Bus', icon: '🌅', forward: '09:00 → 10:00', returnT: '10:00 → 11:00', note: 'Pickup students' },
            { service: 'Evening Bus', icon: '🌆', forward: '16:00 → 17:00', returnT: '17:00 → 18:00', note: 'Drop students' },
          ].map(s => (
            <div key={s.service} style={{ background: 'var(--bg-secondary)', borderRadius: 12, padding: '14px 16px' }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{s.icon} {s.service}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>
                <span style={{ color: '#22c55e' }}>▶</span> {s.forward}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                <span style={{ color: '#f59e0b' }}>◀</span> {s.returnT}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>{s.note}</div>
            </div>
          ))}
        </div>
      </div>

      {/* All stops */}
      {sorted.length > 0 && (
        <div className="card">
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>🚏 All Stops on Your Route</div>
          {homeStop && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>
              📍 Your nearest stop is highlighted
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {sorted.map((stop, i) => {
              const isHome = isHomeStop(stop);
              const isFirst = i === 0;
              const isLast = i === sorted.length - 1;
              return (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  {/* Timeline */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 20, flexShrink: 0 }}>
                    <div style={{
                      width: isHome ? 16 : 12, height: isHome ? 16 : 12, borderRadius: '50%', flexShrink: 0, marginTop: 4,
                      background: isHome ? 'var(--accent)' : isFirst ? '#22c55e' : isLast ? '#f59e0b' : 'var(--border)',
                      border: `2px solid ${isHome ? 'var(--accent)' : isFirst ? '#22c55e' : isLast ? '#f59e0b' : 'var(--text-muted)'}`,
                      boxShadow: isHome ? '0 0 0 3px rgba(59,130,246,0.25)' : 'none',
                    }} />
                    {i < sorted.length - 1 && (
                      <div style={{ width: 2, flex: 1, minHeight: 24, background: isHome ? 'rgba(59,130,246,0.4)' : 'var(--border)' }} />
                    )}
                  </div>
                  {/* Stop info */}
                  <div style={{
                    flex: 1, paddingTop: 8, paddingBottom: 8,
                    background: isHome ? 'rgba(59,130,246,0.06)' : 'transparent',
                    borderRadius: isHome ? 8 : 0,
                    paddingLeft: isHome ? 10 : 0, paddingRight: isHome ? 10 : 0,
                    margin: isHome ? '2px 0' : 0,
                    border: isHome ? '1px solid rgba(59,130,246,0.15)' : '1px solid transparent',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{
                        fontWeight: isHome ? 700 : isFirst || isLast ? 600 : 400,
                        fontSize: 13,
                        color: isHome ? 'var(--accent)' : 'var(--text-primary)',
                        display: 'flex', alignItems: 'center', gap: 6,
                      }}>
                        {isHome && '📍'} {stop.name}
                        {isHome && <span style={{ fontSize: 10, background: 'rgba(59,130,246,0.15)', padding: '1px 6px', borderRadius: 4, color: 'var(--accent)' }}>Your Stop</span>}
                        {isFirst && !isHome && <span style={{ fontSize: 10, background: 'rgba(34,197,94,0.15)', padding: '1px 6px', borderRadius: 4, color: '#22c55e' }}>Start</span>}
                        {isLast && !isHome && <span style={{ fontSize: 10, background: 'rgba(245,158,11,0.15)', padding: '1px 6px', borderRadius: 4, color: '#f59e0b' }}>End</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--text-muted)' }}>
                          {stop.scheduledArrival || '—'}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: 10 }}>
                          #{stop.order}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// ── StudentAlertsPanel — read-only alerts/messages for students ───────────────
const ALERT_META = {
  danger:  { color: '#ef4444', bg: 'rgba(239,68,68,0.1)',   border: 'rgba(239,68,68,0.3)',   icon: '🚨' },
  success: { color: '#22c55e', bg: 'rgba(34,197,94,0.1)',   border: 'rgba(34,197,94,0.3)',   icon: '✅' },
  warning: { color: '#f59e0b', bg: 'rgba(245,158,11,0.1)', border: 'rgba(245,158,11,0.3)',  icon: '⚠️' },
  info:    { color: '#3b82f6', bg: 'rgba(59,130,246,0.1)',  border: 'rgba(59,130,246,0.3)',  icon: '📣' },
};

const fmtAlertTime = (id) => {
  // id is Date.now() for socket alerts, or ISO string for DB ones
  const ts = typeof id === 'number' ? id : Date.parse(id);
  if (isNaN(ts)) return '';
  const d = new Date(ts);
  const diffMins = Math.floor((Date.now() - ts) / 60000);
  if (diffMins < 1)    return 'Just now';
  if (diffMins < 60)   return `${diffMins}m ago`;
  if (diffMins < 1440) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

const StudentAlertsPanel = ({ alerts, onDismiss }) => {
  const meta = ALERT_META;

  return (
    <div className="card" style={{ padding: '20px 22px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>🔔 Alerts & Messages</div>
        {alerts.length > 0 && (
          <span style={{ background: '#3b82f6', color: '#fff', borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 700 }}>
            {alerts.length}
          </span>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 18 }}>
        Messages and alerts from school admin and bus driver — read only.
      </div>

      {alerts.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>🔕</div>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>No alerts yet</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            Alerts from your admin or driver will appear here in real time.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {alerts.map(a => {
            const m = meta[a.type] || meta.info;
            return (
              <div key={a.id} style={{
                background: m.bg,
                border: `1px solid ${m.border}`,
                borderLeft: `3px solid ${m.color}`,
                borderRadius: 10,
                padding: '13px 15px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 10,
                animation: 'slideIn 0.25s ease',
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
                    <span style={{ fontSize: 15 }}>{m.icon}</span>
                    <span style={{
                      background: m.border, color: m.color,
                      borderRadius: 20, padding: '1px 8px',
                      fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
                    }}>{a.type}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 'auto' }}>
                      {fmtAlertTime(a.id)}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.55 }}>
                    {a.msg}
                  </div>
                </div>
                <button
                  onClick={() => onDismiss(a.id)}
                  title="Dismiss"
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 18, padding: '0 2px', flexShrink: 0, lineHeight: 1 }}
                >×</button>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: 18, padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 9, fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span>ℹ️</span>
        <span>This is a <strong>view-only</strong> section. You cannot reply to alerts here. Contact your school admin for queries.</span>
      </div>

      <style>{`@keyframes slideIn { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:translateY(0); } }`}</style>
    </div>
  );
};

// ── Main Student Dashboard ────────────────────────────────────────────────────
const StudentDashboard = () => {
  const { user } = useAuth();
  const { socket, connected } = useSocket();

  const [route, setRoute]             = useState(null);
  const [buses, setBuses]             = useState([]);
  const [selectedBusId, setSelectedBusId] = useState(null);
  const [loading, setLoading]         = useState(true);
  const [alerts, setAlerts]           = useState([]);
  const [homeStop, setHomeStop]       = useState(null);
  const [activeTab, setActiveTab]     = useState('tracking');

  const addAlert = useCallback((type, msg) => {
    setAlerts(prev => [{ id: Date.now(), type, msg }, ...prev.slice(0, MAX_ALERTS - 1)]);
  }, []);

  // Load persisted notifications from DB on mount so Alerts tab is not empty
  useEffect(() => {
    notificationAPI.getUnread().then(r => {
      const data = r.data?.data?.notifications || r.data?.notifications || [];
      data.forEach(n => {
        const msg = `${n.title || 'Notification'}: ${n.body || n.message || ''}`;
        const type = n.type === 'emergency' || n.data?.priority === 'critical' ? 'danger' : 'info';
        addAlert(type, msg);
      });
    }).catch(() => {});
  }, [addAlert]);

  // Load route + buses, then find the student's registered home stop on the route
  useEffect(() => {
    const routeId = user?.enrolledRouteId ?? (user?.enrolledRoute?._id || user?.enrolledRoute);
    if (!routeId) { setLoading(false); return; }

    Promise.all([routeAPI.getOne(routeId), locationAPI.getAllBusesOnRoute(routeId)])
      .then(async ([routeRes, busesRes]) => {
        const r = routeRes.data.data.route;
        setRoute(r);

        const routeStops = parseStops(r?.stops);

        // Use the lat/lng saved at registration — no geocoding needed.
        // homeLocationLat/Lng come from the exact stop the student chose in the dropdown.
        let homeCoords = null;
        const lat = parseFloat(user?.homeLocationLat);
        const lng = parseFloat(user?.homeLocationLng);
        if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
          homeCoords = { lat, lng };
        }

        // Find the student's stop on this route using exact name match first
        const nearest = findNearestStop(routeStops, user?.busStop, homeCoords);
        setHomeStop(nearest);

        let fetchedBuses = busesRes.data.data?.buses || [];
        if (fetchedBuses.filter(b => b.lastLocation).length === 0) {
          const { data } = await busAPI.getAll({ route: routeId });
          fetchedBuses = data.data?.buses || [];
        }
        setBuses(fetchedBuses);
        if (fetchedBuses.length > 0) setSelectedBusId(fetchedBuses[0].id);
      })
      .catch(() => toast.error('Failed to load route info'))
      .finally(() => setLoading(false));
  }, [user?.enrolledRouteId, user?.enrolledRoute, user?.busStop, user?.homeLocationLat, user?.homeLocationLng]);

  // Socket: live location updates
  useEffect(() => {
    if (!socket) return;
    const onLocation = (data) => {
      setBuses(prev => {
        const exists = prev.find(b => String(b.id) === String(data.busId));
        const locUpdate = { lat: data.lat, lng: data.lng, speed: data.speed, heading: data.heading, timestamp: data.timestamp };
        if (exists) {
          return prev.map(b => String(b.id) === String(data.busId)
            ? { ...b, isOnTrip: data.status !== 'inactive', status: data.status, lastLocation: locUpdate }
            : b);
        }
        return [...prev, { id: data.busId, busNumber: `Bus ${data.busId}`, isOnTrip: true, status: 'in_transit', lastLocation: locUpdate }];
      });
    };
    const onTripStarted = (d) => { addAlert('success', `🚌 Bus ${d.busNumber} has started its trip!`); toast.success(`Bus ${d.busNumber} is on the way!`, { icon: '🚌' }); };
    const onTripEnded   = (d) => { addAlert('info', `🏁 Bus ${d.busNumber} trip ended.`); };
    const onEmergency   = (d) => { addAlert('danger', `🚨 EMERGENCY on Bus ${d.busNumber}`); toast.error(`🚨 Emergency: Bus ${d.busNumber}`, { duration: 10000 }); };
    // FIX: handle regular notifications from admin/driver
    const onNotification = (d) => {
      if (!d) return;
      const msg = `${d.title || 'Notification'}: ${d.body || d.message || ''}`;
      const type = d.priority === 'critical' ? 'danger' : d.priority === 'high' ? 'warning' : 'info';
      addAlert(type, msg);
      if (d.priority === 'high' || d.priority === 'critical') toast(msg, { icon: '📣', duration: 5000 });
    };
    // FIX: direct messages sent by admin/driver to this student via messageAPI
    const onNewMessage = (d) => {
      if (!d?.message) return;
      const m = d.message;
      const from = m.sender?.name || m.sender?.role || 'Admin';
      const label = m.sender?.role === 'driver' ? '🚌 Driver' : '🔑 Admin';
      const type = m.priority === 'critical' ? 'danger' : m.priority === 'high' ? 'warning' : 'info';
      addAlert(type, `${label} ${from}: ${m.subject} — ${m.body}`);
      toast(`📩 ${label} ${from}: ${m.subject}`, { icon: '💬', duration: 6000,
        style: { background: '#1e293b', color: '#fff', border: '1px solid #3b82f6' } });
    };
    socket.on('location_update', onLocation);
    socket.on('trip_started', onTripStarted);
    socket.on('trip_ended', onTripEnded);
    socket.on('emergency_alert', onEmergency);
    socket.on('notification', onNotification);
    socket.on('new_notification', onNotification);
    socket.on('new_message', onNewMessage);        // ✅ direct messages from admin/driver
    return () => {
      socket.off('location_update', onLocation);
      socket.off('trip_started', onTripStarted);
      socket.off('trip_ended', onTripEnded);
      socket.off('emergency_alert', onEmergency);
      socket.off('notification', onNotification);
      socket.off('new_notification', onNotification);
      socket.off('new_message', onNewMessage);
    };
  }, [socket, addAlert]);

  const selectedBus = buses.find(b => String(b.id) === String(selectedBusId));
  const routeStops  = parseStops(route?.stops);
  const enrolledRouteId = user?.enrolledRouteId ?? user?.enrolledRoute;

  if (loading) return (
    <div className="app-layout"><Sidebar />
      <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="spinner" />
      </main>
    </div>
  );

  if (!enrolledRouteId) return (
    <div className="app-layout"><Sidebar />
      <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: 420, padding: 40 }}>
          <div style={{ fontSize: 56, marginBottom: 16 }}>🚌</div>
          <div style={{ fontWeight: 700, fontSize: 20, marginBottom: 8 }}>No Route Enrolled</div>
          <div style={{ color: 'var(--text-secondary)', fontSize: 14, marginBottom: 20 }}>
            You haven't been enrolled in any bus route yet. Please contact admin.
          </div>
          <div style={{ background: 'var(--bg-secondary)', borderRadius: 12, padding: 16, textAlign: 'left' }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Your Registration Info:</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              <div>📍 Home Stop: <strong>{user?.busStop || 'Not set'}</strong></div>
              <div>🆔 Student ID: <strong>{user?.studentId || 'Not set'}</strong></div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );

  const tabs = [
    { id: 'tracking', label: '🗺 Live Tracking' },
    { id: 'attendance', label: '📋 Attendance' },
    { id: 'route', label: '🚏 Route Info' },
    { id: 'notifications', label: alerts.length > 0 ? `🔔 Alerts (${alerts.length})` : '🔔 Alerts' },
  ];

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        {/* Header */}
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
          <div>
            <h1 className="page-title">Student Panel</h1>
            <p className="page-subtitle">{route ? `${route.routeNumber} — ${route.routeName}` : 'Loading route…'}</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <span className={`status-dot ${connected ? 'online' : 'offline'}`} />
              <span style={{ color: 'var(--text-secondary)' }}>{connected ? 'Live' : 'Offline'}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Welcome, {user?.name?.split(' ')[0]}</div>
          </div>
        </div>

        {/* Alerts */}
        {alerts.length > 0 && (
          <div style={{ marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {alerts.slice(0, 2).map(a => (
              <div key={a.id} style={{
                background: a.type === 'danger' ? 'rgba(239,68,68,0.1)' : a.type === 'success' ? 'rgba(34,197,94,0.1)' : 'rgba(59,130,246,0.1)',
                border: `1px solid ${a.type === 'danger' ? 'rgba(239,68,68,0.3)' : a.type === 'success' ? 'rgba(34,197,94,0.3)' : 'rgba(59,130,246,0.3)'}`,
                borderRadius: 8, padding: '9px 14px', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              }}>
                <span>{a.msg}</span>
                <button onClick={() => setAlerts(p => p.filter(x => x.id !== a.id))} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 16, padding: '0 4px' }}>×</button>
              </div>
            ))}
          </div>
        )}

        {/* Home stop card — always visible */}
        <HomeStopCard stop={homeStop} busStop={user?.busStop} routeStops={routeStops} route={route} />

        {/* Tab Navigation */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: 'var(--bg-secondary)', padding: 4, borderRadius: 12 }}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
              flex: 1, padding: '9px 12px', borderRadius: 9, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, transition: 'all 0.2s',
              background: activeTab === t.id ? 'var(--card)' : 'transparent',
              color: activeTab === t.id ? 'var(--text-primary)' : 'var(--text-muted)',
              boxShadow: activeTab === t.id ? '0 1px 4px rgba(0,0,0,0.15)' : 'none',
            }}>{t.label}</button>
          ))}
        </div>

        {/* ── LIVE TRACKING ──────────────────────────────────────────────── */}
        {activeTab === 'tracking' && (
          <>
            <BusInfoCard bus={selectedBus} route={route} homeStop={homeStop} />

            {buses.length > 1 && (
              <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                {buses.map(bus => (
                  <button key={bus.id}
                    className={`btn btn-sm ${String(selectedBusId) === String(bus.id) ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setSelectedBusId(bus.id)}>
                    🚌 {bus.busNumber}
                    <span className={`badge ${bus.isOnTrip ? 'badge-success' : 'badge-default'}`} style={{ marginLeft: 4 }}>
                      {bus.isOnTrip ? 'Live' : 'Idle'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {buses.length === 0 && (
              <div className="card" style={{ textAlign: 'center', padding: 32, marginBottom: 14 }}>
                <div style={{ fontSize: 36, marginBottom: 8 }}>🚌</div>
                <div style={{ fontWeight: 600 }}>No buses on your route yet</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>
                  Buses appear when the simulator or driver starts a trip.
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 16, alignItems: 'start' }}>
              <LiveMap
                buses={buses}
                stops={routeStops}
                trackingBusId={selectedBusId}
                height="500px"
                showUserLocation={true}
              />
              <ETAPanel
                bus={selectedBus}
                stops={routeStops}
                homeStop={homeStop}
              />
            </div>
          </>
        )}

        {/* ── ATTENDANCE ─────────────────────────────────────────────────── */}
        {activeTab === 'attendance' && (
          <AttendanceCard user={user} buses={buses} homeStop={homeStop} />
        )}

        {/* ── ROUTE INFO ─────────────────────────────────────────────────── */}
        {activeTab === 'route' && (
          <RouteInfoTab route={route} routeStops={routeStops} homeStop={homeStop} user={user} />
        )}

        {/* ── NOTIFICATIONS ──────────────────────────────────────────────── */}
        {activeTab === 'notifications' && (
          <StudentAlertsPanel alerts={alerts} onDismiss={(id) => setAlerts(p => p.filter(x => x.id !== id))} />
        )}
      </main>
    </div>
  );
};

export default StudentDashboard;
