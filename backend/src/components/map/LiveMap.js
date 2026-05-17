/**
 * LiveMap — India-Wide Bus Tracking Map
 *
 * ✅ Full India coverage — no geographic restrictions or hardcoded bounds
 * ✅ Default center: India geographic center (~20.5937, 78.9629) at zoom 5
 * ✅ Location Search via Nominatim (OpenStreetMap) — no API key required
 * ✅ Google Maps satellite + road tiles
 * ✅ OpenStreetMap Street + Dark + Topo tiles
 * ✅ OSRM real-road routing — buses follow actual roads
 * ✅ Smooth GPS animation along road polylines
 * ✅ Click bus/route to focus; click again to reset
 * ✅ Geofence circles for stops
 * ✅ Admin pick-stop mode (works anywhere in India)
 */
import React, { useEffect, useRef, useCallback, useState } from 'react';

// ── India defaults — freely overridable per instance ─────────────────────────
const INDIA_CENTER = [20.5937, 78.9629];   // Geographic center of India
const INDIA_ZOOM   = 5;                     // Shows the full country
const CITY_ZOOM    = 14;                    // Used when flying to a search result
const MIN_ZOOM     = 3;
const MAX_ZOOM     = 20;

const OSRM_BASE = 'https://router.project-osrm.org/route/v1/driving';

// ─── Safe helpers ─────────────────────────────────────────────────────────────
function safeArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try { const p = JSON.parse(val); return Array.isArray(p) ? p : []; } catch { return []; }
  }
  return [];
}

function decodePolyline(encoded) {
  let index = 0, lat = 0, lng = 0, result = [];
  while (index < encoded.length) {
    let b, shift = 0, res_ = 0;
    do { b = encoded.charCodeAt(index++) - 63; res_ |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += (res_ & 1) ? ~(res_ >> 1) : (res_ >> 1); shift = 0; res_ = 0;
    do { b = encoded.charCodeAt(index++) - 63; res_ |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += (res_ & 1) ? ~(res_ >> 1) : (res_ >> 1);
    result.push([lat / 1e5, lng / 1e5]);
  }
  return result;
}

// OSRM road-route fetcher with cache
const _osrmCache = new Map();
async function fetchRoadRoute(waypoints) {
  if (!waypoints || waypoints.length < 2) return null;
  const key = waypoints.map(w => `${w[0].toFixed(4)},${w[1].toFixed(4)}`).join('|');
  if (_osrmCache.has(key)) return _osrmCache.get(key);
  try {
    const coords = waypoints.map(w => `${w[1]},${w[0]}`).join(';');
    const res = await fetch(
      `${OSRM_BASE}/${coords}?overview=full&geometries=polyline&steps=false`,
      { signal: AbortSignal.timeout(10000) }
    );
    if (!res.ok) throw new Error('OSRM error');
    const json = await res.json();
    if (json.code !== 'Ok' || !json.routes?.[0]) throw new Error('No route');
    const pts = decodePolyline(json.routes[0].geometry);
    _osrmCache.set(key, pts);
    return pts;
  } catch {
    return waypoints; // Fallback: straight lines
  }
}

// ── Shortest Path Optimizer ───────────────────────────────────────────────────
// Uses OSRM /trip endpoint (Christofides-inspired nearest-neighbor TSP)
// Returns: { orderedStops, roadPolyline, totalDistance, totalDuration }
const _tripCache = new Map();

async function optimizeRouteStops(stops) {
  if (!stops || stops.length < 2) return null;
  const key = stops.map(s => `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join('|');
  if (_tripCache.has(key)) return _tripCache.get(key);

  try {
    // OSRM /trip — solves TSP and returns optimal visit order + road geometry
    const coords = stops.map(s => `${s.lng},${s.lat}`).join(';');
    const url = `https://router.project-osrm.org/trip/v1/driving/${coords}?source=first&destination=last&roundtrip=false&overview=full&geometries=polyline&steps=false`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('OSRM trip error');
    const json = await res.json();
    if (json.code !== 'Ok' || !json.trips?.[0]) throw new Error('No trip result');

    const trip = json.trips[0];
    // waypoint_index tells us the optimal order OSRM chose
    const orderedStops = json.waypoints
      .sort((a, b) => a.waypoint_index - b.waypoint_index)
      .map(wp => stops[wp.trips_index ?? wp.waypoint_index] || stops[0]);

    // Recalculate index mapping: waypoint.trips_index = original stop index
    const sortedByTripIndex = [...json.waypoints].sort((a, b) => a.waypoint_index - b.waypoint_index);
    const reorderedStops = sortedByTripIndex.map(wp => stops[wp.hint ? sortedByTripIndex.indexOf(wp) : wp.waypoint_index] || stops[0]);

    const roadPolyline = decodePolyline(trip.geometry);
    const totalDistance = (trip.distance / 1000).toFixed(2); // km
    const totalDuration = Math.round(trip.duration / 60);    // minutes

    const result = {
      orderedStops: reorderedStops.length >= 2 ? reorderedStops : orderedStops,
      roadPolyline,
      totalDistance,
      totalDuration,
    };
    _tripCache.set(key, result);
    return result;
  } catch {
    // Fallback: nearest-neighbor greedy TSP (pure JS, no external call)
    return nearestNeighborTSP(stops);
  }
}

// Haversine distance in km
function haversine(a, b) {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const chord = sinLat * sinLat + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.sqrt(chord));
}

// Nearest-neighbor greedy TSP fallback — O(n²), good enough for ≤50 stops
async function nearestNeighborTSP(stops) {
  if (stops.length < 2) return null;
  const visited = new Set();
  const ordered = [stops[0]];
  visited.add(0);

  while (ordered.length < stops.length) {
    const last = ordered[ordered.length - 1];
    let bestIdx = -1, bestDist = Infinity;
    stops.forEach((s, i) => {
      if (visited.has(i)) return;
      const d = haversine(last, s);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    });
    if (bestIdx === -1) break;
    ordered.push(stops[bestIdx]);
    visited.add(bestIdx);
  }

  // Fetch real-road geometry for the greedy order
  const roadPolyline = await fetchRoadRoute(ordered.map(s => [s.lat, s.lng]));
  const totalDistance = ordered.reduce((sum, s, i) => i === 0 ? 0 : sum + haversine(ordered[i-1], s), 0).toFixed(2);
  return {
    orderedStops: ordered,
    roadPolyline: roadPolyline || ordered.map(s => [s.lat, s.lng]),
    totalDistance,
    totalDuration: Math.round(parseFloat(totalDistance) * 3), // rough estimate: ~20km/h avg
  };
}

// ── Nominatim Geocoder (free, no API key, full India coverage) ────────────────
let _nominatimAbort = null;
async function searchLocation(query) {
  if (_nominatimAbort) _nominatimAbort.abort();
  _nominatimAbort = new AbortController();
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=6&countrycodes=in&accept-language=en`;
    const res = await fetch(url, {
      signal: _nominatimAbort.signal,
      headers: { 'Accept-Language': 'en' },
    });
    if (!res.ok) throw new Error('Nominatim error');
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') return null;
    return [];
  }
}

// Leaflet singleton loader
let L = null, _leafletReady = false, _waiters = [];
function loadLeaflet(cb) {
  if (_leafletReady && L) { cb(L); return; }
  _waiters.push(cb);
  if (_waiters.length > 1) return;

  if (!document.getElementById('leaflet-css')) {
    const lnk = document.createElement('link');
    lnk.id = 'leaflet-css'; lnk.rel = 'stylesheet';
    lnk.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(lnk);
  }

  const s = document.createElement('script');
  s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
  s.onload = () => {
    L = window.L;
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });
    _leafletReady = true;
    _waiters.forEach(fn => fn(L)); _waiters = [];
  };
  document.head.appendChild(s);
}

// ── Tile layer definitions ────────────────────────────────────────────────────
const TILES = {
  'Street 🗺️': {
    url:        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom:    19,
    attr:       '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
    subdomains: 'abc',
  },
  'Google Maps 🗺️': {
    url:        'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    maxZoom:    20,
    attr:       '© Google Maps',
    subdomains: '0123',
  },
  'Google Satellite 🛰️': {
    url:        'https://mt{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}',
    maxZoom:    20,
    attr:       '© Google Satellite',
    subdomains: '0123',
  },
  'Dark 🌙': {
    url:        'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png',
    maxZoom:    20,
    attr:       '© Stadia © OSM',
    subdomains: '',
  },
  'Topo 🏔️': {
    url:        'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    maxZoom:    17,
    attr:       '© OpenTopoMap',
    subdomains: 'abc',
  },
};

const ROUTE_COLORS = ['#3b82f6','#22c55e','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#ec4899','#14b8a6'];

// GPS Animator: smoothly moves marker along road polyline
class GPSAnimator {
  constructor(marker) {
    this.marker = marker; this.path = []; this.pathIdx = 0;
    this.progress = 0; this.speed = 0.002; this._raf = null; this._running = false;
  }
  setPath(roadPts, currentLL) {
    if (!roadPts || roadPts.length < 2) return;
    let best = 0, bestDist = Infinity;
    if (currentLL) {
      roadPts.forEach((pt, i) => {
        const d = Math.hypot(pt[0]-currentLL.lat, pt[1]-currentLL.lng);
        if (d < bestDist) { bestDist = d; best = i; }
      });
    }
    this.path = roadPts; this.pathIdx = best; this.progress = 0;
  }
  nudge(targetLL) {
    if (!this.path.length) return;
    let best = this.pathIdx, bestDist = Infinity;
    const start = Math.max(0, this.pathIdx - 5);
    const end   = Math.min(this.path.length - 1, this.pathIdx + 30);
    for (let i = start; i <= end; i++) {
      const d = Math.hypot(this.path[i][0]-targetLL.lat, this.path[i][1]-targetLL.lng);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    if (best > this.pathIdx) { this.pathIdx = best; this.progress = 0; }
  }
  start() {
    if (this._running) return;
    this._running = true;
    const tick = () => {
      if (!this._running || !this.path.length) return;
      if (this.pathIdx >= this.path.length - 1) { this._running = false; return; }
      this.progress += this.speed;
      if (this.progress >= 1) { this.progress = 0; this.pathIdx++; }
      if (this.pathIdx < this.path.length - 1) {
        const a = this.path[this.pathIdx], b = this.path[this.pathIdx+1], p = this.progress;
        this.marker.setLatLng([a[0]+(b[0]-a[0])*p, a[1]+(b[1]-a[1])*p]);
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }
  stop() { this._running = false; if (this._raf) cancelAnimationFrame(this._raf); this._raf = null; }
  destroy() { this.stop(); this.path = []; }
}

// ── Icon helpers ──────────────────────────────────────────────────────────────
function circleIcon(color, size = 28, label = '') {
  const h = size / 2;
  return window.L?.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${h}" cy="${h}" r="${h-2}" fill="${color}" stroke="#fff" stroke-width="2.5"/>
      <text x="${h}" y="${h+4}" text-anchor="middle" fill="#fff" font-size="10" font-weight="bold" font-family="sans-serif">${label}</text>
    </svg>`,
    iconSize:[size,size], iconAnchor:[h,h], popupAnchor:[0,-(h+2)], className:'',
  });
}

function busIcon(heading = 0, isTracked = false, color = '#22c55e') {
  const dark = isTracked ? '#1d4ed8' : '#15803d';
  const c    = isTracked ? '#3b82f6' : color;
  const pulse = isTracked
    ? `<circle cx="19" cy="19" r="17" fill="none" stroke="${c}" stroke-width="2" opacity="0.5">
         <animate attributeName="r" from="17" to="26" dur="1.5s" repeatCount="indefinite"/>
         <animate attributeName="opacity" from="0.5" to="0" dur="1.5s" repeatCount="indefinite"/>
       </circle>` : '';
  return window.L?.divIcon({
    html: `<div style="filter:drop-shadow(0 3px 6px rgba(0,0,0,0.55))">
      <svg xmlns="http://www.w3.org/2000/svg" width="38" height="38">
        ${pulse}
        <g transform="rotate(${heading},19,19)">
          <rect x="9" y="7" width="20" height="26" rx="4" fill="${c}" stroke="#fff" stroke-width="2"/>
          <rect x="11" y="10" width="7" height="5" rx="1" fill="rgba(255,255,255,0.9)"/>
          <rect x="20" y="10" width="7" height="5" rx="1" fill="rgba(255,255,255,0.9)"/>
          <rect x="11" y="18" width="16" height="6" rx="1" fill="rgba(255,255,255,0.35)"/>
          <polygon points="19,3 23,9 15,9" fill="${dark}"/>
        </g>
      </svg></div>`,
    iconSize:[38,38], iconAnchor:[19,19], popupAnchor:[0,-22], className:'',
  });
}

function userDot() {
  return window.L?.divIcon({
    html: `<div style="width:18px;height:18px;border-radius:50%;background:#f59e0b;border:3px solid #fff;box-shadow:0 0 0 4px rgba(245,158,11,0.3)"></div>`,
    iconSize:[18,18], iconAnchor:[9,9], className:'',
  });
}

// ── Location Search Control ───────────────────────────────────────────────────
const _searchControlIds = new Set();
function buildSearchControl(map, Lf, controlId) {
  if (_searchControlIds.has(controlId)) return;
  _searchControlIds.add(controlId);

  const Ctrl = Lf.Control.extend({
    onAdd() {
      const wrapper = Lf.DomUtil.create('div');
      wrapper.id = `map-search-ctrl-${controlId}`;
      wrapper.style.cssText = 'position:relative;width:270px;font-family:sans-serif;';
      Lf.DomEvent.disableClickPropagation(wrapper);
      Lf.DomEvent.disableScrollPropagation(wrapper);

      wrapper.innerHTML = `
        <div style="display:flex;align-items:center;background:rgba(15,23,42,0.93);border:1px solid rgba(255,255,255,0.15);border-radius:9px;padding:7px 11px;gap:7px;backdrop-filter:blur(10px);box-shadow:0 4px 20px rgba(0,0,0,0.4);">
          <span style="font-size:14px;flex-shrink:0;opacity:.8">🔍</span>
          <input type="text" placeholder="Search city, district, place in India…"
            style="background:transparent;border:none;outline:none;color:#f1f5f9;font-size:12.5px;width:100%;caret-color:#3b82f6;"/>
          <span class="spin" style="display:none;color:#3b82f6;font-size:11px;flex-shrink:0">⏳</span>
          <button class="clr" style="display:none;background:none;border:none;color:#64748b;cursor:pointer;font-size:15px;padding:0;line-height:1;flex-shrink:0">✕</button>
        </div>
        <div class="res" style="display:none;position:absolute;top:calc(100% + 5px);left:0;right:0;background:rgba(15,23,42,0.97);border:1px solid rgba(255,255,255,0.12);border-radius:9px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,0.6);z-index:9999;backdrop-filter:blur(14px);max-height:230px;overflow-y:auto;"></div>
      `;

      const input = wrapper.querySelector('input');
      const results = wrapper.querySelector('.res');
      const spinner = wrapper.querySelector('.spin');
      const clearBtn = wrapper.querySelector('.clr');
      let timer = null;

      const clear = () => {
        input.value = ''; results.style.display = 'none'; results.innerHTML = '';
        clearBtn.style.display = 'none'; spinner.style.display = 'none';
      };
      clearBtn.addEventListener('click', clear);

      const renderResults = (places) => {
        spinner.style.display = 'none';
        if (!places || places.length === 0) {
          results.innerHTML = `<div style="padding:13px 15px;font-size:12px;color:#475569;">No results found in India</div>`;
          results.style.display = 'block'; return;
        }
        const emojiFor = p =>
          p.type === 'administrative' ? '🏙️' :
          p.class === 'railway'       ? '🚉' :
          p.class === 'highway'       ? '🛣️' :
          p.class === 'amenity'       ? '🏛️' : '📍';

        results.innerHTML = places.map((p, i) => {
          const parts = p.display_name.split(',');
          return `<div data-i="${i}" style="padding:10px 14px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.05);display:flex;gap:9px;align-items:flex-start;transition:background .12s">
            <span style="margin-top:2px;flex-shrink:0;font-size:13px">${emojiFor(p)}</span>
            <div><div style="font-size:12.5px;font-weight:600;color:#e2e8f0;line-height:1.35">${parts[0].trim()}</div>
            <div style="font-size:11px;color:#64748b;margin-top:2px">${parts.slice(1,3).join(', ').trim()}</div></div>
          </div>`;
        }).join('');
        results.style.display = 'block';

        results.querySelectorAll('[data-i]').forEach(el => {
          el.addEventListener('mouseenter', () => el.style.background = 'rgba(59,130,246,0.14)');
          el.addEventListener('mouseleave', () => el.style.background = '');
          el.addEventListener('click', () => {
            const place = places[+el.getAttribute('data-i')];
            const lat = parseFloat(place.lat), lon = parseFloat(place.lon);
            if (place.boundingbox) {
              const bb = place.boundingbox;
              map.flyToBounds(
                Lf.latLngBounds([+bb[0], +bb[2]], [+bb[1], +bb[3]]),
                { padding: [40, 40], maxZoom: CITY_ZOOM, duration: 1.2 }
              );
            } else {
              map.flyTo([lat, lon], CITY_ZOOM, { animate: true, duration: 1.2 });
            }
            input.value = place.display_name.split(',')[0];
            clearBtn.style.display = 'block';
            results.style.display = 'none';
          });
        });
      };

      input.addEventListener('input', () => {
        clearTimeout(timer);
        const q = input.value.trim();
        clearBtn.style.display = q ? 'block' : 'none';
        if (q.length < 2) { results.style.display = 'none'; results.innerHTML = ''; return; }
        spinner.style.display = 'inline';
        timer = setTimeout(async () => { renderResults(await searchLocation(q)); }, 360);
      });

      document.addEventListener('click', e => {
        if (!wrapper.contains(e.target)) results.style.display = 'none';
      });

      return wrapper;
    },
    onRemove() { _searchControlIds.delete(controlId); },
  });

  new Ctrl({ position: 'topleft' }).addTo(map);
}

// ── Main component ────────────────────────────────────────────────────────────
const LiveMap = ({
  buses = [],
  stops = [],
  routePolyline = null,
  trackingBusId = null,
  height = '500px',
  showUserLocation = true,
  driverLocation = null,
  allRoutes = [],
  pickStopMode = false,
  onStopPicked = null,
  pickedStops = [],
  defaultLayer = 'Google Maps 🗺️',
  onFocusChange = null,
  focusedBusId = null,
  focusedRouteId = null,
  // NEW — override defaults for institution-specific deployments
  initialCenter = INDIA_CENTER,
  initialZoom   = INDIA_ZOOM,
  // NEW — enable shortest path optimizer panel
  showShortestPath = false,
}) => {
  const containerRef    = useRef(null);
  const mapRef          = useRef(null);
  const tileRef         = useRef(null);
  const currentTileRef  = useRef(defaultLayer);
  const layerCtrlRef    = useRef(null);
  const busMarkersRef   = useRef({});
  const routeLayersRef  = useRef({});
  const stopLayersRef   = useRef([]);
  const userMarkerRef   = useRef(null);
  const driverMarkerRef = useRef(null);
  const watchRef        = useRef(null);
  const pickedLayersRef = useRef([]);
  const activeFocusRef  = useRef(null);
  const roadPtsRef      = useRef({});
  const ctrlIdRef       = useRef(`map-${Math.random().toString(36).slice(2,7)}`);

  // Shortest path state
  const [spState, setSpState] = useState({ loading: false, result: null, error: null });
  const spLayerRef = useRef(null); // Leaflet layer for optimized path

  function setRouteOpacity(layers, mode) {
    if (!layers) return;
    const { line, bgLine, startM, endM, stopMs } = layers;
    const lineOp = mode === 'focused' ? 1 : mode === 'faded' ? 0.06 : 0.5;
    const bgOp   = mode === 'focused' ? 0.2 : mode === 'faded' ? 0.02 : 0.1;
    const show   = mode !== 'faded';
    try {
      line?.setStyle({ opacity: lineOp });
      bgLine?.setStyle({ opacity: bgOp });
      const op = show ? '' : '0';
      stopMs?.forEach(m => { try { m.getElement().style.opacity = op; } catch {} });
      try { startM.getElement().style.opacity = show ? '' : '0'; } catch {}
      try { endM.getElement().style.opacity   = show ? '' : '0'; } catch {}
    } catch {}
  }

  const initMap = useCallback((Lf) => {
    if (!containerRef.current || mapRef.current) return;

    // ── No maxBounds: fully scrollable, no snap-back ──────────────────────────
    const map = Lf.map(containerRef.current, {
      center:      initialCenter,
      zoom:        initialZoom,
      minZoom:     MIN_ZOOM,
      maxZoom:     MAX_ZOOM,
      zoomControl: true,
      // maxBounds intentionally omitted — free panning anywhere
    });

    const tl = TILES[defaultLayer] || TILES['Google Maps 🗺️'];
    tileRef.current = Lf.tileLayer(tl.url, {
      attribution: tl.attr,
      maxZoom:     tl.maxZoom,
      subdomains:  tl.subdomains || 'abc',
    }).addTo(map);

    mapRef.current = map;

    // Search widget (topleft, below zoom control)
    buildSearchControl(map, Lf, ctrlIdRef.current);

    if (pickStopMode && onStopPicked) {
      map.on('click', e => onStopPicked({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }));
      map.getContainer().style.cursor = 'crosshair';
      return;
    }
    map.on('click', () => { if (activeFocusRef.current) clearFocus(); });
  }, []); // eslint-disable-line

  useEffect(() => {
    loadLeaflet(initMap);
    return () => {
      Object.values(busMarkersRef.current).forEach(e => e.animator?.destroy());
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; }
      if (watchRef.current) navigator.geolocation.clearWatch(watchRef.current);
      // Clean up search control DOM
      const el = document.getElementById(`map-search-ctrl-${ctrlIdRef.current}`);
      if (el) el.remove();
      _searchControlIds.delete(ctrlIdRef.current);
    };
  }, []); // eslint-disable-line

  // ── Shortest Path computation ─────────────────────────────────────────────
  const runShortestPath = useCallback(async () => {
    const allStops = safeArray(stops).length > 0 ? safeArray(stops)
      : safeArray(allRoutes).flatMap(r => safeArray(r.stops));
    if (allStops.length < 2) {
      setSpState({ loading: false, result: null, error: 'Need at least 2 stops to optimize.' });
      return;
    }
    setSpState({ loading: true, result: null, error: null });
    try {
      const result = await optimizeRouteStops(allStops);
      setSpState({ loading: false, result, error: null });
    } catch (e) {
      setSpState({ loading: false, result: null, error: 'Optimization failed. Try again.' });
    }
  }, [stops, allRoutes]);

  // Draw optimized path on map when result changes
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady) return;
    // Remove previous layer
    if (spLayerRef.current) {
      try { spLayerRef.current.forEach(l => l.remove()); } catch {}
      spLayerRef.current = null;
    }
    if (!spState.result) return;
    const { orderedStops, roadPolyline } = spState.result;
    const layers = [];

    // Draw the optimized road polyline
    if (roadPolyline && roadPolyline.length > 1) {
      layers.push(
        L.polyline(roadPolyline, { color: '#a855f7', weight: 6, opacity: 0.9, dashArray: null })
          .addTo(mapRef.current)
          .bindPopup('⚡ Shortest optimized path')
      );
      // Glow effect
      layers.push(
        L.polyline(roadPolyline, { color: '#e879f9', weight: 14, opacity: 0.18 })
          .addTo(mapRef.current)
      );
    }

    // Ordered stop markers with sequence numbers
    orderedStops.forEach((stop, i) => {
      if (!stop?.lat || !stop?.lng) return;
      layers.push(
        L.marker([stop.lat, stop.lng], {
          icon: circleIcon(i === 0 ? '#22c55e' : i === orderedStops.length - 1 ? '#ef4444' : '#a855f7', 28, (i + 1).toString()),
          zIndexOffset: 800,
        })
          .addTo(mapRef.current)
          .bindPopup(`<b>Stop ${i + 1}: ${stop.name || 'Stop'}</b><br>${i === 0 ? '🟢 Start' : i === orderedStops.length - 1 ? '🔴 End' : '🟣 Via'}`)
      );
    });

    spLayerRef.current = layers;

    // Fit bounds to optimized path
    if (roadPolyline && roadPolyline.length > 1) {
      try {
        mapRef.current.fitBounds(L.latLngBounds(roadPolyline), { padding: [40, 40] });
      } catch {}
    }
  }, [spState.result]); // eslint-disable-line

  // Tile switcher control  
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady || layerCtrlRef.current) return;
    const Ctrl = L.Control.extend({
      onAdd(map) {
        const div = L.DomUtil.create('div');
        div.style.cssText = 'padding:4px;';
        L.DomEvent.disableClickPropagation(div);
        const render = () => {
          div.innerHTML = Object.keys(TILES).map(name =>
            `<button data-l="${name}" style="display:block;width:100%;padding:5px 10px;margin-bottom:2px;background:${currentTileRef.current===name?'#3b82f6':'rgba(15,23,42,0.88)'};color:#fff;border:1px solid rgba(255,255,255,0.18);border-radius:5px;cursor:pointer;font-size:11px;font-family:sans-serif;text-align:left;white-space:nowrap">${name}</button>`
          ).join('');
          div.querySelectorAll('button').forEach(btn => {
            btn.onclick = () => {
              const n = btn.getAttribute('data-l'), t = TILES[n];
              if (tileRef.current) map.removeLayer(tileRef.current);
              tileRef.current = L.tileLayer(t.url, {
                attribution: t.attr,
                maxZoom:     t.maxZoom,
                subdomains:  t.subdomains || 'abc',
              }).addTo(map);
              currentTileRef.current = n; render();
            };
          });
        };
        render(); return div;
      }, onRemove() {},
    });
    layerCtrlRef.current = new Ctrl({ position: 'topright' }).addTo(mapRef.current);
  });

  // User location
  useEffect(() => {
    if (!showUserLocation || !navigator.geolocation) return;
    const tid = setTimeout(() => {
      if (!mapRef.current || !L) return;
      watchRef.current = navigator.geolocation.watchPosition(
        pos => {
          const ll = [pos.coords.latitude, pos.coords.longitude];
          if (!userMarkerRef.current) {
            userMarkerRef.current = L.marker(ll, { icon: userDot(), zIndexOffset: 1000 })
              .addTo(mapRef.current).bindTooltip('📍 You', { permanent: false, direction: 'top' });
          } else { userMarkerRef.current.setLatLng(ll); }
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 10000 }
      );
    }, 800);
    return () => { clearTimeout(tid); if (watchRef.current) navigator.geolocation.clearWatch(watchRef.current); };
  }, [showUserLocation]);

  // Driver marker
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady || !driverLocation) return;
    const ll = [driverLocation.lat, driverLocation.lng];
    if (!driverMarkerRef.current) {
      driverMarkerRef.current = L.marker(ll, {
        icon: L.divIcon({ html: '<div style="width:26px;height:26px;border-radius:50%;background:#f59e0b;border:3px solid #fff;display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,0.5)">🧑</div>', iconSize:[26,26], iconAnchor:[13,13], className:'' }),
        zIndexOffset: 900,
      }).addTo(mapRef.current).bindTooltip('🧑 You (Driver)', { permanent: false });
    } else { driverMarkerRef.current.setLatLng(ll); }
  }, [driverLocation]);

  const clearFocus = useCallback(() => {
    activeFocusRef.current = null;
    onFocusChange?.(null);
    Object.values(routeLayersRef.current).forEach(l => setRouteOpacity(l, 'overview'));
    Object.values(busMarkersRef.current).forEach(m => {
      try { m.marker.getElement().style.opacity = ''; } catch {}
    });
  }, [onFocusChange]);

  const focusRoute = useCallback((routeId) => {
    const isSame = activeFocusRef.current?.type === 'route' && String(activeFocusRef.current.id) === String(routeId);
    if (isSame) { clearFocus(); return; }
    activeFocusRef.current = { type: 'route', id: String(routeId) };
    onFocusChange?.({ type: 'route', id: String(routeId) });
    Object.entries(routeLayersRef.current).forEach(([rid, layers]) => {
      setRouteOpacity(layers, String(rid) === String(routeId) ? 'focused' : 'faded');
    });
    Object.entries(busMarkersRef.current).forEach(([, m]) => {
      const onRoute = String(m.busData?.assignedRoute?.id) === String(routeId)
                   || String(m.busData?.assignedRouteId)   === String(routeId);
      try { m.marker.getElement().style.opacity = onRoute ? '' : '0.06'; } catch {}
    });
    try {
      const bounds = routeLayersRef.current[String(routeId)]?.line?.getBounds();
      if (bounds?.isValid()) mapRef.current.fitBounds(bounds, { padding: [40,40] });
    } catch {}
  }, [clearFocus, onFocusChange]);

  const focusBus = useCallback((busId, busData) => {
    const isSame = activeFocusRef.current?.type === 'bus' && String(activeFocusRef.current.id) === String(busId);
    if (isSame) { clearFocus(); return; }
    activeFocusRef.current = { type: 'bus', id: String(busId) };
    onFocusChange?.({ type: 'bus', id: String(busId) });
    const routeId = String(busData?.assignedRoute?.id || busData?.assignedRouteId || '');
    Object.entries(routeLayersRef.current).forEach(([rid, layers]) => {
      setRouteOpacity(layers, rid === routeId ? 'focused' : 'faded');
    });
    Object.entries(busMarkersRef.current).forEach(([bid, m]) => {
      try { m.marker.getElement().style.opacity = bid === String(busId) ? '' : '0.06'; } catch {}
    });
    const loc = busData?.lastLocation;
    if (loc?.lat && mapRef.current) mapRef.current.setView([loc.lat, loc.lng], 15, { animate: true });
  }, [clearFocus, onFocusChange]);

  // Build all-routes overview with OSRM routing
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady) return;

    const newIds = new Set(safeArray(allRoutes).map(r => String(r.id)));
    Object.keys(routeLayersRef.current).forEach(rid => {
      if (!newIds.has(rid)) {
        const lyr = routeLayersRef.current[rid];
        [lyr.bgLine, lyr.line, lyr.startM, lyr.endM, ...(lyr.stopMs||[])].forEach(l => { try { l?.remove(); } catch {} });
        delete routeLayersRef.current[rid];
      }
    });

    safeArray(allRoutes).forEach(async (route, ri) => {
      const rid   = String(route.id);
      const stps  = safeArray(route.stops);
      if (stps.length < 2) return;
      const sorted = [...stps].sort((a,b) => (a.order||0)-(b.order||0));
      const waypts = sorted.map(s => [s.lat, s.lng]);
      const color  = route.color || ROUTE_COLORS[ri % ROUTE_COLORS.length];

      let roadPts = roadPtsRef.current[rid];
      if (!roadPts) {
        roadPts = await fetchRoadRoute(waypts);
        roadPtsRef.current[rid] = roadPts;
      }
      if (!mapRef.current || !L) return;
      const pts = roadPts || waypts;

      if (routeLayersRef.current[rid]) {
        try { routeLayersRef.current[rid].line.setLatLngs(pts); routeLayersRef.current[rid].bgLine.setLatLngs(pts); } catch {}
        return;
      }

      const bgLine = L.polyline(pts, { color, weight: 12, opacity: 0.10 }).addTo(mapRef.current);
      const line   = L.polyline(pts, { color, weight: 4.5, opacity: 0.5 }).addTo(mapRef.current);
      [bgLine, line].forEach(l => l.on('click', e => { L.DomEvent.stopPropagation(e); focusRoute(rid); }));

      const startM = L.marker(pts[0], { icon: circleIcon(color, 24, 'S'), zIndexOffset: 200 })
        .addTo(mapRef.current)
        .bindPopup(`<b>${route.routeName}</b><br>${route.routeNumber}${route.startTime ? ' · ' + route.startTime : ''}`)
        .on('click', e => { L.DomEvent.stopPropagation(e); focusRoute(rid); });
      const endM = L.marker(pts[pts.length-1], { icon: circleIcon(color, 24, 'E'), zIndexOffset: 200 })
        .addTo(mapRef.current)
        .bindPopup(`<b>${route.routeName}</b><br>🏁 Terminus`)
        .on('click', e => { L.DomEvent.stopPropagation(e); focusRoute(rid); });

      const stopMs = sorted.map(stop => {
        try {
          return L.circleMarker([stop.lat, stop.lng], { radius:5, color, fillColor:color, fillOpacity:0.85, weight:2 })
            .addTo(mapRef.current)
            .bindPopup(`<b>📍 ${stop.name}</b><br>${route.routeNumber} · ⏰ ${stop.scheduledArrival || '—'}`)
            .on('click', e => { L.DomEvent.stopPropagation(e); focusRoute(rid); });
        } catch { return null; }
      }).filter(Boolean);

      routeLayersRef.current[rid] = { bgLine, line, startM, endM, stopMs, color };

      if (activeFocusRef.current) {
        const isActive = activeFocusRef.current.type === 'route' && activeFocusRef.current.id === rid;
        setRouteOpacity(routeLayersRef.current[rid], isActive ? 'focused' : 'faded');
      }
    });
  }, [allRoutes, focusRoute]); // eslint-disable-line

  // Single-route stops (non-overview mode)
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady) return;
    stopLayersRef.current.forEach(l => { try { l.remove(); } catch {} });
    stopLayersRef.current = [];
    const stopsArr = safeArray(stops);
    stopsArr.forEach(stop => {
      try {
        const m = L.marker([stop.lat, stop.lng], { icon: circleIcon('#f59e0b', 30, stop.order?.toString() || '') })
          .addTo(mapRef.current)
          .bindPopup(`<div style="min-width:150px"><b>📍 ${stop.name}</b><br>Stop #${stop.order}${stop.scheduledArrival?`<br>⏰ ${stop.scheduledArrival}`:''}${stop.geofenceRadius?`<br>📡 ${stop.geofenceRadius}m`:''}</div>`);
        const c = L.circle([stop.lat, stop.lng], { radius: stop.geofenceRadius||150, color:'#f59e0b', fillColor:'#f59e0b', fillOpacity:0.07, weight:1, dashArray:'4 4' }).addTo(mapRef.current);
        stopLayersRef.current.push(m, c);
      } catch {}
    });
    if (safeArray(allRoutes).length === 0) {
      const sorted = [...stopsArr].sort((a,b)=>(a.order||0)-(b.order||0));
      const pts = routePolyline || (sorted.length>1 ? sorted.map(s=>[s.lat,s.lng]) : null);
      if (pts) {
        try {
          const line = L.polyline(pts, { color:'#3b82f6', weight:5, opacity:0.8 }).addTo(mapRef.current);
          stopLayersRef.current.push(line);
        } catch {}
      }
    }
  }, [stops, routePolyline, allRoutes]);

  // Bus markers + GPS animation
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady) return;
    const busArr = Array.isArray(buses) ? buses : [];

    Object.keys(busMarkersRef.current).forEach(id => {
      if (!busArr.find(b => String(b.id) === id)) {
        try { busMarkersRef.current[id].animator?.destroy(); busMarkersRef.current[id].marker?.remove(); } catch {}
        delete busMarkersRef.current[id];
      }
    });

    busArr.forEach(async bus => {
      try {
        const loc = bus.lastLocation;
        if (!loc?.lat || !loc?.lng) return;
        const id        = String(bus.id);
        const isTracked = String(bus.id) === String(trackingBusId);
        const routeId   = String(bus.assignedRoute?.id || bus.assignedRouteId || '');
        const color     = bus.assignedRoute?.color || routeLayersRef.current[routeId]?.color || '#22c55e';
        const ll        = [loc.lat, loc.lng];

        const makePopup = () => `<div style="min-width:185px;font-family:sans-serif">
          <b style="font-size:14px">🚌 ${bus.busNumber}</b><br>
          ${bus.isOnTrip ? '<span style="color:#22c55e">🟢 On Trip</span>' : '<span style="color:#888">⚪ Idle</span>'}<br>
          🚀 <b>${loc.speed || 0} km/h</b>
          ${bus.assignedRoute?.routeName ? `<br>🗺️ ${bus.assignedRoute.routeName}` : ''}
          ${bus.assignedDriver?.name ? `<br>👤 ${bus.assignedDriver.name}` : ''}
          ${loc.timestamp ? `<br>🕐 ${new Date(loc.timestamp).toLocaleTimeString()}` : ''}
          <br><small style="color:#aaa;font-size:11px">Click to focus • click again to clear</small>
        </div>`;

        if (busMarkersRef.current[id]) {
          const entry = busMarkersRef.current[id];
          entry.busData = bus;
          entry.marker.setIcon(busIcon(loc.heading || 0, isTracked, color));
          entry.marker.getPopup()?.setContent(makePopup());
          if (entry.animator?.path?.length > 0) {
            entry.animator.nudge({ lat: loc.lat, lng: loc.lng });
          } else {
            entry.marker.setLatLng(ll);
          }
        } 
        else {
        const marker = L.marker(ll, { icon: busIcon(loc.heading||0, isTracked, color), zIndexOffset: 500 })
          .addTo(mapRef.current)
          .bindPopup(makePopup())
          .on('click', e => { L.DomEvent.stopPropagation(e); focusBus(id, bus); });

        const animator = new GPSAnimator(marker);
        busMarkersRef.current[id] = { marker, animator, busData: bus, routeId };

        if (routeId && roadPtsRef.current[routeId]) {
          animator.setPath(roadPtsRef.current[routeId], { lat: loc.lat, lng: loc.lng });
          animator.start();
        } else if (routeId) {
          const routeObj = safeArray(allRoutes).find(r => String(r.id) === routeId);
          if (routeObj) {
            const stps = safeArray(routeObj.stops).sort((a,b)=>(a.order||0)-(b.order||0));
            if (stps.length >= 2) {
              fetchRoadRoute(stps.map(s=>[s.lat,s.lng])).then(pts => {
                if (!pts || !busMarkersRef.current[id]) return;
                roadPtsRef.current[routeId] = pts;
                busMarkersRef.current[id].animator.setPath(pts, { lat: loc.lat, lng: loc.lng });
                busMarkersRef.current[id].animator.start();
              });
            }
          }
        }
        }

        if (isTracked) mapRef.current.panTo(ll, { animate: true, duration: 0.5 });

        if (activeFocusRef.current?.type === 'bus') {
          try {
            busMarkersRef.current[id].marker.getElement().style.opacity =
              activeFocusRef.current.id === id ? '' : '0.06';
          } catch {}
        }
      } catch {}
    });
  }, [buses, trackingBusId, allRoutes, focusBus]); // eslint-disable-line

  // External focus props
  useEffect(() => {
    if (!_leafletReady) return;
    if (focusedBusId) {
      const bus = buses.find(b => String(b.id) === String(focusedBusId));
      if (bus) focusBus(String(focusedBusId), bus);
    } else if (focusedRouteId) {
      focusRoute(String(focusedRouteId));
    }
  }, [focusedBusId, focusedRouteId]); // eslint-disable-line

  // Admin picked stops
  useEffect(() => {
    if (!mapRef.current || !L || !_leafletReady) return;
    pickedLayersRef.current.forEach(l => { try { l.remove(); } catch {} });
    pickedLayersRef.current = [];
    const pa = Array.isArray(pickedStops) ? pickedStops : [];
    pa.forEach((stop, i) => {
      try {
        const m = L.marker([stop.lat, stop.lng], { icon: circleIcon('#22c55e', 32, (i+1).toString()), draggable:true })
          .addTo(mapRef.current)
          .bindTooltip(stop.name || `Stop ${i+1}`, { permanent:true, direction:'top', offset:[0,-18] });
        pickedLayersRef.current.push(m);
      } catch {}
    });
    if (pa.length > 1) {
      try {
        const line = L.polyline(pa.map(s=>[s.lat,s.lng]), { color:'#22c55e', weight:4, dashArray:'8 5' }).addTo(mapRef.current);
        pickedLayersRef.current.push(line);
        mapRef.current.fitBounds(L.latLngBounds(pa.map(s=>[s.lat,s.lng])), { padding:[40,40] });
      } catch {}
    }
  }, [pickedStops]);

  return (
    <div style={{ width: '100%' }}>
    <div
      ref={containerRef}
      style={{ height, width:'100%', borderRadius:12, overflow:'hidden', border:'1px solid var(--border)', background:'#0f172a' }}
    />
      {/* ── Shortest Path Panel ──────────────────────────────────────────────── */}
      {showShortestPath && (
        <div style={{
          marginTop: 10,
          background: 'rgba(15,23,42,0.92)',
          border: '1px solid rgba(168,85,247,0.35)',
          borderRadius: 10,
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          flexWrap: 'wrap',
          backdropFilter: 'blur(8px)',
        }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 18 }}>⚡</span>
          <span style={{ fontWeight: 700, fontSize: 14, color: '#e2e8f0' }}>Shortest Path Optimizer</span>
        </div>

        <button
          onClick={runShortestPath}
          disabled={spState.loading}
          style={{
            background: spState.loading ? 'rgba(168,85,247,0.3)' : 'rgba(168,85,247,0.85)',
            border: '1px solid #a855f7',
            color: '#fff',
            borderRadius: 7,
            padding: '6px 16px',
            cursor: spState.loading ? 'not-allowed' : 'pointer',
            fontSize: 13,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {spState.loading ? '⏳ Optimizing…' : '🗺️ Find Shortest Route'}
        </button>

        {spState.result && (
          <>
            <div style={{ fontSize: 13, color: '#a855f7', fontWeight: 600 }}>
              📏 {spState.result.totalDistance} km
            </div>
            <div style={{ fontSize: 13, color: '#94a3b8' }}>
              ⏱ ~{spState.result.totalDuration} min
            </div>
            <div style={{ fontSize: 13, color: '#94a3b8' }}>
              📍 {spState.result.orderedStops.length} stops
            </div>
            <div style={{ fontSize: 12, color: '#64748b', flex: 1 }}>
              Order: {spState.result.orderedStops.map(s => s.name || '?').join(' → ')}
            </div>
            <button
              onClick={() => {
                setSpState({ loading: false, result: null, error: null });
                if (spLayerRef.current) {
                  try { spLayerRef.current.forEach(l => l.remove()); } catch {}
                  spLayerRef.current = null;
                }
              }}
              style={{ background: 'none', border: '1px solid #334155', color: '#94a3b8', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 12 }}
            >✕ Clear</button>
          </>
        )}

        {spState.error && (
          <div style={{ fontSize: 13, color: '#ef4444' }}>⚠️ {spState.error}</div>
        )}

        {!spState.result && !spState.loading && !spState.error && (
          <div style={{ fontSize: 12, color: '#64748b' }}>
            Optimizes stop visit order using OSRM real-road routing (TSP)
          </div>
        )}
        </div>
      )}
    </div>
  );
};

export default LiveMap;

