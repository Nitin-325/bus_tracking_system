import React, { useEffect, useState, useCallback, useRef } from 'react';
import Sidebar from '../components/common/Sidebar';
import LiveMap from '../components/map/LiveMap';
import DriverAssignment from '../components/admin/DriverAssignment';
import CommunicationCenter from '../components/common/CommunicationCenter';
import { adminAPI, busAPI, routeAPI, notificationAPI } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { useAdminStats } from '../hooks/useBusTracking';
import toast from 'react-hot-toast';


function parseStops(stops) {
  if (!stops) return [];
  if (Array.isArray(stops)) return stops;
  try { return JSON.parse(stops); } catch { return []; }
}

// ── Stat Card ─────────────────────────────────────────────────────────────────
const StatCard = ({ icon, label, value, color, sub, onClick, active }) => (
  <div
    className="stat-card"
    onClick={onClick}
    style={{ cursor: onClick ? 'pointer' : 'default', outline: active ? `2px solid ${color}` : 'none', transition: 'outline 0.2s' }}
  >
    <div className="stat-icon" style={{ background: `${color}22` }}><span>{icon}</span></div>
    <div>
      <div className="stat-value" style={{ color }}>{value ?? '—'}</div>
      <div className="stat-label">{label}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>{sub}</div>}
    </div>
  </div>
);

// ── Modal wrapper ─────────────────────────────────────────────────────────────
const Modal = ({ title, onClose, children, width = 580 }) => (
  <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
    <div className="card" style={{ width, maxWidth: '98vw', maxHeight: '92vh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div style={{ fontWeight: 700, fontSize: 18 }}>{title}</div>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
      </div>
      {children}
    </div>
  </div>
);

// ── Add Bus Modal ─────────────────────────────────────────────────────────────
const AddBusModal = ({ routes, drivers, onClose, onSaved }) => {
  const [form, setForm] = useState({ busNumber: '', registrationNumber: '', capacity: 52, model: 'Tata Starbus', year: new Date().getFullYear(), assignedRouteId: '', assignedDriverId: '', status: 'active' });
  const [saving, setSaving] = useState(false);
  const set = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }));
  const save = async () => {
    if (!form.busNumber || !form.registrationNumber || !form.capacity) return toast.error('Bus number, registration & capacity required');
    setSaving(true);
    try { await busAPI.create(form); toast.success(`Bus ${form.busNumber} added!`); onSaved(); onClose(); }
    catch (err) { toast.error(err.response?.data?.message || 'Failed to add bus'); }
    finally { setSaving(false); }
  };
  return (
    <Modal title="🚌 Add New Bus" onClose={onClose}>
      <div className="grid-2">
        <div className="form-group"><label className="form-label">Bus Number *</label><input className="form-input" name="busNumber" value={form.busNumber} onChange={set} placeholder="JLG-BUS-07" /></div>
        <div className="form-group"><label className="form-label">Registration *</label><input className="form-input" name="registrationNumber" value={form.registrationNumber} onChange={set} placeholder="MH-19-XX-0000" /></div>
        <div className="form-group"><label className="form-label">Capacity *</label><input className="form-input" type="number" name="capacity" value={form.capacity} onChange={set} min={1} /></div>
        <div className="form-group"><label className="form-label">Model</label><input className="form-input" name="model" value={form.model} onChange={set} /></div>
        <div className="form-group"><label className="form-label">Year</label><input className="form-input" type="number" name="year" value={form.year} onChange={set} /></div>
        <div className="form-group"><label className="form-label">Status</label>
          <select className="form-input form-select" name="status" value={form.status} onChange={set}>
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="maintenance">Maintenance</option>
          </select>
        </div>
        <div className="form-group"><label className="form-label">Assign Route</label>
          <select className="form-input form-select" name="assignedRouteId" value={form.assignedRouteId} onChange={set}>
            <option value="">— Select —</option>
            {routes.map(r => <option key={r.id} value={r.id}>{r.routeName} ({r.routeNumber})</option>)}
          </select>
        </div>
        <div className="form-group"><label className="form-label">Assign Driver</label>
          <select className="form-input form-select" name="assignedDriverId" value={form.assignedDriverId} onChange={set}>
            <option value="">— Select —</option>
            {drivers.map(d => <option key={d.id} value={d.id}>{d.name} ({d.email})</option>)}
          </select>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving...' : '✅ Add Bus'}</button>
      </div>
    </Modal>
  );
};

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ── Add Route Modal ───────────────────────────────────────────────────────────
const AddRouteModal = ({ onClose, onSaved }) => {
  const [form, setForm] = useState({ routeNumber: '', routeName: '', description: '', startTime: '07:30', endTime: '09:00', daysOfOperation: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], totalDistance: '', estimatedDuration: '' });
  const [stops, setStops] = useState([]);
  const [pickMode, setPickMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }));
  const toggleDay = d => setForm(f => ({ ...f, daysOfOperation: f.daysOfOperation.includes(d) ? f.daysOfOperation.filter(x => x !== d) : [...f.daysOfOperation, d] }));

  const handleMapClick = useCallback(({ lat, lng }) => {
    const name = window.prompt(`Name for Stop #${stops.length + 1}? (e.g. Nehru Chowk)`);
    if (!name) return;
    setStops(prev => [...prev, { order: prev.length + 1, name, lat, lng, scheduledArrival: '', geofenceRadius: 120 }]);
  }, [stops.length]);

  const save = async () => {
    if (!form.routeNumber || !form.routeName) return toast.error('Route number and name required');
    if (stops.length < 2) return toast.error('Add at least 2 stops on the map');
    setSaving(true);
    try { await routeAPI.create({ ...form, stops }); toast.success(`Route ${form.routeNumber} created!`); onSaved(); onClose(); }
    catch (err) { toast.error(err.response?.data?.message || 'Failed to create route'); }
    finally { setSaving(false); }
  };

  return (
    <Modal title="🗺️ Add New Route" onClose={onClose} width={840}>
      <div className="grid-2">
        <div className="form-group"><label className="form-label">Route Number *</label><input className="form-input" name="routeNumber" value={form.routeNumber} onChange={set} placeholder="JLG-07" /></div>
        <div className="form-group"><label className="form-label">Route Name *</label><input className="form-input" name="routeName" value={form.routeName} onChange={set} placeholder="Bhadli Road – College" /></div>
        <div className="form-group"><label className="form-label">Start Time</label><input className="form-input" type="time" name="startTime" value={form.startTime} onChange={set} /></div>
        <div className="form-group"><label className="form-label">End Time</label><input className="form-input" type="time" name="endTime" value={form.endTime} onChange={set} /></div>
        <div className="form-group"><label className="form-label">Distance (km)</label><input className="form-input" type="number" name="totalDistance" value={form.totalDistance} onChange={set} placeholder="12.5" /></div>
        <div className="form-group"><label className="form-label">Duration (min)</label><input className="form-input" type="number" name="estimatedDuration" value={form.estimatedDuration} onChange={set} placeholder="45" /></div>
      </div>
      <div className="form-group"><label className="form-label">Description</label><input className="form-input" name="description" value={form.description} onChange={set} /></div>
      <div className="form-group" style={{ marginBottom: 16 }}>
        <label className="form-label">Days of Operation</label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
          {DAYS.map(d => <button key={d} type="button" onClick={() => toggleDay(d)} className={`btn btn-sm ${form.daysOfOperation.includes(d) ? 'btn-primary' : 'btn-ghost'}`}>{d}</button>)}
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>📍 Route Stops — {stops.length} added</span>
          <button type="button" className={`btn btn-sm ${pickMode ? 'btn-success' : 'btn-ghost'}`} onClick={() => setPickMode(p => !p)}>
            {pickMode ? '🖱️ Picking… click map' : '+ Pick Stops on Map'}
          </button>
        </div>
        {pickMode && <div style={{ background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: 8, padding: '8px 12px', fontSize: 13, marginBottom: 8, color: 'var(--success)' }}>Click on the map to add stops. You'll be asked for the stop name.</div>}
        <LiveMap stops={[]} pickedStops={stops} pickStopMode={pickMode} onStopPicked={handleMapClick} showUserLocation={false} height="280px" />
      </div>
      {stops.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: 'var(--text-secondary)' }}>Edit Stop Times</div>
          {stops.map((stop, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', background: 'var(--bg-hover)', borderRadius: 8, padding: '8px 10px', marginBottom: 6 }}>
              <span style={{ color: 'var(--text-muted)', fontSize: 13, minWidth: 20 }}>{i + 1}.</span>
              <input className="form-input" value={stop.name} onChange={e => setStops(p => p.map((s, j) => j === i ? { ...s, name: e.target.value } : s))} style={{ flex: 2, padding: '6px 10px', fontSize: 13 }} />
              <input className="form-input" type="time" value={stop.scheduledArrival} onChange={e => setStops(p => p.map((s, j) => j === i ? { ...s, scheduledArrival: e.target.value } : s))} style={{ flex: 1, padding: '6px 10px', fontSize: 13 }} />
              <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 110 }}>{stop.lat.toFixed(4)}, {stop.lng.toFixed(4)}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => setStops(p => p.filter((_, j) => j !== i).map((s, j) => ({ ...s, order: j + 1 })))}>✕</button>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving...' : '✅ Create Route'}</button>
      </div>
    </Modal>
  );
};

// ── Notification Modal ────────────────────────────────────────────────────────
// (Replaced by CommunicationCenter — kept as thin wrapper for backward compat)
const NotifModal = ({ routes, buses, users, onClose }) => (
  <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
    <div className="card" style={{ width: 640, maxWidth: '98vw', maxHeight: '92vh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 18 }}>📣 Communication Center</div>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
      </div>
      <CommunicationCenter role="admin" routes={routes} buses={buses} users={users} inline />
    </div>
  </div>
);

// ── Focus Info Panel — shown on map when bus/route is selected ────────────────
const FocusPanel = ({ focus, buses, routes, onClear }) => {
  if (!focus) return null;
  const isBus   = focus.type === 'bus';
  const isRoute = focus.type === 'route';
  const bus     = isBus   ? buses.find(b => String(b.id) === String(focus.id))   : null;
  const route   = isRoute ? routes.find(r => String(r.id) === String(focus.id))  : null;

  if (!bus && !route) return null;

  const stops = route ? parseStops(route.stops).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];

  return (
    <div style={{
      position: 'absolute', bottom: 16, left: 16, zIndex: 500,
      background: 'rgba(15,23,42,0.95)', backdropFilter: 'blur(12px)',
      border: '1px solid rgba(255,255,255,0.12)', borderRadius: 14,
      padding: '14px 16px', minWidth: 260, maxWidth: 320,
      boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
        <div>
          {bus && <>
            <div style={{ fontWeight: 700, fontSize: 15 }}>🚌 {bus.busNumber}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {bus.isOnTrip ? '🟢 On Trip' : '⚪ Idle'} &nbsp;·&nbsp; {bus.lastLocation?.speed || 0} km/h
            </div>
          </>}
          {route && <>
            <div style={{ fontWeight: 700, fontSize: 15 }}>🗺️ {route.routeName}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              {route.routeNumber} &nbsp;·&nbsp; {route.startTime}–{route.endTime} &nbsp;·&nbsp; {stops.length} stops
            </div>
          </>}
        </div>
        <button
          onClick={onClear}
          style={{ background: 'rgba(255,255,255,0.08)', border: 'none', borderRadius: 6, padding: '3px 8px', color: '#fff', cursor: 'pointer', fontSize: 13 }}
        >✕</button>
      </div>

      {bus && bus.assignedRoute && (
        <div style={{ fontSize: 12, marginBottom: 8 }}>
          <span style={{ color: 'var(--text-muted)' }}>Route:</span> {bus.assignedRoute.routeName}<br />
          {bus.assignedDriver?.name && <><span style={{ color: 'var(--text-muted)' }}>Driver:</span> {bus.assignedDriver.name}<br /></>}
          {bus.lastLocation?.timestamp && <><span style={{ color: 'var(--text-muted)' }}>Last GPS:</span> {new Date(bus.lastLocation.timestamp).toLocaleTimeString()}</>}
        </div>
      )}

      {route && stops.length > 0 && (
        <div style={{ maxHeight: 160, overflowY: 'auto', marginTop: 6 }}>
          {stops.map((stop, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', borderBottom: i < stops.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
              <span style={{ width: 20, height: 20, borderRadius: '50%', background: 'rgba(59,130,246,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, flexShrink: 0 }}>{stop.order}</span>
              <span style={{ fontSize: 12, flex: 1 }}>{stop.name}</span>
              {stop.scheduledArrival && <span style={{ fontSize: 11, color: 'var(--accent)', fontFamily: 'monospace' }}>{stop.scheduledArrival}</span>}
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 8, fontSize: 11, color: 'rgba(255,255,255,0.3)', textAlign: 'center' }}>
        Click map or same item to clear
      </div>
    </div>
  );
};

// ── Main AdminDashboard ───────────────────────────────────────────────────────
const AdminDashboard = () => {
  const { stats }   = useAdminStats(30000);
  const { socket }  = useSocket();
  const [buses,    setBuses]    = useState([]);
  const [routes,   setRoutes]   = useState([]);
  const [users,    setUsers]    = useState([]);
  const [drivers,  setDrivers]  = useState([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [emergencies, setEmergencies] = useState([]);
  const [showNotif,    setShowNotif]    = useState(false);
  const [showAddBus,   setShowAddBus]   = useState(false);
  const [showAddRoute, setShowAddRoute] = useState(false);
  const [dataLoading,  setDataLoading]  = useState(true);
  const [viewRouteMap, setViewRouteMap] = useState(null);

  // Focus state: what is currently selected on the map
  const [mapFocus, setMapFocus] = useState(null); // { type:'bus'|'route', id }
  // External props to pass into map (clears after map processes them)
  const [focusedBusId,   setFocusedBusId]   = useState(null);
  const [focusedRouteId, setFocusedRouteId] = useState(null);
  const focusClearTimer = useRef(null);

  const loadData = useCallback(async () => {
    try {
      const [busRes, routeRes, userRes] = await Promise.all([busAPI.getAll(), routeAPI.getAll(), adminAPI.getUsers({ limit: 100 })]);
      const allBuses  = busRes.data.data?.buses   || [];
      const allRoutes = routeRes.data.data?.routes || [];
      const allUsers  = userRes.data.data?.users   || [];
      setBuses(allBuses); setRoutes(allRoutes); setUsers(allUsers);
      setDrivers(allUsers.filter(u => u.role === 'driver'));
    } catch (err) { toast.error('Failed to load data: ' + (err.response?.data?.message || err.message)); }
    finally { setDataLoading(false); }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    if (!socket) return;
    const onEmergency = d => { setEmergencies(p => [{ ...d, id: Date.now() }, ...p]); toast.error(`🚨 EMERGENCY: Bus ${d.busNumber} — ${d.driver || d.driverName}`, { duration: 15000 }); };
    const onLocation  = d => setBuses(p => p.map(b => String(b.id) === String(d.busId) ? { ...b, lastLocation: { lat: d.lat, lng: d.lng, speed: d.speed, heading: d.heading, timestamp: d.timestamp }, isOnTrip: true } : b));
    const onNewNotification = (d) => {
      if (!d) return;
      if (d.priority === 'critical') toast.error(`🚨 ${d.title}`, { duration: 8000 });
      else if (d.priority === 'high') toast(`⚠️ ${d.title}`, { icon: '📣', duration: 5000 });
    };
    // Driver messages come to admin via driver_message event
    const onDriverMessage = (d) => {
      if (!d) return;
      const label = d.driverName ? `Driver ${d.driverName}` : 'Driver';
      toast(`📨 ${label}: ${d.title || d.message || 'sent an alert'}`, { icon: '🚌', duration: 7000 });
      if (d.type === 'breakdown' || d.priority === 'critical') {
        setEmergencies(p => [{ ...d, busNumber: d.busNumber || d.busId, driver: d.driverName, id: Date.now() }, ...p]);
      }
    };
    socket.on('emergency_alert', onEmergency);
    socket.on('location_update', onLocation);
    socket.on('notification', onNewNotification);
    socket.on('driver_message', onDriverMessage);
    return () => {
      socket.off('emergency_alert', onEmergency);
      socket.off('location_update', onLocation);
      socket.off('notification', onNewNotification);
      socket.off('driver_message', onDriverMessage);
    };
  }, [socket]);

  const handleToggleUser = async id => {
    try {
      const { data } = await adminAPI.toggleUserStatus(id);
      const updatedUser = data.data.user;
      setUsers(p => p.map(u => String(u.id) === String(id) ? { ...u, ...updatedUser } : u));
      // Also sync drivers list so DriverAssignment reflects changes
      setDrivers(p => p.map(u => String(u.id) === String(id) ? { ...u, ...updatedUser } : u));
      toast.success(updatedUser.isActive ? 'User activated.' : 'User deactivated.');
    } catch { toast.error('Failed to update user status.'); }
  };

  // Focus a bus on the overview map (from table row click)
  const focusBusOnMap = useCallback((bus) => {
    setActiveTab('overview');
    clearTimeout(focusClearTimer.current);
    setFocusedBusId(String(bus.id));
    setFocusedRouteId(null);
    focusClearTimer.current = setTimeout(() => setFocusedBusId(null), 500);
  }, []);

  // Focus a route on the overview map (from route row click)
  const focusRouteOnMap = useCallback((route) => {
    setActiveTab('overview');
    clearTimeout(focusClearTimer.current);
    setFocusedRouteId(String(route.id));
    setFocusedBusId(null);
    focusClearTimer.current = setTimeout(() => setFocusedRouteId(null), 500);
  }, []);

  const clearMapFocus = useCallback(() => {
    setMapFocus(null);
    setFocusedBusId(null);
    setFocusedRouteId(null);
  }, []);

  const tabs = ['overview', 'buses', 'routes', 'drivers', 'users', 'communications'];

  if (dataLoading) return (
    <div className="app-layout"><Sidebar />
      <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center' }}><div className="spinner" style={{ margin: '0 auto 16px' }} /><div style={{ color: 'var(--text-secondary)' }}>Loading dashboard...</div></div>
      </main>
    </div>
  );

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        {/* Header */}
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
          <div><h1 className="page-title">Admin Dashboard</h1><p className="page-subtitle">Bus Tracking System — India</p></div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={() => setShowAddRoute(true)}>🗺️ Add Route</button>
            <button className="btn btn-ghost" onClick={() => setShowAddBus(true)}>🚌 Add Bus</button>
            <button className="btn btn-primary" onClick={() => { setActiveTab('communications'); }}>📣 Communicate</button>
          </div>
        </div>

        {/* Emergency banners */}
        {emergencies.map(e => (
          <div key={e.id} style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid var(--danger)', borderRadius: 10, padding: '12px 16px', marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span><b style={{ color: 'var(--danger)' }}>🚨 EMERGENCY</b> — Bus {e.busNumber} | Driver: {e.driver} | {e.message}</span>
            <button className="btn btn-ghost btn-sm" onClick={() => setEmergencies(p => p.filter(x => x.id !== e.id))}>Dismiss</button>
          </div>
        ))}

        {/* Stats */}
        <div className="grid-4" style={{ marginBottom: 28 }}>
          <StatCard icon="👨‍🎓" label="Students"        value={stats?.totalStudents}   color="var(--accent)"  />
          <StatCard icon="🚌" label="Total Buses"      value={stats?.totalBuses}      color="var(--success)" sub={`${stats?.activeBuses || 0} currently on trip · ${buses.filter(b => b.assignedRouteId).length} with route`} />
          <StatCard icon="🗺️" label="Routes"           value={stats?.totalRoutes}     color="var(--warning)" />
          <StatCard icon="✅" label="Today Attendance" value={stats?.todayAttendance} color="var(--info)"    />
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, borderBottom: '1px solid var(--border)' }}>
          {tabs.map(t => (
            <button key={t} onClick={() => setActiveTab(t)} style={{ padding: '10px 18px', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, color: activeTab === t ? 'var(--accent)' : 'var(--text-secondary)', borderBottom: activeTab === t ? '2px solid var(--accent)' : '2px solid transparent', marginBottom: -1, transition: 'color 0.15s', textTransform: 'capitalize' }}>{t}</button>
          ))}
        </div>

        {/* ── OVERVIEW TAB ── */}
        {activeTab === 'overview' && (
          <>
            {/* Map hint */}
            {mapFocus && (
              <div style={{ background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.3)', borderRadius: 8, padding: '8px 14px', marginBottom: 12, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>🎯 Focused on <b>{mapFocus.type === 'bus' ? `Bus #${buses.find(b => String(b.id) === String(mapFocus.id))?.busNumber}` : routes.find(r => String(r.id) === String(mapFocus.id))?.routeName}</b> — other routes faded</span>
                <button className="btn btn-ghost btn-sm" onClick={clearMapFocus}>Clear Focus</button>
              </div>
            )}

            <div className="card" style={{ marginBottom: 20, position: 'relative' }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12, display: 'flex', justifyContent: 'space-between' }}>
                <span>🗺️ Live Fleet Map — India</span>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {mapFocus && <span style={{ fontSize: 12, color: 'var(--accent)' }}>🎯 {mapFocus.type} focused · click blank map to clear</span>}
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{buses.filter(b => b.lastLocation).length} buses visible</span>
                </div>
              </div>

              {/* The ONE map used everywhere */}
              <LiveMap
                buses={buses.filter(b => b.lastLocation)}
                height="500px"
                showUserLocation
                allRoutes={routes}
                onFocusChange={setMapFocus}
                focusedBusId={focusedBusId}
                focusedRouteId={focusedRouteId}
              />

              {/* Floating focus info panel */}
              <FocusPanel
                focus={mapFocus}
                buses={buses}
                routes={routes}
                onClear={clearMapFocus}
              />
            </div>

            {/* Fleet table — click row to focus bus on map */}
            <div className="card">
              <div style={{ fontWeight: 700, marginBottom: 16, fontSize: 16, display: 'flex', justifyContent: 'space-between' }}>
                <span>Fleet Status</span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}>Click row to focus on map</span>
              </div>
              <div className="table-wrapper"><table>
                <thead><tr><th>Bus #</th><th>Route</th><th>Driver</th><th>Status</th><th>Speed</th><th>Last Update</th></tr></thead>
                <tbody>
                  {buses.map(bus => (
                    <tr
                      key={bus.id}
                      onClick={() => focusBusOnMap(bus)}
                      style={{
                        cursor: 'pointer',
                        background: mapFocus?.type === 'bus' && String(mapFocus.id) === String(bus.id) ? 'rgba(59,130,246,0.12)' : undefined,
                        transition: 'background 0.2s',
                      }}
                    >
                      <td style={{ fontWeight: 600 }}>
                        {mapFocus?.type === 'bus' && String(mapFocus.id) === String(bus.id) && <span style={{ marginRight: 6, color: 'var(--accent)' }}>►</span>}
                        {bus.busNumber}
                      </td>
                      <td>{bus.assignedRoute?.routeName || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                      <td>{bus.assignedDriver?.name || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                      <td>
                        {bus.isOnTrip
                          ? <span className="badge badge-success">🟢 On Trip</span>
                          : bus.status === 'maintenance'
                            ? <span className="badge badge-warning">🔧 Maintenance</span>
                            : bus.assignedRouteId
                              ? <span className="badge badge-default">⚪ Idle (Route Assigned)</span>
                              : <span className="badge badge-default" style={{ opacity: 0.6 }}>⚪ Idle (No Route)</span>}
                      </td>
                      <td style={{ fontFamily: 'JetBrains Mono,monospace' }}>{bus.lastLocation?.speed || 0} km/h</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>{bus.lastLocation?.timestamp ? new Date(bus.lastLocation.timestamp).toLocaleTimeString() : '—'}</td>
                    </tr>
                  ))}
                  {buses.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>No buses yet. Run the seed script!</td></tr>}
                </tbody>
              </table></div>
            </div>
          </>
        )}

        {/* ── BUSES TAB ── */}
        {activeTab === 'buses' && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>All Buses ({buses.length})</div>
              <button className="btn btn-primary btn-sm" onClick={() => setShowAddBus(true)}>+ Add Bus</button>
            </div>
            <div className="table-wrapper"><table>
              <thead><tr><th>Bus #</th><th>Registration</th><th>Model</th><th>Capacity</th><th>Route</th><th>Driver</th><th>Status</th><th>View on Map</th></tr></thead>
              <tbody>
                {buses.map(bus => (
                  <tr key={bus.id}>
                    <td style={{ fontWeight: 600 }}>{bus.busNumber}</td>
                    <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 13 }}>{bus.registrationNumber}</td>
                    <td style={{ fontSize: 13 }}>{bus.model || '—'}</td>
                    <td>{bus.currentOccupancy || 0}/{bus.capacity}</td>
                    <td>{bus.assignedRoute?.routeName || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                    <td>{bus.assignedDriver?.name || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                    <td>
                      {bus.isOnTrip
                        ? <span className="badge badge-success">🟢 In Transit</span>
                        : bus.status === 'maintenance'
                          ? <span className="badge badge-warning">🔧 Maintenance</span>
                          : bus.status === 'inactive'
                            ? <span className="badge badge-default" style={{ opacity: 0.5 }}>Inactive</span>
                            : bus.assignedRouteId
                              ? <span className="badge badge-info">✅ Active (Idle)</span>
                              : <span className="badge badge-default" style={{ opacity: 0.6 }}>No Route</span>}
                    </td>
                    <td>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => focusBusOnMap(bus)}
                        title="Focus this bus on overview map"
                      >🗺️ Focus</button>
                    </td>
                  </tr>
                ))}
                {buses.length === 0 && <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>No buses. Run seed or click + Add Bus.</td></tr>}
              </tbody>
            </table></div>
          </div>
        )}

        {/* ── ROUTES TAB ── */}
        {activeTab === 'routes' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 12 }}>
              <button className="btn btn-primary btn-sm" onClick={() => setShowAddRoute(true)}>+ Add Route</button>
            </div>

            {/* Route Map Modal */}
            {viewRouteMap && (
              <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
                <div className="card" style={{ width: 860, maxWidth: '97vw', maxHeight: '90vh', overflowY: 'auto' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 18 }}>🗺️ {viewRouteMap.routeName}</div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {viewRouteMap.routeNumber} · {viewRouteMap.startTime}–{viewRouteMap.endTime} · {parseStops(viewRouteMap.stops).length} stops · {viewRouteMap.totalDistance || '?'} km
                      </div>
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={() => setViewRouteMap(null)}>✕ Close</button>
                  </div>
                  <LiveMap
                    stops={parseStops(viewRouteMap.stops)}
                    allRoutes={[viewRouteMap]}
                    buses={buses.filter(b => String(b.assignedRouteId) === String(viewRouteMap.id))}
                    height="460px"
                    showUserLocation={false}
                    defaultLayer="Street 🗺️"
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 14 }}>
                    {[...parseStops(viewRouteMap.stops)].sort((a,b)=>(a.order||0)-(b.order||0)).map((stop, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--bg-hover)', borderRadius: 7, padding: '5px 12px', fontSize: 13 }}>
                        <span style={{ width: 20, height: 20, borderRadius: '50%', background: viewRouteMap.color || '#3b82f6', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>{stop.order}</span>
                        <span style={{ fontWeight: 500 }}>{stop.name}</span>
                        {stop.scheduledArrival && <span style={{ color: 'var(--accent)', fontFamily: 'monospace', fontSize: 12 }}>{stop.scheduledArrival}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Route list — no embedded maps */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {routes.map(r => (
                <div key={r.id} className="card" style={{ borderLeft: `4px solid ${r.color || '#3b82f6'}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                        <span style={{ width: 12, height: 12, borderRadius: '50%', background: r.color || '#3b82f6', flexShrink: 0 }}/>
                        <span style={{ fontWeight: 700, fontSize: 15 }}>{r.routeName}</span>
                        <span className={`badge ${r.isActive ? 'badge-success' : 'badge-default'}`} style={{ fontSize: 11 }}>{r.isActive ? 'Active' : 'Inactive'}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginLeft: 22, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                        <span>🔢 {r.routeNumber}</span>
                        <span>🕐 {r.startTime} – {r.endTime}</span>
                        <span>📍 {parseStops(r.stops).length} stops</span>
                        <span>📏 {r.totalDistance || '?'} km</span>
                        <span>⏱ ~{r.estimatedDuration || '?'} min</span>
                        <span>📅 {(Array.isArray(r.daysOfOperation) ? r.daysOfOperation : JSON.parse(r.daysOfOperation || '[]')).join(', ')}</span>
                      </div>
                      <div style={{ marginLeft: 22, marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {[...parseStops(r.stops)].sort((a,b)=>(a.order||0)-(b.order||0)).map((stop, i, arr) => (
                          <React.Fragment key={i}>
                            <span style={{ background: 'var(--bg-hover)', borderRadius: 5, padding: '2px 8px', fontSize: 11, color: 'var(--text-primary)' }}>{stop.name}</span>
                            {i < arr.length - 1 && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>}
                          </React.Fragment>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginLeft: 12 }}>
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => setViewRouteMap(r)}
                      >🗺️ View on Map</button>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
                        {buses.filter(b => String(b.assignedRouteId) === String(r.id)).length} bus(es)
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {routes.length === 0 && (
              <div className="card" style={{ textAlign: 'center', padding: 48 }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>🗺️</div>
                <div style={{ fontWeight: 600, fontSize: 18 }}>No routes yet</div>
                <div style={{ color: 'var(--text-secondary)', marginTop: 6, marginBottom: 20 }}>Run the seed script or create your first route.</div>
                <button className="btn btn-primary" onClick={() => setShowAddRoute(true)}>+ Add First Route</button>
              </div>
            )}
          </>
        )}

        {/* ── DRIVERS TAB ── */}
        {activeTab === 'drivers' && (
          <div className="card">
            <DriverAssignment />
          </div>
        )}

        {/* ── USERS TAB ── */}
        {activeTab === 'users' && (
          <div className="card">
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16 }}>All Users ({users.length})</div>
            <div className="table-wrapper"><table>
              <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Student ID / License</th><th>Route / Bus</th><th>Active</th><th>Action</th></tr></thead>
              <tbody>
                {users.map(u => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 500 }}>{u.name}</td>
                    <td style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{u.email}</td>
                    <td><span className={`badge ${u.role === 'admin' ? 'badge-danger' : u.role === 'driver' ? 'badge-warning' : 'badge-info'}`}>{u.role}</span></td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'monospace' }}>{u.studentId || u.licenseNumber || '—'}</td>
                    <td style={{ fontSize: 13 }}>{u.enrolledRoute?.routeName || u.assignedBus?.busNumber || '—'}</td>
                    <td><span className={`badge ${u.isActive ? 'badge-success' : 'badge-default'}`}>{u.isActive ? 'Active' : 'Inactive'}</span></td>
                    <td><button className="btn btn-ghost btn-sm" onClick={() => handleToggleUser(u.id)}>{u.isActive ? 'Deactivate' : 'Activate'}</button></td>
                  </tr>
                ))}
                {users.length === 0 && <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>No users. Run the seed script.</td></tr>}
              </tbody>
            </table></div>
          </div>
        )}

        {/* ── COMMUNICATIONS TAB ── */}
        {activeTab === 'communications' && (
          <CommunicationCenter
            role="admin"
            routes={routes}
            buses={buses}
            users={users}
            inline
          />
        )}

        {/* Modals */}
        {showNotif    && <NotifModal routes={routes} buses={buses} users={users} onClose={() => setShowNotif(false)} />}
        {showAddBus   && <AddBusModal routes={routes} drivers={drivers} onClose={() => setShowAddBus(false)} onSaved={loadData} />}
        {showAddRoute && <AddRouteModal onClose={() => setShowAddRoute(false)} onSaved={loadData} />}
      </main>
    </div>
  );
};

export default AdminDashboard;
