/**
 * DriverAssignment.jsx
 * Admin panel section for assigning drivers to buses (manual + auto-assign).
 */
import React, { useEffect, useState, useCallback } from 'react';
import { busAPI, adminAPI } from '../../services/api';
import toast from 'react-hot-toast';

// ── Mini components ─────────────────────────────────────────────────────────

const Badge = ({ label, color }) => (
  <span style={{
    background: `${color}22`, color, border: `1px solid ${color}44`,
    borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 600,
  }}>{label}</span>
);

const StatusBadge = ({ status, isOnTrip }) => {
  if (isOnTrip) return <Badge label="On Trip" color="#f59e0b" />;
  const map = { active:'#22c55e', inactive:'#6b7280', maintenance:'#ef4444', in_transit:'#f59e0b', paused:'#f59e0b' };
  return <Badge label={status} color={map[status] || '#6b7280'} />;
};

// ── DriverAssignment ────────────────────────────────────────────────────────

const DriverAssignment = () => {
  const [buses,    setBuses]    = useState([]);
  const [drivers,  setDrivers]  = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [saving,   setSaving]   = useState({});     // { busId: bool }
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [filter,   setFilter]   = useState('all');  // 'all' | 'assigned' | 'unassigned'
  const [search,   setSearch]   = useState('');

  const loadData = useCallback(async () => {
    try {
      const [busRes, driverRes] = await Promise.all([
        busAPI.getAll(),
        adminAPI.getUsers({ role: 'driver', limit: 200 }),
      ]);
      setBuses(busRes.data.data.buses);
      setDrivers(driverRes.data.data.users);
    } catch (err) {
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // ── Assign a specific driver to a bus ─────────────────────────────────────
  const assignDriver = async (busId, driverId) => {
    setSaving(s => ({ ...s, [busId]: true }));
    try {
      await busAPI.assignDriver(busId, driverId || null);
      toast.success(driverId ? 'Driver assigned!' : 'Driver unassigned');
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to assign driver');
    } finally {
      setSaving(s => ({ ...s, [busId]: false }));
    }
  };

  // ── Auto-assign free drivers to unassigned buses ───────────────────────────
  const autoAssign = async () => {
    setAutoAssigning(true);
    try {
      const { data } = await busAPI.autoAssign();
      const { assignments, unassignedBusesLeft, freeDriversLeft } = data.data;
      if (assignments.length === 0) {
        toast('No matching unassigned buses/drivers found.', { icon: 'ℹ️' });
      } else {
        toast.success(`✅ Auto-assigned ${assignments.length} driver(s)!`);
      }
      if (unassignedBusesLeft > 0) toast(`${unassignedBusesLeft} bus(es) still unassigned (no free drivers).`, { icon: '🚌' });
      if (freeDriversLeft > 0) toast(`${freeDriversLeft} driver(s) still unassigned (no buses left).`, { icon: '👤' });
      await loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Auto-assign failed');
    } finally {
      setAutoAssigning(false);
    }
  };

  // ── Activate an inactive driver ───────────────────────────────────────────
  const activateDriver = async (driverId) => {
    try {
      await adminAPI.toggleUserStatus(driverId);
      toast.success('Driver activated!');
      await loadData();
    } catch (err) {
      toast.error('Failed to activate driver');
    }
  };

  // ── Derived lists ─────────────────────────────────────────────────────────
  const assignedDriverIds = new Set(buses.map(b => b.assignedDriverId).filter(Boolean));

  const filteredBuses = buses.filter(b => {
    const q = search.toLowerCase();
    const matchSearch = !q || b.busNumber.toLowerCase().includes(q)
      || b.assignedDriver?.name?.toLowerCase().includes(q)
      || b.assignedRoute?.routeName?.toLowerCase().includes(q);
    const matchFilter = filter === 'all'
      || (filter === 'assigned'   && b.assignedDriverId)
      || (filter === 'unassigned' && !b.assignedDriverId);
    return matchSearch && matchFilter;
  });

  const unassignedBusCount    = buses.filter(b => !b.assignedDriverId).length;
  const activeUnassignedDrivers   = drivers.filter(d => !assignedDriverIds.has(d.id) && d.isActive !== false);
  const inactiveDrivers           = drivers.filter(d => d.isActive === false);
  const unassignedDriverCount = activeUnassignedDrivers.length;

  // ─────────────────────────────────────────────────────────────────────────
  if (loading) return (
    <div style={{ textAlign:'center', padding:40 }}>
      <div className="spinner"/>
    </div>
  );

  return (
    <div>
      {/* ── Summary + Actions ── */}
      <div style={{ display:'flex', flexWrap:'wrap', gap:12, alignItems:'center', marginBottom:20 }}>
        <div style={{ flex:1, minWidth:220 }}>
          <div style={{ fontWeight:700, fontSize:17, color:'#fff' }}>🚌 Driver Assignment</div>
          <div style={{ fontSize:13, color:'rgba(255,255,255,0.45)', marginTop:2 }}>
            {unassignedBusCount} bus(es) unassigned · {unassignedDriverCount} driver(s) free
          </div>
        </div>

        <button
          onClick={autoAssign}
          disabled={autoAssigning || (unassignedBusCount === 0 && unassignedDriverCount === 0)}
          style={{
            background: autoAssigning ? 'rgba(255,255,255,0.07)' : 'linear-gradient(135deg,#6366f1,#4f46e5)',
            border:'none', borderRadius:10, color:'#fff', fontWeight:700,
            padding:'10px 18px', cursor:'pointer', fontSize:14, display:'flex', alignItems:'center', gap:8,
            opacity: (autoAssigning || (unassignedBusCount === 0)) ? 0.6 : 1,
          }}
        >
          {autoAssigning ? '⏳ Assigning…' : '⚡ Auto-Assign Drivers'}
        </button>

        <button onClick={loadData} style={{ background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.1)', borderRadius:10, color:'rgba(255,255,255,0.6)', padding:'10px 14px', cursor:'pointer', fontSize:14 }}>
          🔄 Refresh
        </button>
      </div>

      {/* ── Filters ── */}
      <div style={{ display:'flex', gap:10, marginBottom:16, flexWrap:'wrap' }}>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search bus, driver, route…"
          className="form-input"
          style={{ flex:1, minWidth:200, padding:'8px 14px', fontSize:13 }}
        />
        {['all', 'assigned', 'unassigned'].map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            style={{
              background: filter === f ? 'rgba(99,102,241,0.3)' : 'rgba(255,255,255,0.05)',
              border: `1px solid ${filter === f ? 'rgba(99,102,241,0.6)' : 'rgba(255,255,255,0.1)'}`,
              borderRadius:8, color: filter === f ? '#a5b4fc' : 'rgba(255,255,255,0.5)',
              padding:'8px 14px', cursor:'pointer', fontSize:13, fontWeight: filter === f ? 700 : 400,
              textTransform:'capitalize',
            }}
          >
            {f}
          </button>
        ))}
      </div>

      {/* ── Bus Table ── */}
      <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
        {filteredBuses.length === 0 && (
          <div style={{ textAlign:'center', padding:32, color:'rgba(255,255,255,0.35)', fontSize:14 }}>
            No buses match the filter.
          </div>
        )}

        {filteredBuses.map(bus => {
          const freeDrivers = drivers.filter(d => !assignedDriverIds.has(d.id) || d.id === bus.assignedDriverId);
          return (
            <div key={bus.id} style={{
              background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.07)',
              borderRadius:12, padding:'14px 18px',
              display:'grid', gridTemplateColumns:'1fr 1fr 1.5fr auto', gap:16, alignItems:'center',
            }}>
              {/* Bus info */}
              <div>
                <div style={{ fontWeight:700, fontSize:15, color:'#fff' }}>{bus.busNumber}</div>
                <div style={{ fontSize:12, color:'rgba(255,255,255,0.4)', marginTop:2 }}>
                  {bus.assignedRoute?.routeName || 'No route'} · Cap {bus.capacity}
                </div>
              </div>

              {/* Status */}
              <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
                <StatusBadge status={bus.status} isOnTrip={bus.isOnTrip} />
                {bus.isOnTrip && (
                  <span style={{ fontSize:11, color:'rgba(245,158,11,0.7)' }}>Cannot reassign mid-trip</span>
                )}
              </div>

              {/* Driver selector */}
              <div>
                {bus.isOnTrip ? (
                  <div style={{ fontSize:13, color:'rgba(255,255,255,0.5)' }}>
                    🚀 {bus.assignedDriver?.name || 'No driver'} (on trip)
                  </div>
                ) : (
                  <select
                    className="form-input form-select"
                    value={bus.assignedDriverId || ''}
                    onChange={e => assignDriver(bus.id, e.target.value || null)}
                    disabled={saving[bus.id]}
                    style={{ width:'100%', padding:'7px 10px', fontSize:13 }}
                  >
                    <option value="">— Unassigned —</option>
                    {freeDrivers.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}{d.id === bus.assignedDriverId ? ' (current)' : ''}
                        {assignedDriverIds.has(d.id) && d.id !== bus.assignedDriverId ? ' (busy)' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Save indicator */}
              <div style={{ fontSize:13, color:'rgba(255,255,255,0.4)', minWidth:60, textAlign:'right' }}>
                {saving[bus.id] ? '⏳ Saving…' : bus.assignedDriverId ? '✅ Assigned' : '⚠️ Open'}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Free (Active) Drivers List ── */}
      {activeUnassignedDrivers.length > 0 && (
        <div style={{ marginTop:24, background:'rgba(255,255,255,0.02)', border:'1px solid rgba(255,255,255,0.06)', borderRadius:12, padding:'16px 18px' }}>
          <div style={{ fontWeight:600, fontSize:14, color:'rgba(255,255,255,0.6)', marginBottom:10 }}>
            👤 Unassigned Active Drivers ({activeUnassignedDrivers.length})
          </div>
          <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
            {activeUnassignedDrivers.map(d => (
              <div key={d.id} style={{
                background:'rgba(34,197,94,0.06)', border:'1px solid rgba(34,197,94,0.15)',
                borderRadius:8, padding:'6px 12px', fontSize:13, color:'rgba(255,255,255,0.65)',
              }}>
                {d.name} <span style={{ color:'rgba(255,255,255,0.3)', fontSize:11 }}>{d.email}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Inactive Drivers — with Activate button ── */}
      {inactiveDrivers.length > 0 && (
        <div style={{ marginTop:16, background:'rgba(239,68,68,0.03)', border:'1px solid rgba(239,68,68,0.12)', borderRadius:12, padding:'16px 18px' }}>
          <div style={{ fontWeight:600, fontSize:14, color:'rgba(239,68,68,0.7)', marginBottom:10 }}>
            🚫 Inactive Drivers ({inactiveDrivers.length}) — Cannot be assigned until activated
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
            {inactiveDrivers.map(d => (
              <div key={d.id} style={{
                display:'flex', alignItems:'center', justifyContent:'space-between',
                background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.06)',
                borderRadius:8, padding:'8px 12px',
              }}>
                <div>
                  <span style={{ fontSize:13, color:'rgba(255,255,255,0.5)' }}>{d.name}</span>
                  <span style={{ color:'rgba(255,255,255,0.25)', fontSize:11, marginLeft:8 }}>{d.email}</span>
                </div>
                <button
                  onClick={() => activateDriver(d.id)}
                  style={{
                    background:'linear-gradient(135deg,#22c55e,#16a34a)',
                    border:'none', borderRadius:8, color:'#fff', fontWeight:600,
                    padding:'6px 14px', cursor:'pointer', fontSize:12,
                  }}
                >
                  ✅ Activate Driver
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default DriverAssignment;
