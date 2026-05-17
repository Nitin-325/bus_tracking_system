/**
 * BusSimulationPage.jsx
 * ─────────────────────
 * Bus simulation page for SSBT COET Bus Tracking System.
 * Routes are loaded from the database via the admin route creation API.
 * The simulation engine uses ONLY admin-created route coordinates —
 * no hardcoded seed data for routes.
 *
 *  • Fetches GET /api/routes on mount → normalises stops (latitude/longitude → lat/lng)
 *  • Generates OSRM road polyline from the DB stop coordinates
 *  • Falls back to straight-line path if OSRM is unavailable
 *  • Shows a loading screen while routes are being fetched from the DB
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import Sidebar from '../components/common/Sidebar';
import { routeAPI, adminAPI } from '../services/api';

// ─────────────────────────────────────────────────────────────────────────────
// ROUTE COLOUR PALETTE  (assigned in order to DB routes)
// ─────────────────────────────────────────────────────────────────────────────
const ROUTE_COLORS = ['#3b82f6', '#22c55e', '#a855f7', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

/**
 * Normalise a route returned by the API so the simulation engine can use it.
 * The API returns stops with { latitude, longitude, stopId, name, order, ... }
 * The sim engine expects { lat, lng, stopId, name, order, geofenceRadius, ... }
 */
function normaliseApiRoute(apiRoute, colorIndex) {
  const stops = (apiRoute.stops || [])
    .sort((a, b) => a.order - b.order)
    .map(s => ({
      stopId:          s.stopId || s.id,
      name:            s.name   || s.stopName || `Stop ${s.order}`,
      lat:             parseFloat(s.latitude  ?? s.lat),
      lng:             parseFloat(s.longitude ?? s.lng),
      order:           s.order,
      scheduledArrival: s.scheduledArrival || null,
      geofenceRadius:  s.geofenceRadius || 80,
    }))
    .filter(s => !isNaN(s.lat) && !isNaN(s.lng));   // drop any stops with bad coords

  return {
    id:                apiRoute.id,
    routeNumber:       apiRoute.routeNumber || `ROUTE-${apiRoute.id}`,
    routeName:         apiRoute.routeName   || `Route ${apiRoute.id}`,
    color:             apiRoute.color       || ROUTE_COLORS[colorIndex % ROUTE_COLORS.length],
    startTime:         apiRoute.startTime   || '09:00',
    endTime:           apiRoute.endTime     || '11:00',
    eveningStart:      apiRoute.eveningStart || '16:00',
    eveningEnd:        apiRoute.eveningEnd   || '18:00',
    totalDistance:     apiRoute.totalDistance     || 0,
    estimatedDuration: apiRoute.estimatedDuration || 0,
    polyline:          apiRoute.polyline || null,   // pre-computed OSRM polyline from DB
    stops,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DEMO BUSES & STUDENTS  (used for UI display only — route IDs are dynamic)
// These are regenerated from the fetched routes so bus.routeId always matches
// ─────────────────────────────────────────────────────────────────────────────
function buildDemoBuses(routes) {
  const models  = ['Tata Starbus Ultra', 'Ashok Leyland Lynx', 'Eicher Skyline Pro', 'Volvo 9400', 'SML Isuzu'];
  const drivers = ['Ramesh Patil', 'Suresh Jadhav', 'Dinesh Pawar', 'Anil Shinde', 'Pravin More'];
  return routes.map((r, i) => ({
    id:                 i + 1,
    busNumber:          r.routeNumber,
    registrationNumber: `MH-19-AA-${2100 + i + 1}`,
    model:              models[i % models.length],
    capacity:           [60, 52, 45, 48, 55][i % 5],
    routeId:            r.id,
    driverName:         drivers[i % drivers.length],
    driverPhone:        `+91-98765-4320${i}`,
  }));
}

/**
 * Normalise a DB user (student) into the shape the simulation expects.
 * Matches the student's busStop name against route stops (case-insensitive).
 * Falls back to the last stop of their route if no name match found.
 */
function normaliseDbStudent(user, routes) {
  let routeId = user.enrolledRouteId || user.routeId || null;
  let matchedStop = null;

  const homeLat = parseFloat(user.homeLocationLat ?? user.lat);
  const homeLng = parseFloat(user.homeLocationLng ?? user.lng);

  // If student has valid home coordinates, find the absolute closest stop across all active routes!
  if (!isNaN(homeLat) && !isNaN(homeLng)) {
    let minDistance = Infinity;
    let closestStop = null;
    let closestRoute = null;

    routes.forEach(r => {
      r.stops.forEach(s => {
        const dist = haversine({ lat: homeLat, lng: homeLng }, s);
        if (dist < minDistance) {
          minDistance = dist;
          closestStop = s;
          closestRoute = r;
        }
      });
    });

    // If a close stop (within 15km) is found, override their route and stop assignments!
    if (closestStop && minDistance < 15000) {
      matchedStop = closestStop;
      routeId = closestRoute.id;
    }
  }

  // Fallback to name-based matching if coordinates matching didn't yield a stop
  if (!matchedStop) {
    const route = routes.find(r => r.id === routeId);
    if (route && user.busStop) {
      const needle = user.busStop.trim().toLowerCase();
      matchedStop = route.stops.find(
        s => s.name.toLowerCase().includes(needle) || needle.includes(s.name.toLowerCase())
      );
    }
    // Final fallback to the last stop of their route
    if (!matchedStop && route?.stops?.length) {
      matchedStop = route.stops[route.stops.length - 1];
    }
  }

  return {
    id:        user.id,
    name:      user.name,
    studentId: user.studentId || `STU-${user.id}`,
    routeId:   routeId || (matchedStop ? routes.find(r => r.stops.some(s => s.stopId === matchedStop.stopId))?.id : null),
    stopId:    matchedStop?.stopId || null,
    stopName:  matchedStop?.name   || user.busStop || '—',
    phone:     user.phone          || '—',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────────────────────
function haversine(a, b) {
  const R = 6371000;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const s1 = Math.sin(dLat / 2), s2 = Math.sin(dLng / 2);
  const c = s1 * s1 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * s2 * s2;
  return 2 * R * Math.asin(Math.sqrt(c));
}

function decodePolyline(encoded) {
  let i = 0, lat = 0, lng = 0, out = [];
  while (i < encoded.length) {
    let b, shift = 0, res = 0;
    do { b = encoded.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += (res & 1) ? ~(res >> 1) : res >> 1; shift = 0; res = 0;
    do { b = encoded.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += (res & 1) ? ~(res >> 1) : res >> 1;
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

function interpolate(a, b, t) {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

function calcBearing(a, b) {
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const lat1 = a.lat * Math.PI / 180, lat2 = b.lat * Math.PI / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function fmtTime(minutes) {
  if (minutes <= 0) return '0 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  return `${Math.floor(minutes / 60)}h ${Math.round(minutes % 60)}m`;
}

function fmtDist(km) {
  return km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)} km`;
}

const SESSION = { MORNING: 'morning', EVENING: 'evening', NONE: 'none' };
function getSession() {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins >= 540 && mins <= 660) return SESSION.MORNING;
  if (mins >= 960 && mins <= 1080) return SESSION.EVENING;
  return SESSION.NONE;
}

// ─────────────────────────────────────────────────────────────────────────────
// OSRM ROAD ROUTING
// ─────────────────────────────────────────────────────────────────────────────
const _routeCache = new Map();
async function fetchOsrmRoute(stops) {
  if (!stops || stops.length < 2) return null;
  const key = stops.map(s => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');
  if (_routeCache.has(key)) return _routeCache.get(key);
  try {
    const coords = stops.map(s => `${s.lng},${s.lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=polyline&steps=false`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error('OSRM error');
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.[0]) throw new Error('No route');
    const pts = decodePolyline(data.routes[0].geometry);
    const result = { points: pts, distance: data.routes[0].distance / 1000, duration: data.routes[0].duration / 60 };
    _routeCache.set(key, result);
    return result;
  } catch {
    const pts = stops.map(s => [s.lat, s.lng]);
    const result = { points: pts, distance: 0, duration: 0, fallback: true };
    _routeCache.set(key, result);
    return result;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SIMULATION ENGINE
// ─────────────────────────────────────────────────────────────────────────────
function createSimEngine(route, speedKmh = 35) {
  const stops = [...route.stops].sort((a, b) => a.order - b.order);
  return {
    routeId: route.id, routeName: route.routeName, routeColor: route.color,
    stops, speedKmh,
    roadPath: null, totalDistance: 0, coveredDistance: 0,
    pathIndex: 0, pathProgress: 0,
    currentPos: { lat: stops[0].lat, lng: stops[0].lng },
    bearing: 0, currentStopIdx: 0, nextStopIdx: 1,
    status: 'idle', pauseRemaining: 0, atStopId: null,
  };
}

function tickSim(sim, deltaSeconds) {
  if (sim.status !== 'running' || !sim.roadPath || sim.roadPath.length < 2) return sim;
  const path = sim.roadPath;
  const speedMs = (sim.speedKmh * 1000) / 3600;
  let distToMove = speedMs * deltaSeconds;
  let { pathIndex, pathProgress, coveredDistance } = sim;

  while (distToMove > 0 && pathIndex < path.length - 1) {
    const a = { lat: path[pathIndex][0], lng: path[pathIndex][1] };
    const b = { lat: path[pathIndex + 1][0], lng: path[pathIndex + 1][1] };
    const segLen = haversine(a, b);
    const remaining = segLen * (1 - pathProgress);
    if (distToMove >= remaining) {
      distToMove -= remaining; coveredDistance += remaining / 1000;
      pathIndex++; pathProgress = 0;
    } else {
      pathProgress += distToMove / segLen; coveredDistance += distToMove / 1000;
      distToMove = 0;
    }
  }
  if (pathIndex >= path.length - 1) { pathIndex = path.length - 2; pathProgress = 1; }

  const a = { lat: path[pathIndex][0], lng: path[pathIndex][1] };
  const b = { lat: path[pathIndex + 1][0], lng: path[pathIndex + 1][1] };
  const newPos = interpolate(a, b, pathProgress);
  const bearing = calcBearing(a, b);

  let atStopId = null;
  for (let i = sim.currentStopIdx; i < sim.stops.length; i++) {
    const stop = sim.stops[i];
    if (haversine(newPos, stop) <= stop.geofenceRadius) {
      atStopId = stop.stopId;
      if (i > sim.currentStopIdx) {
        return {
          ...sim, pathIndex, pathProgress, coveredDistance,
          currentPos: newPos, bearing,
          currentStopIdx: i, nextStopIdx: Math.min(i + 1, sim.stops.length - 1),
          atStopId, status: i === sim.stops.length - 1 ? 'finished' : 'arrived',
          pauseRemaining: 6,
        };
      }
      break;
    }
  }
  const remainingDistance = Math.max(0, sim.totalDistance - coveredDistance);
  const etaMins = sim.speedKmh > 0 ? (remainingDistance / sim.speedKmh) * 60 : 0;
  return { ...sim, pathIndex, pathProgress, coveredDistance, currentPos: newPos, bearing, atStopId, remainingDistance, etaMins };
}

// ─────────────────────────────────────────────────────────────────────────────
// LEAFLET LOADER (shared singleton to avoid duplicate script tags)
// ─────────────────────────────────────────────────────────────────────────────
let L_REF = null, L_LOADING = false, L_WAITERS = [];
function loadLeaflet(cb) {
  if (L_REF) { cb(L_REF); return; }
  L_WAITERS.push(cb);
  if (L_LOADING) return;
  L_LOADING = true;
  if (!document.getElementById('sim-leaflet-css')) {
    const lnk = document.createElement('link');
    lnk.id = 'sim-leaflet-css'; lnk.rel = 'stylesheet';
    lnk.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(lnk);
  }
  const s = document.createElement('script');
  s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  s.onload = () => {
    L_REF = window.L;
    delete L_REF.Icon.Default.prototype._getIconUrl;
    L_REF.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });
    L_WAITERS.forEach(fn => fn(L_REF)); L_WAITERS = [];
  };
  document.head.appendChild(s);
}

// ─────────────────────────────────────────────────────────────────────────────
// ICON HELPERS
// ─────────────────────────────────────────────────────────────────────────────
function makeBusIcon(bearing, color, isActive) {
  const size = isActive ? 44 : 36, h = size / 2;
  const pulse = isActive
    ? `<circle cx="${h}" cy="${h}" r="${h - 4}" fill="none" stroke="${color}" stroke-width="2" opacity="0.6"><animate attributeName="r" from="${h-4}" to="${h+8}" dur="1.5s" repeatCount="indefinite"/><animate attributeName="opacity" from="0.6" to="0" dur="1.5s" repeatCount="indefinite"/></circle>`
    : '';
  return window.L?.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" style="filter:drop-shadow(0 3px 8px rgba(0,0,0,.6))">
      ${pulse}
      <g transform="rotate(${bearing},${h},${h})">
        <rect x="${h-8}" y="${h-12}" width="16" height="22" rx="3.5" fill="${color}" stroke="#fff" stroke-width="2"/>
        <rect x="${h-6}" y="${h-10}" width="5" height="4" rx="1" fill="rgba(255,255,255,.9)"/>
        <rect x="${h+1}" y="${h-10}" width="5" height="4" rx="1" fill="rgba(255,255,255,.9)"/>
        <rect x="${h-6}" y="${h-3}" width="12" height="5" rx="1" fill="rgba(255,255,255,.3)"/>
        <polygon points="${h-4},${h-14} ${h+4},${h-14} ${h},${h-19}" fill="#fff" opacity="0.8"/>
      </g></svg>`,
    iconSize: [size, size], iconAnchor: [h, h], popupAnchor: [0, -(h + 4)], className: '',
  });
}

function makeStopIcon(color, order, highlight) {
  const bg = highlight ? color : `${color}88`;
  return window.L?.divIcon({
    html: `<div style="width:26px;height:26px;border-radius:50%;background:${bg};border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff;box-shadow:0 2px 6px rgba(0,0,0,.4);font-family:monospace">${order}</div>`,
    iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -16], className: '',
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// MAP COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
function SimMap({ sims, routes, selectedBusId, onBusClick, height = '420px' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const busMarkersRef = useRef({});
  const routeLayersRef = useRef({});
  const stopMarkersRef = useRef({});
  const tileRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    loadLeaflet((Lf) => {
      if (!containerRef.current || mapRef.current) return;
      const map = Lf.map(containerRef.current, { center: [21.007, 75.560], zoom: 13, zoomControl: true, minZoom: 3, maxZoom: 20 });
      tileRef.current = Lf.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', { maxZoom: 20, subdomains: '0123', attribution: '© Google Maps' }).addTo(map);

      // Layer switcher
      const Ctrl = Lf.Control.extend({
        onAdd() {
          const div = Lf.DomUtil.create('div');
          div.style.cssText = 'display:flex;flex-direction:column;gap:3px;';
          Lf.DomEvent.disableClickPropagation(div);
          const layers = [
            ['🗺️ Maps', 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', '0123'],
            ['🛰️ Satellite', 'https://mt{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}', '0123'],
            ['OSM Street', 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', 'abc'],
          ];
          let cur = 0;
          const render = () => {
            div.innerHTML = layers.map((l, i) =>
              `<button data-i="${i}" style="padding:4px 9px;background:${i===cur?'#3b82f6':'rgba(15,23,42,.9)'};color:#fff;border:1px solid rgba(255,255,255,.15);border-radius:5px;cursor:pointer;font-size:11px;font-family:sans-serif;white-space:nowrap;width:100%">${l[0]}</button>`
            ).join('');
            div.querySelectorAll('button').forEach(btn => {
              btn.onclick = () => {
                const idx = +btn.getAttribute('data-i');
                map.removeLayer(tileRef.current);
                const [, url, subs] = layers[idx];
                tileRef.current = Lf.tileLayer(url, { maxZoom: 20, attribution: 'Map', subdomains: subs||'abc' }).addTo(map);
                cur = idx; render();
              };
            });
          };
          render(); return div;
        },
      });
      new Ctrl({ position: 'topright' }).addTo(map);
      mapRef.current = map;
      setMapReady(true);
    });
    return () => { if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } };
  }, []);

  // Draw / update route polylines
  useEffect(() => {
    if (!mapReady || !L_REF) return;
    sims.forEach(sim => {
      if (!sim.roadPath) return;
      const rid = sim.routeId;
      const pts = sim.roadPath;
      const route = routes.find(r => r.id === rid);
      const color = route?.color || '#3b82f6';
      if (routeLayersRef.current[rid]) {
        routeLayersRef.current[rid].bg.setLatLngs(pts);
        routeLayersRef.current[rid].line.setLatLngs(pts);
      } else {
        const bg   = L_REF.polyline(pts, { color, weight: 14, opacity: 0.12 }).addTo(mapRef.current);
        const line = L_REF.polyline(pts, { color, weight:  4, opacity: 0.75 }).addTo(mapRef.current);
        routeLayersRef.current[rid] = { bg, line };
      }
    });
  }, [mapReady, sims, routes]);

  // Stop markers
  useEffect(() => {
    if (!mapReady || !L_REF) return;
    Object.values(stopMarkersRef.current).forEach(m => m.remove());
    stopMarkersRef.current = {};
    routes.forEach(route => {
      route.stops.forEach(stop => {
        const sim = sims.find(s => s.routeId === route.id);
        const isNext = sim?.stops[sim.nextStopIdx]?.stopId === stop.stopId;
        const m = L_REF.marker([stop.lat, stop.lng], { icon: makeStopIcon(route.color, stop.order, isNext), zIndexOffset: 100 })
          .addTo(mapRef.current)
          .bindPopup(`<b>📍 ${stop.name}</b><br>Stop #${stop.order} · ${stop.scheduledArrival||'—'}<br>Geofence: ${stop.geofenceRadius}m`);
        stopMarkersRef.current[`${route.id}-${stop.stopId}`] = m;
      });
    });
  }, [mapReady, routes, sims]);

  // Bus markers
  useEffect(() => {
    if (!mapReady || !L_REF) return;
    sims.forEach(sim => {
      const busId = String(sim.routeId);
      const isSelected = selectedBusId === sim.routeId;
      const route = routes.find(r => r.id === sim.routeId);
      const busLabel = route?.routeNumber || `Bus-${sim.routeId}`;
      const { currentPos, bearing, status, coveredDistance, remainingDistance, etaMins, speedKmh } = sim;
      const isActive = status === 'running';
      const popup = `<div style="font-family:sans-serif;min-width:190px"><b style="font-size:14px">🚌 ${busLabel}</b><br><span style="color:${route?.color}">${route?.routeName}</span><br><b>Status:</b> ${status}<br><b>Speed:</b> ${speedKmh} km/h<br><b>Covered:</b> ${fmtDist(coveredDistance||0)}<br><b>ETA:</b> ${fmtTime(etaMins||0)}</div>`;
      if (busMarkersRef.current[busId]) {
        busMarkersRef.current[busId].setLatLng([currentPos.lat, currentPos.lng]);
        busMarkersRef.current[busId].setIcon(makeBusIcon(bearing||0, route?.color||'#22c55e', isActive && isSelected));
        busMarkersRef.current[busId].getPopup()?.setContent(popup);
      } else {
        const m = L_REF.marker([currentPos.lat, currentPos.lng], { icon: makeBusIcon(bearing||0, route?.color||'#22c55e', isActive && isSelected), zIndexOffset: 500 })
          .addTo(mapRef.current).bindPopup(popup).on('click', () => onBusClick?.(sim.routeId));
        busMarkersRef.current[busId] = m;
      }
      if (isSelected && isActive) mapRef.current.panTo([currentPos.lat, currentPos.lng], { animate: true, duration: 0.5 });
    });
  }, [mapReady, sims, selectedBusId, routes, onBusClick]);

  return (
    <div style={{ width: '100%', borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border)' }}>
      <div ref={containerRef} style={{ height, width: '100%', background: '#0f172a' }} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ATTENDANCE STORE (in-memory, per session)
// ─────────────────────────────────────────────────────────────────────────────
const attendanceStore = new Map();
function attKey(studentId) { return `${studentId}-${new Date().toDateString()}`; }

// ─────────────────────────────────────────────────────────────────────────────
// SMALL REUSABLE COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────
function StatBox({ icon, label, value, sub, color = '#3b82f6' }) {
  return (
    <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px', flex: 1, minWidth: 110 }}>
      <div style={{ fontSize: 20, marginBottom: 6 }}>{icon}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color, fontFamily: 'JetBrains Mono,monospace', lineHeight: 1 }}>{value}</div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color, marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function SimBadge({ status }) {
  const cfg = {
    idle:     ['⚪ Idle',      '#475569', 'rgba(71,85,105,.2)'],
    running:  ['🟢 Running',   '#22c55e', 'rgba(34,197,94,.15)'],
    paused:   ['⏸ Paused',    '#f59e0b', 'rgba(245,158,11,.15)'],
    arrived:  ['🚏 At Stop',  '#3b82f6', 'rgba(59,130,246,.15)'],
    finished: ['🏁 Done',     '#8b5cf6', 'rgba(139,92,246,.15)'],
  };
  const [label, color, bg] = cfg[status] || cfg.idle;
  return (
    <span style={{ background: bg, color, border: `1px solid ${color}44`, borderRadius: 6, padding: '3px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</span>
  );
}

function InfoItem({ label, value, mono }) {
  return (
    <div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 13, fontFamily: mono ? 'JetBrains Mono,monospace' : undefined, color: 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

function bStyle(color, sm = false) {
  return {
    padding: sm ? '5px 12px' : '8px 16px',
    background: `${color}22`, border: `1px solid ${color}66`, color,
    borderRadius: 7, cursor: 'pointer',
    fontSize: sm ? 12 : 13, fontWeight: 700, whiteSpace: 'nowrap', transition: 'all .15s',
  };
}

// Notification toast
function NotifToast({ notifs, onDismiss }) {
  const colors = { arrived: '#22c55e', checkin: '#3b82f6', checkout: '#f59e0b', start: '#a855f7', info: '#64748b' };
  return (
    <div style={{ position: 'fixed', top: 16, right: 16, zIndex: 9999, display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 340 }}>
      {notifs.map(n => (
        <div key={n.id} style={{
          background: `${colors[n.type]||'#3b82f6'}ee`, color: '#fff',
          borderRadius: 10, padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'flex-start',
          boxShadow: '0 8px 24px rgba(0,0,0,.5)', backdropFilter: 'blur(12px)',
          border: '1px solid rgba(255,255,255,.2)',
          animation: 'slideInRight .25s ease',
        }}>
          <span style={{ fontSize: 20, flexShrink: 0 }}>{n.icon}</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{n.title}</div>
            <div style={{ fontSize: 12, opacity: .9, marginTop: 2 }}>{n.message}</div>
          </div>
          <button onClick={() => onDismiss(n.id)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 16, padding: 0, opacity: .7 }}>✕</button>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────
export default function BusSimulationPage() {
  const [adminTab, setAdminTab] = useState('overview');
  const [selectedBusId, setSelectedBusId] = useState(null);
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [simView, setSimView] = useState('admin');   // 'admin' | 'student'

  // ── Routes loaded from admin DB ────────────────────────────────────────────
  const [dbRoutes, setDbRoutes]       = useState([]);
  const [demoBuses, setDemoBuses]     = useState([]);
  const [demoStudents, setDemoStudents] = useState([]);
  const [routesLoading, setRoutesLoading] = useState(true);
  const [routesError, setRoutesError]     = useState(null);

  const [sims, setSims] = useState([]);
  const [busSpeed, setBusSpeed] = useState(35);
  const [notifs, setNotifs] = useState([]);
  const [attendance, setAttendance] = useState(new Map());
  const [session, setSession] = useState(getSession());
  const [demoMode, setDemoMode] = useState(false);
  const [loadingRoute, setLoadingRoute] = useState(new Set());
  const [clock, setClock] = useState(new Date());
  const simRef = useRef(sims);
  const lastTickRef = useRef(Date.now());
  const notifIdRef = useRef(0);
  simRef.current = sims;

  // Clock tick
  useEffect(() => {
    const t = setInterval(() => { setClock(new Date()); setSession(getSession()); }, 1000);
    return () => clearInterval(t);
  }, []);

  const pushNotif = useCallback((type, icon, title, message) => {
    const id = ++notifIdRef.current;
    setNotifs(n => [...n.slice(-4), { id, type, icon, title, message }]);
    setTimeout(() => setNotifs(n => n.filter(x => x.id !== id)), 6000);
  }, []);

  // ── 1. Fetch admin-created routes from the database ────────────────────────
  useEffect(() => {
    let cancelled = false;
    async function loadRoutes() {
      try {
        setRoutesLoading(true);
        setRoutesError(null);
        const res = await routeAPI.getAll();
        if (cancelled) return;

        const raw = res.data?.data?.routes || res.data?.routes || [];

        if (!raw.length) {
          setRoutesError('no_routes');
          setRoutesLoading(false);
          return;
        }

        const routes = raw
          .filter(r => r.isActive !== false)
          .map((r, i) => normaliseApiRoute(r, i))
          .filter(r => r.stops.length >= 2);

        if (!routes.length) {
          setRoutesError('no_valid_routes');
          setRoutesLoading(false);
          return;
        }

        const buses = buildDemoBuses(routes);

        // Fetch real students from DB (role=student, up to 200)
        let students = [];
        try {
          const stuRes = await adminAPI.getUsers({ role: 'student', limit: 200 });
          const rawUsers = stuRes.data?.data?.users || stuRes.data?.users || [];
          students = rawUsers
            .filter(u => u.isActive !== false && u.enrolledRouteId)
            .map(u => normaliseDbStudent(u, routes))
            .filter(s => s.routeId && routes.find(r => r.id === s.routeId));
        } catch {
          // If student fetch fails, show empty list — don't block simulation
          students = [];
        }

        setDbRoutes(routes);
        setDemoBuses(buses);
        setDemoStudents(students);
        setSims(routes.map(r => createSimEngine(r, 35)));
        setSelectedStudentId(students[0]?.id || null);
        setRoutesLoading(false);
      } catch (err) {
        if (!cancelled) {
          setRoutesError('fetch_error');
          setRoutesLoading(false);
        }
      }
    }
    loadRoutes();
    return () => { cancelled = true; };
  }, []);

  // ── 2. Load OSRM road polyline once routes are fetched from DB ─────────────
  // If the route already has a DB-stored polyline, decode it directly.
  // Otherwise call OSRM live using the DB stop coordinates.
  useEffect(() => {
    if (!dbRoutes.length) return;
    dbRoutes.forEach(async route => {
      const key = route.stops.map(s => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');

      // Use in-memory cache if we already processed this route
      if (_routeCache.has(key)) {
        const cached = _routeCache.get(key);
        setSims(prev => prev.map(sim =>
          sim.routeId !== route.id ? sim
            : { ...sim, roadPath: cached.points, totalDistance: cached.distance || route.totalDistance, remainingDistance: cached.distance || route.totalDistance }
        ));
        return;
      }

      // Use the OSRM polyline already stored in the DB (created when admin saved the route)
      if (route.polyline) {
        try {
          const pts = decodePolyline(route.polyline);
          if (pts.length >= 2) {
            const result = { points: pts, distance: route.totalDistance || 0, duration: route.estimatedDuration || 0 };
            _routeCache.set(key, result);
            setSims(prev => prev.map(sim =>
              sim.routeId !== route.id ? sim
                : { ...sim, roadPath: result.points, totalDistance: result.distance, remainingDistance: result.distance }
            ));
            return;
          }
        } catch { /* fall through to live OSRM */ }
      }

      // Fallback: call OSRM live with DB stop coordinates
      setLoadingRoute(s => new Set([...s, route.id]));
      const result = await fetchOsrmRoute(route.stops);
      setLoadingRoute(s => { const ns = new Set(s); ns.delete(route.id); return ns; });
      if (result) {
        setSims(prev => prev.map(sim =>
          sim.routeId !== route.id ? sim
            : { ...sim, roadPath: result.points, totalDistance: result.distance || route.totalDistance, remainingDistance: result.distance || route.totalDistance }
        ));
      }
    });
  }, [dbRoutes]);

  const isSessionActive = session !== SESSION.NONE || demoMode;

  // Simulation tick
  useEffect(() => {
    if (!isSessionActive) return;
    const interval = setInterval(() => {
      const now = Date.now();
      const delta = Math.min((now - lastTickRef.current) / 1000, 2);
      lastTickRef.current = now;
      setSims(prev => prev.map(sim => {
        if (sim.status === 'idle' || sim.status === 'finished') return sim;
        if (sim.status === 'arrived' || sim.status === 'paused') {
          const newPause = (sim.pauseRemaining || 0) - delta;
          if (newPause <= 0) {
            if (sim.currentStopIdx >= sim.stops.length - 1) return { ...sim, status: 'finished', pauseRemaining: 0 };
            return { ...sim, status: 'running', pauseRemaining: 0, atStopId: null };
          }
          return { ...sim, pauseRemaining: newPause };
        }
        if (sim.status !== 'running') return sim;
        const updated = tickSim(sim, delta);
        if (updated.atStopId && updated.atStopId !== sim.atStopId) {
          const stop = sim.stops.find(s => s.stopId === updated.atStopId);
          const bus  = demoBuses.find(b => b.routeId === sim.routeId);
          if (stop) pushNotif('arrived', '🚏', `Bus at ${stop.name}`, `${bus?.busNumber} arrived at stop #${stop.order}`);
        }
        return updated;
      }));
    }, 1000);
    return () => clearInterval(interval);
  }, [isSessionActive, pushNotif, demoBuses]);

  // Bus control
  const startBus = useCallback((routeId) => {
    setSims(prev => prev.map(sim => {
      if (sim.routeId !== routeId || sim.status === 'running') return sim;
      const stops = sim.stops;
      return { ...sim, status: 'running', currentPos: { lat: stops[0].lat, lng: stops[0].lng }, pathIndex: 0, pathProgress: 0, coveredDistance: 0, currentStopIdx: 0, nextStopIdx: 1, atStopId: null, speedKmh: busSpeed, remainingDistance: sim.totalDistance };
    }));
    const bus   = demoBuses.find(b => b.routeId === routeId);
    const route = dbRoutes.find(r => r.id === routeId);
    pushNotif('start', '🚌', 'Bus Departed', `${bus?.busNumber} started on ${route?.routeName}`);
  }, [busSpeed, pushNotif, demoBuses, dbRoutes]);

  const pauseBus  = useCallback((routeId) => {
    setSims(prev => prev.map(sim => sim.routeId !== routeId ? sim : { ...sim, status: sim.status === 'running' ? 'paused' : 'running' }));
  }, []);

  const resetBus  = useCallback((routeId) => {
    setSims(prev => prev.map(sim => {
      if (sim.routeId !== routeId) return sim;
      const route = dbRoutes.find(r => r.id === routeId);
      const base  = createSimEngine(route, busSpeed);
      return { ...base, roadPath: sim.roadPath, totalDistance: sim.totalDistance, remainingDistance: sim.totalDistance, currentPos: { lat: sim.stops[0].lat, lng: sim.stops[0].lng } };
    }));
  }, [busSpeed, dbRoutes]);

  const startAll = useCallback(() => dbRoutes.forEach(r => startBus(r.id)), [startBus, dbRoutes]);
  const resetAll = useCallback(() => dbRoutes.forEach(r => resetBus(r.id)), [resetBus, dbRoutes]);

  // Attendance
  const handleCheckIn = useCallback((studentId) => {
    const student = demoStudents.find(s => s.id === studentId);
    const key = attKey(studentId);
    if (attendance.get(key)?.checkIn) { pushNotif('info', 'ℹ️', 'Already Checked In', `${student?.name} is already checked in`); return; }
    setAttendance(prev => { const m = new Map(prev); m.set(key, { ...(m.get(key)||{}), checkIn: new Date(), checkInStop: student?.stopName }); return m; });
    pushNotif('checkin', '✅', 'Check-In Recorded', `${student?.name} boarded at ${student?.stopName}`);
  }, [attendance, pushNotif, demoStudents]);

  const handleCheckOut = useCallback((studentId) => {
    const student = demoStudents.find(s => s.id === studentId);
    const key = attKey(studentId);
    const rec = attendance.get(key);
    if (!rec?.checkIn) { pushNotif('info', 'ℹ️', 'Not Checked In', `${student?.name} hasn't checked in`); return; }
    if (rec?.checkOut) { pushNotif('info', 'ℹ️', 'Already Checked Out', `${student?.name} already checked out`); return; }
    setAttendance(prev => { const m = new Map(prev); m.set(key, { ...m.get(key), checkOut: new Date() }); return m; });
    pushNotif('checkout', '🏁', 'Check-Out Recorded', `${student?.name} departed from ${student?.stopName}`);
  }, [attendance, pushNotif, demoStudents]);

  function isBusNearStop(studentId) {
    const student = demoStudents.find(s => s.id === studentId);
    if (!student) return false;
    const sim = sims.find(s => s.routeId === student.routeId);
    if (!sim || sim.status !== 'running') return false;
    const stop = sim.stops.find(s => s.stopId === student.stopId);
    if (!stop) return false;
    return haversine(sim.currentPos, stop) <= (stop.geofenceRadius + 100);
  }

  const selectedStudent  = demoStudents.find(s => s.id === selectedStudentId);
  const studentSim       = selectedStudent ? sims.find(s => s.routeId === selectedStudent.routeId) : null;
  const studentStop      = studentSim?.stops.find(s => s.stopId === selectedStudent?.stopId);
  const busNearStudent   = isBusNearStop(selectedStudentId);
  const attRecord        = attendance.get(attKey(selectedStudentId));
  const sessionLabel     = session === SESSION.MORNING ? 'MORNING 09–11' : session === SESSION.EVENING ? 'EVENING 16–18' : demoMode ? 'DEMO MODE' : 'OFF-HOURS';

  // ── Loading / Error screens ────────────────────────────────────────────────
  if (routesLoading) {
    return (
      <div className="app-layout">
        <Sidebar />
        <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
          <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: 40, marginBottom: 16, animation: 'spin 1s linear infinite' }}>⟳</div>
            <div style={{ fontSize: 16, fontWeight: 600 }}>Loading routes from database…</div>
            <div style={{ fontSize: 13, marginTop: 8 }}>Fetching admin-created routes</div>
            <style>{`@keyframes spin { from{transform:rotate(0)} to{transform:rotate(360deg)} }`}</style>
          </div>
        </main>
      </div>
    );
  }

  if (routesError) {
    const msgs = {
      no_routes:       { title: 'No routes found', body: 'The database has no active routes. Please go to Admin → Routes and create at least one route with 2+ stops.' },
      no_valid_routes: { title: 'Routes have no valid stops', body: 'Found routes in the database but none have at least 2 stops with valid coordinates. Add stops to your routes in the Admin panel.' },
      fetch_error:     { title: 'Could not connect to server', body: 'Make sure the backend is running and your network is up, then refresh this page.' },
    };
    const { title, body } = msgs[routesError] || { title: 'Error', body: routesError };
    return (
      <div className="app-layout">
        <Sidebar />
        <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
          <div style={{ textAlign: 'center', maxWidth: 440 }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>🗺️</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>{title}</div>
            <div style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: 20 }}>{body}</div>
            <button onClick={() => window.location.reload()} style={{ padding: '10px 24px', borderRadius: 8, background: 'var(--accent)', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 600 }}>
              ↺ Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content" style={{ background: 'var(--bg-primary)' }}>
        <style>{`
          @keyframes slideInRight { from { transform:translateX(100%); opacity:0 } to { transform:translateX(0); opacity:1 } }
          @keyframes simPulse { 0%,100%{opacity:1} 50%{opacity:.5} }
          @keyframes simSpin  { from{transform:rotate(0)} to{transform:rotate(360deg)} }
        `}</style>

        <NotifToast notifs={notifs} onDismiss={id => setNotifs(n => n.filter(x => x.id !== id))} />

        {/* ── Page Header ── */}
        <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
          <div>
            <h1 className="page-title">🚌 Bus Simulation</h1>
            <p className="page-subtitle">Live simulation on admin-created routes · {dbRoutes.length} route{dbRoutes.length !== 1 ? 's' : ''} loaded from database</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {/* Session badge */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: isSessionActive ? 'rgba(34,197,94,.1)' : 'var(--bg-secondary)',
              border: `1px solid ${isSessionActive ? 'rgba(34,197,94,.3)' : 'var(--border)'}`,
              borderRadius: 8, padding: '5px 12px',
            }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: isSessionActive ? '#22c55e' : 'var(--text-muted)', animation: isSessionActive ? 'simPulse 1.5s infinite' : 'none' }} />
              <span style={{ fontSize: 12, fontFamily: 'JetBrains Mono,monospace', color: isSessionActive ? '#22c55e' : 'var(--text-muted)' }}>{sessionLabel}</span>
            </div>
            {/* Clock */}
            <span style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 14, color: 'var(--text-secondary)', minWidth: 80, textAlign: 'right' }}>
              {clock.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
            {/* Demo toggle */}
            <button onClick={() => setDemoMode(m => !m)} style={{
              padding: '6px 14px', borderRadius: 8,
              border: `1px solid ${demoMode ? 'rgba(168,85,247,.5)' : 'var(--border)'}`,
              background: demoMode ? 'rgba(168,85,247,.15)' : 'transparent',
              color: demoMode ? '#c084fc' : 'var(--text-muted)',
              fontSize: 12, cursor: 'pointer', fontWeight: 600, transition: 'all .2s',
            }}>⚡ {demoMode ? 'Demo ON' : 'Demo OFF'}</button>
          </div>
        </div>

        {/* ── View Toggle (Admin / Student) ── */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: 'var(--bg-secondary)', padding: 4, borderRadius: 10, width: 'fit-content' }}>
          {[['admin','⚙️ Admin View'],['student','🎓 Student View']].map(([v, label]) => (
            <button key={v} onClick={() => setSimView(v)} style={{
              padding: '7px 18px', borderRadius: 7, border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, transition: 'all .2s',
              background: simView === v ? 'var(--accent)' : 'transparent',
              color: simView === v ? '#fff' : 'var(--text-muted)',
            }}>{label}</button>
          ))}
        </div>

        {/* ══════════════ ADMIN VIEW ══════════════ */}
        {simView === 'admin' && (
          <>
            {/* Off-hours warning */}
            {!isSessionActive && (
              <div style={{ background: 'rgba(245,158,11,.1)', border: '1px solid rgba(245,158,11,.3)', borderRadius: 10, padding: '12px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                <span style={{ fontSize: 18 }}>⏰</span>
                <div><b style={{ color: '#fbbf24' }}>Tracking active only during sessions: Morning (9–11 AM) & Evening (4–6 PM).</b><span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>Enable Demo Mode to test anytime.</span></div>
              </div>
            )}

            {/* Tabs */}
            <div style={{ display: 'flex', gap: 2, marginBottom: 20, borderBottom: '1px solid var(--border)' }}>
              {[['overview','🗺️ Live Map'],['buses','🚌 Fleet'],['routes','📍 Routes'],['attendance','📋 Attendance']].map(([tab, label]) => (
                <button key={tab} onClick={() => setAdminTab(tab)} style={{
                  padding: '9px 18px', background: 'none', border: 'none', cursor: 'pointer',
                  fontSize: 14, fontWeight: 600, letterSpacing: '.04em',
                  color: adminTab === tab ? 'var(--accent)' : 'var(--text-muted)',
                  borderBottom: adminTab === tab ? '2px solid var(--accent)' : '2px solid transparent',
                  marginBottom: -1, transition: 'all .15s',
                }}>{label}</button>
              ))}
            </div>

            {/* ── OVERVIEW ── */}
            {adminTab === 'overview' && (
              <>
                {/* Stats */}
                <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
                  <StatBox icon="🚌" label="Buses"      value={demoBuses.length}                               color="var(--accent)"  />
                  <StatBox icon="🟢" label="Running"    value={sims.filter(s => s.status === 'running').length} color="#22c55e" sub={`of ${sims.length}`} />
                  <StatBox icon="🗺️" label="Routes"     value={dbRoutes.length}                                color="#f59e0b" />
                  <StatBox icon="👨‍🎓" label="Students"   value={demoStudents.length}                            color="#8b5cf6" />
                  <StatBox icon="✅" label="Check-Ins"  value={attendance.size}                                color="#06b6d4" sub="today" />
                </div>

                {/* Fleet controls */}
                <div className="card" style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--text-muted)' }}>Fleet Control</span>
                  <button onClick={startAll} style={bStyle('#22c55e')}>▶ Start All</button>
                  <button onClick={resetAll} style={bStyle('#ef4444')}>↺ Reset All</button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Speed:</span>
                    <input type="range" min={15} max={60} step={5} value={busSpeed} onChange={e => setBusSpeed(+e.target.value)} style={{ width: 90, accentColor: 'var(--accent)' }} />
                    <span style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 13, color: 'var(--accent)', minWidth: 55 }}>{busSpeed} km/h</span>
                  </div>
                  {loadingRoute.size > 0 && (
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ display: 'inline-block', animation: 'simSpin 1s linear infinite' }}>⟳</span>
                      Loading road data ({loadingRoute.size})…
                    </span>
                  )}
                </div>

                {/* Map */}
                <div style={{ marginBottom: 20 }}>
                  <SimMap sims={sims} routes={dbRoutes} selectedBusId={selectedBusId} onBusClick={setSelectedBusId} height="460px" />
                </div>

                {/* Per-bus cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(310px,1fr))', gap: 14 }}>
                  {sims.map(sim => {
                    const bus     = demoBuses.find(b => b.routeId === sim.routeId);
                    const route   = dbRoutes.find(r => r.id === sim.routeId);
                    const curStop = sim.stops[sim.currentStopIdx];
                    const nxtStop = sim.stops[sim.nextStopIdx];
                    const isSel   = selectedBusId === sim.routeId;
                    return (
                      <div key={sim.routeId} onClick={() => setSelectedBusId(sim.routeId)}
                        style={{ background: isSel ? 'rgba(59,130,246,.08)' : 'var(--card)', border: `1px solid ${isSel ? 'rgba(59,130,246,.4)' : 'var(--border)'}`, borderLeft: `3px solid ${route?.color}`, borderRadius: 12, padding: '14px 16px', cursor: 'pointer', transition: 'all .2s' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 15 }}>🚌 {bus?.busNumber}</div>
                            <div style={{ fontSize: 12, color: route?.color, marginTop: 2 }}>{route?.routeName}</div>
                          </div>
                          <SimBadge status={sim.status} />
                        </div>
                        {/* Progress bar */}
                        <div style={{ background: 'var(--bg-secondary)', borderRadius: 999, height: 6, marginBottom: 10, overflow: 'hidden' }}>
                          <div style={{ width: `${sim.totalDistance ? Math.min(100,(sim.coveredDistance||0)/sim.totalDistance*100) : 0}%`, background: route?.color, height: '100%', borderRadius: 999, transition: 'width .5s' }} />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12, marginBottom: 12 }}>
                          <InfoItem label="Speed"     value={`${sim.speedKmh} km/h`}                    mono />
                          <InfoItem label="Covered"   value={fmtDist(sim.coveredDistance||0)}            mono />
                          <InfoItem label="Remaining" value={fmtDist(sim.remainingDistance||sim.totalDistance||0)} mono />
                          <InfoItem label="ETA"       value={fmtTime(sim.etaMins||0)}                    mono />
                          <InfoItem label="At Stop"   value={curStop?.name || '—'} />
                          <InfoItem label="Next Stop" value={nxtStop?.name || '—'} />
                        </div>
                        <div style={{ display: 'flex', gap: 8 }} onClick={e => e.stopPropagation()}>
                          {sim.status === 'idle' || sim.status === 'finished'
                            ? <button onClick={() => startBus(sim.routeId)} style={bStyle(route?.color||'#3b82f6', true)}>▶ Start</button>
                            : <button onClick={() => pauseBus(sim.routeId)} style={bStyle(sim.status==='paused'?'#22c55e':'#f59e0b', true)}>{sim.status==='paused'?'▶ Resume':'⏸ Pause'}</button>
                          }
                          <button onClick={() => resetBus(sim.routeId)} style={bStyle('#ef4444', true)}>↺ Reset</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {/* ── FLEET TABLE ── */}
            {adminTab === 'buses' && (
              <div className="card">
                <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 14 }}>All Simulation Buses</div>
                <div className="table-wrapper"><table>
                  <thead><tr><th>Bus #</th><th>Reg. No.</th><th>Model</th><th>Cap.</th><th>Driver</th><th>Route</th><th>Status</th><th>Speed</th><th>Covered</th><th>Actions</th></tr></thead>
                  <tbody>
                    {demoBuses.map(bus => {
                      const sim   = sims.find(s => s.routeId === bus.routeId);
                      const route = dbRoutes.find(r => r.id === bus.routeId);
                      return (
                        <tr key={bus.id}>
                          <td style={{ fontWeight: 600 }}>{bus.busNumber}</td>
                          <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 12 }}>{bus.registrationNumber}</td>
                          <td style={{ fontSize: 13 }}>{bus.model}</td>
                          <td>{bus.capacity}</td>
                          <td style={{ fontSize: 13 }}>{bus.driverName}</td>
                          <td><span style={{ color: route?.color, fontSize: 13 }}>{route?.routeName}</span></td>
                          <td><SimBadge status={sim?.status||'idle'} /></td>
                          <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 13 }}>{sim?.speedKmh||0} km/h</td>
                          <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 12 }}>{fmtDist(sim?.coveredDistance||0)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              {sim?.status==='idle'||sim?.status==='finished'
                                ? <button onClick={() => startBus(bus.routeId)} style={bStyle('#22c55e', true)}>▶</button>
                                : <button onClick={() => pauseBus(bus.routeId)} style={bStyle('#f59e0b', true)}>⏸</button>}
                              <button onClick={() => resetBus(bus.routeId)} style={bStyle('#ef4444', true)}>↺</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
              </div>
            )}

            {/* ── ROUTES ── */}
            {adminTab === 'routes' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {dbRoutes.map(route => {
                  const sim = sims.find(s => s.routeId === route.id);
                  return (
                    <div key={route.id} className="card" style={{ borderLeft: `4px solid ${route.color}` }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 17 }}>{route.routeName}</div>
                          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 3 }}>
                            {route.routeNumber} · {route.totalDistance} km · ~{route.estimatedDuration} min · Morning: {route.startTime}–{route.endTime}
                          </div>
                        </div>
                        <SimBadge status={sim?.status||'idle'} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginBottom: 12 }}>
                        {[...route.stops].sort((a,b)=>a.order-b.order).map((stop, i, arr) => {
                          const isAt   = sim?.currentStopIdx === i;
                          const isPast = (sim?.currentStopIdx||0) > i;
                          return (
                            <div key={stop.stopId} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <div style={{
                                display: 'flex', alignItems: 'center', gap: 6,
                                background: isAt ? route.color : isPast ? 'var(--bg-hover)' : 'var(--bg-secondary)',
                                border: `1px solid ${isAt ? route.color : 'var(--border)'}`,
                                borderRadius: 20, padding: '4px 10px', fontSize: 12,
                                color: isAt ? '#fff' : isPast ? 'var(--text-muted)' : 'var(--text-secondary)',
                                transition: 'all .3s',
                              }}>
                                <span style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 10, opacity: .7 }}>{stop.order}</span>
                                {stop.name}
                                {stop.scheduledArrival && <span style={{ fontSize: 10, opacity: .6 }}>{stop.scheduledArrival}</span>}
                              </div>
                              {i < arr.length - 1 && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>}
                            </div>
                          );
                        })}
                      </div>
                      {sim && (
                        <div style={{ display: 'flex', gap: 16, fontSize: 12, color: 'var(--text-muted)' }}>
                          <span>📏 {fmtDist(sim.coveredDistance||0)} covered</span>
                          <span>🏁 {fmtDist(sim.remainingDistance||0)} remaining</span>
                          <span>⏱ ETA: {fmtTime(sim.etaMins||0)}</span>
                          {loadingRoute.has(route.id) && <span style={{ color: 'var(--accent)' }}>⟳ Loading road data…</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── ATTENDANCE ── */}
            {adminTab === 'attendance' && (
              <div className="card">
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 14, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                  Today's Attendance — {new Date().toLocaleDateString('en-IN')}
                </div>
                <div className="table-wrapper"><table>
                  <thead><tr><th>Student</th><th>ID</th><th>Route</th><th>Stop</th><th>Check-In</th><th>Check-Out</th><th>Status</th></tr></thead>
                  <tbody>
                    {demoStudents.map(student => {
                      const key   = attKey(student.id);
                      const rec   = attendance.get(key);
                      const route = dbRoutes.find(r => r.id === student.routeId);
                      return (
                        <tr key={student.id}>
                          <td style={{ fontWeight: 600 }}>{student.name}</td>
                          <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 12, color: 'var(--text-muted)' }}>{student.studentId}</td>
                          <td><span style={{ color: route?.color, fontSize: 13 }}>{route?.routeNumber}</span></td>
                          <td style={{ fontSize: 13 }}>{student.stopName}</td>
                          <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 12 }}>{rec?.checkIn ? rec.checkIn.toLocaleTimeString('en-IN') : <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                          <td style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 12 }}>{rec?.checkOut ? rec.checkOut.toLocaleTimeString('en-IN') : <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                          <td>
                            {rec?.checkOut
                              ? <span className="badge badge-success">Complete</span>
                              : rec?.checkIn
                              ? <span className="badge badge-info">On Board</span>
                              : <span className="badge badge-default">Absent</span>
                            }
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
              </div>
            )}
          </>
        )}

        {/* ══════════════ STUDENT VIEW ══════════════ */}
        {simView === 'student' && (
          <>
            {/* Student selector */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
              {demoStudents.length === 0 && (
                <div style={{ padding: '12px 16px', borderRadius: 8, background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: 13 }}>
                  No students found in the database. Register students to see them here.
                </div>
              )}
              {demoStudents.map(s => {
                const route = dbRoutes.find(r => r.id === s.routeId);
                return (
                  <button key={s.id} onClick={() => setSelectedStudentId(s.id)} style={{
                    padding: '8px 14px', borderRadius: 8, cursor: 'pointer', transition: 'all .15s',
                    background: selectedStudentId === s.id ? `${route?.color}22` : 'var(--bg-secondary)',
                    border: `1px solid ${selectedStudentId === s.id ? `${route?.color}66` : 'var(--border)'}`,
                    color: selectedStudentId === s.id ? 'var(--text-primary)' : 'var(--text-muted)',
                    fontSize: 13, fontWeight: 600,
                  }}>{s.name}</button>
                );
              })}
            </div>

            {selectedStudent && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                {/* Student info */}
                <div>
                  <div className="card" style={{ marginBottom: 16 }}>
                    <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 4 }}>🎓 {selectedStudent.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--text-muted)', fontFamily: 'JetBrains Mono,monospace', marginBottom: 14 }}>{selectedStudent.studentId}</div>

                    {/* Route */}
                    {(() => { const r = dbRoutes.find(x => x.id === selectedStudent.routeId); return (
                      <div style={{ background: 'var(--bg-secondary)', borderRadius: 10, padding: '12px 14px', marginBottom: 12 }}>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4, textTransform: 'uppercase' }}>Assigned Route</div>
                        <div style={{ color: r?.color, fontWeight: 700, fontSize: 15 }}>{r?.routeName}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{r?.routeNumber} · {r?.startTime}–{r?.endTime}</div>
                      </div>
                    );})()}

                    {/* Stop */}
                    <div style={{ background: 'var(--bg-secondary)', borderRadius: 10, padding: '12px 14px', marginBottom: 12 }}>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4, textTransform: 'uppercase' }}>My Stop</div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>📍 {selectedStudent.stopName}</div>
                      {studentStop && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Scheduled: {studentStop.scheduledArrival||'—'} · Geofence: {studentStop.geofenceRadius}m</div>}
                    </div>

                    {/* Bus status */}
                    {studentSim && (
                      <div style={{ background: studentSim.status==='running'?'rgba(34,197,94,.06)':'var(--bg-secondary)', border:`1px solid ${studentSim.status==='running'?'rgba(34,197,94,.25)':'var(--border)'}`, borderRadius: 10, padding: '12px 14px', marginBottom: 12 }}>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase' }}>Bus Status</div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Status</div><SimBadge status={studentSim.status} /></div>
                          <div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Speed</div><div style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 14, color: 'var(--accent)' }}>{studentSim.speedKmh} km/h</div></div>
                          <div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Dist. Left</div><div style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 14 }}>{fmtDist(studentSim.remainingDistance||0)}</div></div>
                          <div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>ETA</div><div style={{ fontFamily: 'JetBrains Mono,monospace', fontSize: 14, color: '#f59e0b' }}>{fmtTime(studentSim.etaMins||0)}</div></div>
                        </div>
                        {studentSim.stops[studentSim.nextStopIdx] && (
                          <div style={{ marginTop: 10, padding: '8px 10px', background: 'rgba(59,130,246,.1)', borderRadius: 8, fontSize: 13 }}>
                            <span style={{ color: 'var(--text-muted)', fontSize: 11, display: 'block', marginBottom: 3 }}>NEXT STOP</span>
                            📍 {studentSim.stops[studentSim.nextStopIdx].name}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Arrival alert */}
                    {busNearStudent && (
                      <div style={{ background: 'rgba(34,197,94,.15)', border: '2px solid rgba(34,197,94,.5)', borderRadius: 10, padding: '12px 14px', marginBottom: 12, animation: 'simPulse 1.2s infinite' }}>
                        <div style={{ fontWeight: 700, color: '#22c55e', fontSize: 14 }}>🚏 Bus arriving at your stop!</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Please be ready to board</div>
                      </div>
                    )}

                    {/* Check in / out */}
                    <div style={{ display: 'flex', gap: 10 }}>
                      <button onClick={() => handleCheckIn(selectedStudentId)} disabled={!!attRecord?.checkIn}
                        style={{ ...bStyle('#22c55e'), flex: 1, padding: '10px 0', fontSize: 14, opacity: attRecord?.checkIn ? 0.4 : 1, cursor: attRecord?.checkIn?'not-allowed':'pointer' }}>
                        ✅ Check-In {attRecord?.checkIn ? `(${attRecord.checkIn.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})})` : ''}
                      </button>
                      <button onClick={() => handleCheckOut(selectedStudentId)} disabled={!attRecord?.checkIn||!!attRecord?.checkOut}
                        style={{ ...bStyle('#f59e0b'), flex: 1, padding: '10px 0', fontSize: 14, opacity: (!attRecord?.checkIn||attRecord?.checkOut)?0.4:1, cursor: (!attRecord?.checkIn||attRecord?.checkOut)?'not-allowed':'pointer' }}>
                        🏁 Check-Out {attRecord?.checkOut ? `(${attRecord.checkOut.toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})})` : ''}
                      </button>
                    </div>
                  </div>

                  {/* Route progress */}
                  {studentSim && (
                    <div className="card">
                      <div style={{ fontWeight: 700, fontSize: 14, textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 12, color: 'var(--text-muted)' }}>Route Progress</div>
                      {studentSim.stops.map((stop, i) => {
                        const isPast   = i < studentSim.currentStopIdx;
                        const isCur    = i === studentSim.currentStopIdx;
                        const isMyStop = stop.stopId === selectedStudent.stopId;
                        const route    = dbRoutes.find(r => r.id === selectedStudent.routeId);
                        return (
                          <div key={stop.stopId} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                            <div style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, background: isCur?route?.color:isPast?'var(--bg-hover)':'var(--bg-secondary)', border:`2px solid ${isCur?route?.color:isMyStop?'#f59e0b':'var(--border)'}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700, fontFamily:'JetBrains Mono,monospace', color:isCur?'#fff':isPast?'var(--text-muted)':'var(--text-secondary)' }}>{stop.order}</div>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 13, fontWeight: isMyStop?700:500, color: isPast?'var(--text-muted)':isCur?'var(--text-primary)':isMyStop?'#fbbf24':'var(--text-secondary)' }}>
                                {isMyStop && '⭐ '}{stop.name}
                              </div>
                              {stop.scheduledArrival && <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'JetBrains Mono,monospace' }}>{stop.scheduledArrival}</div>}
                            </div>
                            {isCur && <span style={{ fontSize: 18, animation: 'simPulse 1.2s infinite' }}>🚌</span>}
                            {isMyStop && !isCur && <span style={{ fontSize: 14 }}>📍</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Student map */}
                <div>
                  <SimMap
                    sims={studentSim ? [studentSim] : []}
                    routes={dbRoutes.filter(r => r.id === selectedStudent.routeId)}
                    selectedBusId={selectedStudent.routeId}
                    height="580px"
                  />
                </div>
              </div>
            )}
          </>
        )}

        <div style={{ textAlign: 'center', padding: '20px 0', marginTop: 32, borderTop: '1px solid var(--border)', fontSize: 12, color: 'var(--text-muted)', fontFamily: 'JetBrains Mono,monospace' }}>
          SSBT COET BUS SIMULATION · JALGAON · OSRM ROAD ROUTING · DEMO/TESTING PAGE
        </div>
      </main>
    </div>
  );
}
