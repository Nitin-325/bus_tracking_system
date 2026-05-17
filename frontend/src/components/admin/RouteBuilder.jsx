/**
 * RouteBuilder.jsx — Build routes from verified DB stops
 *
 * Replaces the old "click map → prompt for name → save inline lat/lng" approach.
 * Now: admin picks from the list of DB-verified stops; lat/lng is never duplicated.
 *
 * Usage inside AdminDashboard:
 *   import RouteBuilder from './RouteBuilder';
 *   <RouteBuilder onSaved={refreshRoutes} />
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  MapContainer, TileLayer, Marker, Popup, Polyline, useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import axios from 'axios';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const API           = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';
const DEFAULT_CENTER = [21.0083, 75.5291];

const numberedIcon = (n, color = '#2563eb') => L.divIcon({
  className: '',
  html: `<div style="
    background:${color};color:#fff;width:26px;height:26px;border-radius:50%;
    display:flex;align-items:center;justify-content:center;
    font-size:12px;font-weight:700;border:2px solid #fff;
    box-shadow:0 2px 6px rgba(0,0,0,0.3);">${n}</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

export default function RouteBuilder({ onSaved }) {
  const [allStops, setAllStops]   = useState([]);   // DB stops
  const [routeStops, setRouteStops] = useState([]); // selected ordered stops (by ref)
  const [form, setForm]           = useState({
    routeNumber: '', routeName: '', description: '',
    startTime: '07:30', endTime: '09:00',
    daysOfOperation: ['Mon','Tue','Wed','Thu','Fri'],
  });
  const [saving, setSaving]       = useState(false);
  const [toast, setToast]         = useState(null);
  const [search, setSearch]       = useState('');

  useEffect(() => {
    axios.get(`${API}/stops?verified=true`)
      .then(r => setAllStops(r.data.data.stops || []))
      .catch(() => showToast('error', 'Could not load stops. Make sure you have saved stops first.'));
  }, []);

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const addStop = (stop) => {
    if (routeStops.find(s => s.stopId === stop.id)) {
      showToast('info', `"${stop.name}" is already in the route.`);
      return;
    }
    setRouteStops(prev => [...prev, {
      stopId:           stop.id,
      order:            prev.length + 1,
      name:             stop.name,
      latitude:         parseFloat(stop.latitude),
      longitude:        parseFloat(stop.longitude),
      scheduledArrival: '',
      geofenceRadius:   stop.geofenceRadius || 150,
    }]);
  };

  const removeStop = (idx) => {
    setRouteStops(prev =>
      prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, order: i + 1 }))
    );
  };

  const moveStop = (idx, dir) => {
    setRouteStops(prev => {
      const arr = [...prev];
      const swap = idx + dir;
      if (swap < 0 || swap >= arr.length) return arr;
      [arr[idx], arr[swap]] = [arr[swap], arr[idx]];
      return arr.map((s, i) => ({ ...s, order: i + 1 }));
    });
  };

  const handleSave = async () => {
    if (!form.routeNumber || !form.routeName) {
      showToast('error', 'Route number and name are required.'); return;
    }
    if (routeStops.length < 2) {
      showToast('error', 'Add at least 2 stops to the route.'); return;
    }

    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      // Send stopId references only — backend resolves lat/lng from DB
      const stops = routeStops.map(s => ({
        stopId:           s.stopId,
        order:            s.order,
        scheduledArrival: s.scheduledArrival || null,
        geofenceRadius:   s.geofenceRadius,
      }));
      await axios.post(`${API}/routes`, { ...form, stops }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      showToast('success', `✅ Route "${form.routeName}" created!`);
      setRouteStops([]);
      setForm({ routeNumber:'', routeName:'', description:'', startTime:'07:30', endTime:'09:00', daysOfOperation:['Mon','Tue','Wed','Thu','Fri'] });
      if (onSaved) onSaved();
    } catch (e) {
      showToast('error', e.response?.data?.message || 'Failed to save route.');
    } finally {
      setSaving(false);
    }
  };

  const filteredStops = allStops.filter(s =>
    s.name.toLowerCase().includes(search.toLowerCase())
  );

  const polylinePoints = routeStops.map(s => [s.latitude, s.longitude]);

  return (
    <div style={S.root}>
      {toast && <div style={{ ...S.toast, ...S.toastColors[toast.type] }}>{toast.msg}</div>}

      <div style={S.layout}>
        {/* Left: stop picker + form */}
        <aside style={S.sidebar}>
          <h3 style={S.h3}>🗺️ Build Route</h3>

          {allStops.length === 0 && (
            <div style={S.warning}>
              ⚠️ No verified stops found. Go to <strong>Stop Manager</strong> and add stops by clicking the map first.
            </div>
          )}

          {/* Route meta */}
          <div style={S.section}>
            <label style={S.label}>Route Number *</label>
            <input style={S.input} value={form.routeNumber} onChange={e => setForm(p=>({...p,routeNumber:e.target.value}))} placeholder="JLG-07" />
            <label style={S.label}>Route Name *</label>
            <input style={S.input} value={form.routeName} onChange={e => setForm(p=>({...p,routeName:e.target.value}))} placeholder="Bambhori – CBS – Jalgaon" />
            <div style={S.row}>
              <div style={{flex:1}}>
                <label style={S.label}>Start Time</label>
                <input style={S.input} type="time" value={form.startTime} onChange={e=>setForm(p=>({...p,startTime:e.target.value}))} />
              </div>
              <div style={{flex:1}}>
                <label style={S.label}>End Time</label>
                <input style={S.input} type="time" value={form.endTime} onChange={e=>setForm(p=>({...p,endTime:e.target.value}))} />
              </div>
            </div>
          </div>

          {/* Stop picker */}
          <div style={S.section}>
            <label style={S.label}>Add Stops (from DB) — {routeStops.length} selected</label>
            <input
              style={S.input} placeholder="Search stops…"
              value={search} onChange={e => setSearch(e.target.value)}
            />
            <div style={S.stopPicker}>
              {filteredStops.map(stop => {
                const inRoute = routeStops.find(r => r.stopId === stop.id);
                return (
                  <div key={stop.id} style={{ ...S.stopChip, ...(inRoute ? S.stopChipActive : {}) }}
                    onClick={() => !inRoute && addStop(stop)}>
                    <span>{stop.name}</span>
                    {inRoute
                      ? <span style={{ color: '#16a34a', fontWeight: 700 }}>#{inRoute.order} ✓</span>
                      : <span style={S.addBtn}>+ Add</span>}
                  </div>
                );
              })}
              {filteredStops.length === 0 && (
                <div style={{fontSize:12,color:'#94a3b8',padding:8}}>No stops match.</div>
              )}
            </div>
          </div>

          {/* Route stop order */}
          {routeStops.length > 0 && (
            <div style={S.section}>
              <label style={S.label}>Route Order</label>
              {routeStops.map((s, i) => (
                <div key={s.stopId} style={S.routeStop}>
                  <span style={S.orderBadge}>{i + 1}</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:13,fontWeight:600}}>{s.name}</div>
                    <input
                      style={{...S.input, marginBottom:0, padding:'3px 8px', fontSize:12, width:'100%'}}
                      type="time"
                      value={s.scheduledArrival}
                      onChange={e => setRouteStops(prev =>
                        prev.map((rs, j) => j === i ? {...rs, scheduledArrival: e.target.value} : rs)
                      )}
                      placeholder="Arrival time"
                    />
                  </div>
                  <div style={{display:'flex',gap:2}}>
                    <button style={S.iconBtn} onClick={() => moveStop(i, -1)} disabled={i===0}>↑</button>
                    <button style={S.iconBtn} onClick={() => moveStop(i, 1)} disabled={i===routeStops.length-1}>↓</button>
                    <button style={{...S.iconBtn, color:'#ef4444'}} onClick={() => removeStop(i)}>✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <button style={S.btnSave} onClick={handleSave} disabled={saving}>
            {saving ? 'Saving…' : '✅ Create Route'}
          </button>
        </aside>

        {/* Right: map preview */}
        <div style={{flex:1, minHeight:400}}>
          <MapContainer center={DEFAULT_CENTER} zoom={13} style={{width:'100%',height:'100%'}}>
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='© OpenStreetMap'
            />
            {/* All DB stops as small grey dots */}
            {allStops.map(stop => (
              <Marker
                key={stop.id}
                position={[parseFloat(stop.latitude), parseFloat(stop.longitude)]}
                icon={L.divIcon({
                  className: '',
                  html: `<div style="width:10px;height:10px;background:#94a3b8;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.3)"></div>`,
                  iconSize:[10,10], iconAnchor:[5,5],
                })}
              >
                <Popup>{stop.name}<br /><span style={{fontSize:11,fontFamily:'monospace'}}>{parseFloat(stop.latitude).toFixed(5)}, {parseFloat(stop.longitude).toFixed(5)}</span></Popup>
              </Marker>
            ))}
            {/* Selected route stops as numbered markers */}
            {routeStops.map((s, i) => (
              <Marker
                key={s.stopId}
                position={[s.latitude, s.longitude]}
                icon={numberedIcon(i + 1)}
              >
                <Popup><strong>#{i+1} {s.name}</strong></Popup>
              </Marker>
            ))}
            {/* Route polyline */}
            {polylinePoints.length >= 2 && (
              <Polyline positions={polylinePoints} pathOptions={{ color: '#2563eb', weight: 4, opacity: 0.8 }} />
            )}
          </MapContainer>
        </div>
      </div>
    </div>
  );
}

const S = {
  root: { fontFamily:"'Segoe UI',system-ui,sans-serif", position:'relative', height:'100%', display:'flex', flexDirection:'column' },
  layout: { display:'flex', flex:1, overflow:'hidden' },
  sidebar: { width:340, overflowY:'auto', background:'#fff', borderRight:'1px solid #e2e8f0', padding:'14px 12px', display:'flex', flexDirection:'column', gap:2 },
  h3: { margin:'0 0 8px', fontSize:16, fontWeight:700, color:'#1e293b' },
  warning: { background:'#fef9c3', border:'1px solid #fde68a', borderRadius:6, padding:'8px 10px', fontSize:12, color:'#92400e', marginBottom:10 },
  section: { marginBottom:12 },
  label: { display:'block', fontSize:12, fontWeight:600, color:'#374151', marginBottom:4 },
  input: { width:'100%', boxSizing:'border-box', padding:'7px 10px', fontSize:13, border:'1px solid #d1d5db', borderRadius:6, outline:'none', marginBottom:8, background:'#f9fafb' },
  row: { display:'flex', gap:8 },
  stopPicker: { maxHeight:200, overflowY:'auto', border:'1px solid #e2e8f0', borderRadius:6, padding:4, display:'flex', flexDirection:'column', gap:3 },
  stopChip: { display:'flex', justifyContent:'space-between', alignItems:'center', padding:'6px 10px', borderRadius:5, fontSize:13, cursor:'pointer', background:'#f8fafc', border:'1px solid #e2e8f0', transition:'background 0.12s' },
  stopChipActive: { background:'#dcfce7', borderColor:'#86efac', cursor:'default' },
  addBtn: { fontSize:11, color:'#2563eb', fontWeight:600 },
  routeStop: { display:'flex', alignItems:'flex-start', gap:8, padding:'6px 8px', background:'#f8fafc', borderRadius:6, border:'1px solid #e2e8f0', marginBottom:4 },
  orderBadge: { background:'#2563eb', color:'#fff', borderRadius:'50%', width:22, height:22, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700, flexShrink:0, marginTop:2 },
  iconBtn: { background:'transparent', border:'none', cursor:'pointer', fontSize:14, padding:'2px 5px', color:'#374151' },
  btnSave: { padding:'10px 16px', background:'#16a34a', color:'#fff', border:'none', borderRadius:7, fontWeight:700, fontSize:14, cursor:'pointer', width:'100%', marginTop:4 },
  toast: { position:'fixed', top:16, right:16, zIndex:9999, padding:'12px 18px', borderRadius:8, fontSize:13, fontWeight:600, boxShadow:'0 4px 20px rgba(0,0,0,0.15)', maxWidth:340 },
  toastColors: {
    success: { background:'#dcfce7', color:'#15803d', border:'1px solid #86efac' },
    error:   { background:'#fee2e2', color:'#b91c1c', border:'1px solid #fca5a5' },
    info:    { background:'#dbeafe', color:'#1d4ed8', border:'1px solid #93c5fd' },
  },
};
