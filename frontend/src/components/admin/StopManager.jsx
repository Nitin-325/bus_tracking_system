/**
 * StopManager.jsx — Map-First Bus Stop Management
 *
 * HOW IT WORKS (No hardcoded arrays, no text-only geocoding):
 *  1. Admin clicks anywhere on the Leaflet map → marker drops at exact lat/lng
 *  2. Admin types a display name and optionally adjusts geofenceRadius
 *  3. Marker is draggable — admin fine-tunes position before saving
 *  4. On Save → POST /api/stops with verified lat/lng; DB is the single source of truth
 *  5. All existing stops are fetched from DB and rendered as green markers
 *
 * Search bar uses Nominatim to PAN the map only — it never saves geocoded coords
 * directly. Admin must always confirm the pin position before saving.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MapContainer, TileLayer, Marker, Popup, Circle, useMapEvents, useMap,
} from 'react-leaflet';
import L from 'leaflet';
import axios from 'axios';

// ── Fix Leaflet default icon in webpack/vite ──────────────────────────────────
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const API = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

// SSBT Bambhori — default map center (NH6, correct position)
const DEFAULT_CENTER = [21.0083, 75.5291];
const DEFAULT_ZOOM   = 14;

// ── Custom marker icons ───────────────────────────────────────────────────────
const makeIcon = (color) => new L.Icon({
  iconUrl: `https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-${color}.png`,
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41], iconAnchor: [12, 41], popupAnchor: [1, -34],
});

const ICONS = {
  pending:  makeIcon('red'),
  verified: makeIcon('green'),
  editing:  makeIcon('orange'),
};

// ── Sub-components ─────────────────────────────────────────────────────────────

/** Drops a new pin wherever the user clicks. Only active when pickMode=true */
function MapClickHandler({ pickMode, onMapClick }) {
  useMapEvents({
    click: (e) => {
      if (pickMode) onMapClick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

/** Programmatically fly the map to a coordinate */
function FlyTo({ target }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo(target, 18, { duration: 1.2 });
  }, [target, map]);
  return null;
}

/** A draggable red marker for the pending (unsaved) stop */
function PendingMarker({ position, onDragEnd }) {
  const ref = useRef(null);
  const handleDragEnd = useCallback(() => {
    if (ref.current) {
      const { lat, lng } = ref.current.getLatLng();
      onDragEnd(lat, lng);
    }
  }, [onDragEnd]);

  return (
    <Marker
      draggable
      position={position}
      ref={ref}
      icon={ICONS.pending}
      eventHandlers={{ dragend: handleDragEnd }}
    >
      <Popup>
        <strong>📍 New Stop (unsaved)</strong><br />
        Drag to fine-tune position<br />
        <span style={{ fontSize: 11, color: '#666' }}>
          {position[0].toFixed(6)}, {position[1].toFixed(6)}
        </span>
      </Popup>
    </Marker>
  );
}

// ── Main Component ─────────────────────────────────────────────────────────────
export default function StopManager() {
  // Map interaction
  const [pickMode, setPickMode]       = useState(false);
  const [flyTarget, setFlyTarget]     = useState(null);

  // Pending stop (placed on map, not yet saved)
  const [pending, setPending]         = useState(null); // { lat, lng }
  const [stopName, setStopName]       = useState('');
  const [geofenceRadius, setGeofenceRadius] = useState(150);
  const [notes, setNotes]             = useState('');

  // Existing stops from DB
  const [stops, setStops]             = useState([]);

  // Editing existing stop (coord correction only)
  const [editingStop, setEditingStop] = useState(null);

  // Nominatim search — used for PANNING only, not saving coords
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching]     = useState(false);

  // UI state
  const [saving, setSaving]           = useState(false);
  const [toast, setToast]             = useState(null);

  // Load all stops from DB on mount
  useEffect(() => { fetchStops(); }, []);

  const fetchStops = async () => {
    try {
      const { data } = await axios.get(`${API}/stops`);
      setStops(data.data.stops || []);
    } catch (e) {
      showToast('error', 'Could not load stops from server.');
    }
  };

  const showToast = (type, msg) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4500);
  };

  // ── Map click: place / move pending pin ──────────────────────────────────────
  const handleMapClick = useCallback((lat, lng) => {
    if (editingStop) {
      // In edit mode: move the orange editing marker
      setPending({ lat, lng });
    } else {
      // Normal mode: drop new pending stop
      setPending({ lat, lng });
      setPickMode(false); // auto-exit pick mode after first click so user can see the form
    }
  }, [editingStop]);

  // ── Drag end: update pending coords ─────────────────────────────────────────
  const handleDragEnd = useCallback((lat, lng) => {
    setPending(prev => ({ ...prev, lat, lng }));
  }, []);

  // ── Nominatim search: PAN only, do NOT save result coords ───────────────────
  const handleSearch = async () => {
    if (!searchQuery.trim() || searching) return;
    setSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?` +
        `q=${encodeURIComponent(searchQuery + ', Maharashtra, India')}` +
        `&format=json&limit=1&countrycodes=in`,
        { headers: { 'Accept-Language': 'en' } }
      );
      const data = await res.json();
      if (!data.length) {
        showToast('error', 'Location not found. Try a broader search term, then click the exact spot.');
        return;
      }
      const { lat, lon } = data[0];
      // Only PAN the map — do NOT set pending or save these coordinates
      setFlyTarget([parseFloat(lat), parseFloat(lon)]);
      showToast('info', '🗺️ Map panned to search area. Now click the exact stop location to place a pin.');
    } catch {
      showToast('error', 'Search failed. Place a pin manually by clicking the map.');
    } finally {
      setSearching(false);
    }
  };

  // ── Save new stop ─────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!stopName.trim()) { showToast('error', 'Enter a stop name.'); return; }
    if (!pending) { showToast('error', 'Click the map to place a pin first.'); return; }

    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      await axios.post(`${API}/stops`, {
        name:           stopName.trim(),
        latitude:       pending.lat,
        longitude:      pending.lng,
        geocodeSource:  'manual',   // Always manual — admin placed it
        geofenceRadius: Number(geofenceRadius),
        notes:          notes || null,
      }, { headers: { Authorization: `Bearer ${token}` } });

      showToast('success', `✅ Stop "${stopName}" saved at (${pending.lat.toFixed(5)}, ${pending.lng.toFixed(5)})`);
      resetForm();
      fetchStops();
    } catch (e) {
      showToast('error', e.response?.data?.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  // ── Start editing existing stop coordinates ──────────────────────────────────
  const startEdit = (stop) => {
    setEditingStop(stop);
    setPending({ lat: parseFloat(stop.latitude), lng: parseFloat(stop.longitude) });
    setPickMode(true);
    setFlyTarget([parseFloat(stop.latitude), parseFloat(stop.longitude)]);
    showToast('info', `📍 Click the map or drag the orange marker to correct "${stop.name}"`);
  };

  // ── Save corrected coordinates ───────────────────────────────────────────────
  const handleUpdateCoords = async () => {
    if (!editingStop || !pending) return;
    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      await axios.patch(`${API}/stops/${editingStop.id}/coordinates`, {
        latitude:      pending.lat,
        longitude:     pending.lng,
        geocodeSource: 'manual',
      }, { headers: { Authorization: `Bearer ${token}` } });

      showToast('success', `✅ "${editingStop.name}" coordinates updated.`);
      resetForm();
      fetchStops();
    } catch (e) {
      showToast('error', e.response?.data?.message || 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  // ── Delete stop ──────────────────────────────────────────────────────────────
  const handleDelete = async (stop) => {
    if (!window.confirm(`Delete stop "${stop.name}"? Routes using it must be updated.`)) return;
    try {
      const token = localStorage.getItem('token');
      await axios.delete(`${API}/stops/${stop.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      showToast('success', `"${stop.name}" deleted.`);
      fetchStops();
    } catch (e) {
      showToast('error', e.response?.data?.message || 'Delete failed.');
    }
  };

  const resetForm = () => {
    setPending(null);
    setStopName('');
    setNotes('');
    setGeofenceRadius(150);
    setEditingStop(null);
    setPickMode(false);
    setSearchQuery('');
  };

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div style={styles.root}>

      {/* Toast notification */}
      {toast && (
        <div style={{ ...styles.toast, ...styles.toastColors[toast.type] }}>
          {toast.msg}
        </div>
      )}

      <div style={styles.layout}>

        {/* ── Left Panel: Controls ── */}
        <aside style={styles.sidebar}>
          <h2 style={styles.sidebarTitle}>🗺️ Stop Manager</h2>
          <p style={styles.sidebarSub}>
            All stops are placed by clicking on the map. No hardcoded coordinates.
          </p>

          {/* Search — pans map only */}
          <section style={styles.section}>
            <label style={styles.label}>🔍 Pan Map to Area</label>
            <div style={styles.row}>
              <input
                style={styles.input}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder="e.g. Bambhori, Jalgaon"
              />
              <button style={styles.btnSecondary} onClick={handleSearch} disabled={searching}>
                {searching ? '…' : 'Go'}
              </button>
            </div>
            <p style={styles.hint}>
              ⚠️ Search only pans the map. <strong>You must click the exact spot</strong> to place a pin.
            </p>
          </section>

          {/* Pick mode toggle */}
          <section style={styles.section}>
            <button
              style={pickMode ? styles.btnActive : styles.btnPrimary}
              onClick={() => { setPickMode(p => !p); if (editingStop) setEditingStop(null); }}
            >
              {pickMode ? '🟢 Picking… click the map' : '📍 Click Map to Place Stop'}
            </button>
            {pickMode && !editingStop && (
              <p style={{ ...styles.hint, color: '#16a34a', marginTop: 6 }}>
                Click anywhere on the map to drop a pin.
              </p>
            )}
          </section>

          {/* Pending stop form */}
          {pending && !editingStop && (
            <section style={styles.card}>
              <div style={styles.cardTitle}>📌 New Stop</div>

              <div style={{ marginBottom: 6, fontSize: 12, color: '#64748b', fontFamily: 'monospace' }}>
                📍 {pending.lat.toFixed(6)}, {pending.lng.toFixed(6)}
              </div>
              <p style={{ ...styles.hint, marginBottom: 8 }}>
                Drag the red marker to fine-tune the exact position.
              </p>

              <label style={styles.label}>Stop Name *</label>
              <input
                style={styles.input}
                value={stopName}
                onChange={e => setStopName(e.target.value)}
                placeholder="e.g. SSBT College Gate, Bambhori"
              />

              <label style={styles.label}>Geofence Radius (m)</label>
              <input
                style={styles.input}
                type="number"
                min={50} max={500}
                value={geofenceRadius}
                onChange={e => setGeofenceRadius(e.target.value)}
              />

              <label style={styles.label}>Notes (optional)</label>
              <textarea
                style={{ ...styles.input, resize: 'vertical', minHeight: 56 }}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="e.g. Use NH6 gate, not Girna bridge side"
              />

              <div style={styles.row}>
                <button style={styles.btnPrimary} onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving…' : '✅ Save Stop'}
                </button>
                <button style={styles.btnGhost} onClick={resetForm}>Cancel</button>
              </div>
            </section>
          )}

          {/* Edit mode form */}
          {editingStop && pending && (
            <section style={{ ...styles.card, borderColor: '#f59e0b' }}>
              <div style={styles.cardTitle}>✏️ Correcting: {editingStop.name}</div>
              <p style={styles.hint}>
                Click the map or drag the orange marker to the correct position.
              </p>
              <div style={{ marginBottom: 10, fontSize: 12, color: '#64748b', fontFamily: 'monospace' }}>
                New position: {pending.lat.toFixed(6)}, {pending.lng.toFixed(6)}
              </div>
              <div style={styles.row}>
                <button style={styles.btnPrimary} onClick={handleUpdateCoords} disabled={saving}>
                  {saving ? 'Saving…' : '✅ Update Coordinates'}
                </button>
                <button style={styles.btnGhost} onClick={resetForm}>Cancel</button>
              </div>
            </section>
          )}

          {/* Stops list */}
          <section style={styles.section}>
            <div style={styles.label}>📋 Saved Stops ({stops.length})</div>
            <div style={styles.stopList}>
              {stops.length === 0 && (
                <div style={styles.emptyMsg}>No stops saved yet. Place a pin on the map to get started.</div>
              )}
              {stops.map(stop => (
                <div key={stop.id} style={styles.stopItem}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ color: stop.isVerified ? '#16a34a' : '#f59e0b', fontSize: 14 }}>
                      {stop.isVerified ? '✅' : '⚠️'}
                    </span>
                    <div>
                      <div style={styles.stopName}>{stop.name}</div>
                      <div style={styles.stopCoords}>
                        {parseFloat(stop.latitude).toFixed(5)}, {parseFloat(stop.longitude).toFixed(5)}
                      </div>
                    </div>
                  </div>
                  <div style={styles.stopActions}>
                    <button
                      style={styles.btnTiny}
                      onClick={() => startEdit(stop)}
                      title="Correct coordinates"
                    >✏️</button>
                    <button
                      style={{ ...styles.btnTiny, color: '#ef4444' }}
                      onClick={() => handleDelete(stop)}
                      title="Delete stop"
                    >🗑️</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* ── Map ── */}
        <div style={styles.mapWrapper}>
          <MapContainer
            center={DEFAULT_CENTER}
            zoom={DEFAULT_ZOOM}
            style={{ width: '100%', height: '100%' }}
          >
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='© <a href="https://openstreetmap.org">OpenStreetMap</a>'
              maxZoom={19}
            />

            {/* Fly map to search result or editing stop */}
            {flyTarget && <FlyTo target={flyTarget} />}

            {/* Click handler — only active in pick mode */}
            <MapClickHandler pickMode={pickMode} onMapClick={handleMapClick} />

            {/* Pending (unsaved) marker — always draggable */}
            {pending && !editingStop && (
              <PendingMarker
                position={[pending.lat, pending.lng]}
                onDragEnd={handleDragEnd}
              />
            )}

            {/* Editing marker (orange) */}
            {editingStop && pending && (
              <Marker
                draggable
                position={[pending.lat, pending.lng]}
                icon={ICONS.editing}
                eventHandlers={{
                  dragend: (e) => {
                    const { lat, lng } = e.target.getLatLng();
                    setPending({ lat, lng });
                  },
                }}
              >
                <Popup>
                  Correcting: <strong>{editingStop.name}</strong><br />
                  Drag to exact location
                </Popup>
              </Marker>
            )}

            {/* All saved stops (green markers + geofence circles) */}
            {stops.map(stop => {
              const lat = parseFloat(stop.latitude);
              const lng = parseFloat(stop.longitude);
              const isBeingEdited = editingStop?.id === stop.id;
              if (isBeingEdited) return null; // show orange marker instead
              return (
                <React.Fragment key={stop.id}>
                  <Marker position={[lat, lng]} icon={ICONS.verified}>
                    <Popup>
                      <strong>{stop.name}</strong><br />
                      <span style={{ fontFamily: 'monospace', fontSize: 12 }}>
                        {lat.toFixed(6)}, {lng.toFixed(6)}
                      </span><br />
                      <span style={{ fontSize: 11, color: '#666' }}>
                        Geofence: {stop.geofenceRadius}m · Source: {stop.geocodeSource}
                      </span><br />
                      {stop.notes && <span style={{ fontSize: 11 }}>📝 {stop.notes}</span>}
                    </Popup>
                  </Marker>
                  <Circle
                    center={[lat, lng]}
                    radius={stop.geofenceRadius || 150}
                    pathOptions={{ color: '#16a34a', fillColor: '#16a34a', fillOpacity: 0.08, weight: 1 }}
                  />
                </React.Fragment>
              );
            })}
          </MapContainer>

          {/* Map overlay hint */}
          {pickMode && (
            <div style={styles.mapHint}>
              {editingStop
                ? `✏️ Click to move "${editingStop.name}" or drag the orange marker`
                : '📍 Click the exact stop location on the map'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const styles = {
  root: {
    position: 'relative',
    fontFamily: "'Segoe UI', system-ui, sans-serif",
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    background: '#f1f5f9',
  },
  layout: {
    display: 'flex',
    flex: 1,
    overflow: 'hidden',
  },
  sidebar: {
    width: 340,
    minWidth: 300,
    maxWidth: 360,
    overflowY: 'auto',
    background: '#ffffff',
    borderRight: '1px solid #e2e8f0',
    padding: '16px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  sidebarTitle: { margin: '0 0 4px', fontSize: 18, fontWeight: 700, color: '#1e293b' },
  sidebarSub:   { margin: '0 0 12px', fontSize: 12, color: '#64748b', lineHeight: 1.5 },
  section:      { marginBottom: 12 },
  label:        { display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 4 },
  hint:         { fontSize: 11, color: '#94a3b8', margin: '4px 0 0', lineHeight: 1.5 },
  input: {
    width: '100%', boxSizing: 'border-box',
    padding: '7px 10px', fontSize: 13,
    border: '1px solid #d1d5db', borderRadius: 6,
    outline: 'none', marginBottom: 8,
    background: '#f9fafb',
    transition: 'border 0.15s',
  },
  row:          { display: 'flex', gap: 8, alignItems: 'flex-start' },
  btnPrimary: {
    flex: 1, padding: '8px 12px', fontSize: 13, fontWeight: 600,
    background: '#2563eb', color: '#fff', border: 'none',
    borderRadius: 6, cursor: 'pointer',
  },
  btnActive: {
    flex: 1, width: '100%', padding: '9px 12px', fontSize: 13, fontWeight: 600,
    background: '#16a34a', color: '#fff', border: 'none',
    borderRadius: 6, cursor: 'pointer', animation: 'pulse 1.5s infinite',
  },
  btnSecondary: {
    padding: '7px 14px', fontSize: 13, fontWeight: 600,
    background: '#e2e8f0', color: '#374151', border: 'none',
    borderRadius: 6, cursor: 'pointer',
  },
  btnGhost: {
    flex: 1, padding: '8px 12px', fontSize: 13,
    background: 'transparent', color: '#64748b',
    border: '1px solid #e2e8f0', borderRadius: 6, cursor: 'pointer',
  },
  btnTiny: {
    background: 'transparent', border: 'none',
    cursor: 'pointer', fontSize: 15, padding: '2px 4px',
    color: '#374151',
  },
  card: {
    background: '#f8fafc', border: '1px solid #e2e8f0',
    borderRadius: 8, padding: 12, marginBottom: 12,
  },
  cardTitle: { fontWeight: 700, fontSize: 14, marginBottom: 8, color: '#1e293b' },
  stopList: { display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 280, overflowY: 'auto' },
  stopItem: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '7px 10px', background: '#f8fafc',
    border: '1px solid #e2e8f0', borderRadius: 6,
  },
  stopName:    { fontSize: 13, fontWeight: 600, color: '#1e293b' },
  stopCoords:  { fontSize: 11, color: '#94a3b8', fontFamily: 'monospace' },
  stopActions: { display: 'flex', gap: 4 },
  emptyMsg:    { fontSize: 12, color: '#94a3b8', padding: 8, textAlign: 'center' },
  mapWrapper:  { flex: 1, position: 'relative', overflow: 'hidden' },
  mapHint: {
    position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)',
    background: 'rgba(37, 99, 235, 0.92)', color: '#fff',
    padding: '8px 16px', borderRadius: 20, fontSize: 13, fontWeight: 600,
    zIndex: 1000, pointerEvents: 'none', whiteSpace: 'nowrap',
    boxShadow: '0 2px 12px rgba(0,0,0,0.2)',
  },
  toast: {
    position: 'fixed', top: 16, right: 16, zIndex: 9999,
    padding: '12px 18px', borderRadius: 8, fontSize: 13, fontWeight: 600,
    boxShadow: '0 4px 20px rgba(0,0,0,0.15)', maxWidth: 340,
  },
  toastColors: {
    success: { background: '#dcfce7', color: '#15803d', border: '1px solid #86efac' },
    error:   { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' },
    info:    { background: '#dbeafe', color: '#1d4ed8', border: '1px solid #93c5fd' },
  },
};
