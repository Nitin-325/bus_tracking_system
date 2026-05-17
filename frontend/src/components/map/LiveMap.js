import React, { useEffect, useRef, useState, useCallback } from 'react';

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
// POLYLINE DECODER
// ─────────────────────────────────────────────────────────────────────────────
function decodePolyline(encoded) {
  if (!encoded) return [];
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

// ─────────────────────────────────────────────────────────────────────────────
// PARSING HELPERS
// ─────────────────────────────────────────────────────────────────────────────
const parseStops = (rawStops) => {
  if (!rawStops) return [];
  let parsed = [];
  if (typeof rawStops === 'string') {
    try { parsed = JSON.parse(rawStops); } catch { parsed = []; }
  } else if (Array.isArray(rawStops)) {
    parsed = rawStops;
  }
  return parsed.map((s, idx) => ({
    name: s.name || s.stopName || `Stop ${s.order || idx + 1}`,
    lat: parseFloat(s.lat ?? s.latitude),
    lng: parseFloat(s.lng ?? s.longitude),
    order: s.order || idx + 1,
    scheduledArrival: s.scheduledArrival || s.arrivalTime || null,
    geofenceRadius: s.geofenceRadius || 150
  })).filter(s => !isNaN(s.lat) && !isNaN(s.lng));
};

// ─────────────────────────────────────────────────────────────────────────────
// CUSTOM SVG ICONS
// ─────────────────────────────────────────────────────────────────────────────
function makeBusIcon(bearing = 0, color = '#22c55e', isTracked = false) {
  const size = isTracked ? 44 : 36, h = size / 2;
  const pulse = isTracked
    ? `<circle cx="${h}" cy="${h}" r="${h - 4}" fill="none" stroke="${color}" stroke-width="2.5" opacity="0.8">
         <animate attributeName="r" from="${h-4}" to="${h+10}" dur="1.2s" repeatCount="indefinite"/>
         <animate attributeName="opacity" from="0.8" to="0" dur="1.2s" repeatCount="indefinite"/>
       </circle>`
    : '';
  return window.L?.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" style="filter:drop-shadow(0 3px 8px rgba(0,0,0,.6))">
      ${pulse}
      <g transform="rotate(${bearing},${h},${h})">
        <rect x="${h-8}" y="${h-12}" width="16" height="22" rx="4" fill="${color}" stroke="#fff" stroke-width="2"/>
        <rect x="${h-5}" y="${h-10}" width="4" height="4" rx="1" fill="rgba(255,255,255,.9)"/>
        <rect x="${h+1}" y="${h-10}" width="4" height="4" rx="1" fill="rgba(255,255,255,.9)"/>
        <rect x="${h-5}" y="${h-3}" width="10" height="5" rx="1" fill="rgba(255,255,255,.4)"/>
        <polygon points="${h-4},${h-14} ${h+4},${h-14} ${h},${h-18}" fill="#fff" opacity="0.9"/>
      </g></svg>`,
    iconSize: [size, size], iconAnchor: [h, h], popupAnchor: [0, -(h + 4)], className: '',
  });
}

function makeStopIcon(color = '#f59e0b', order = 1, isHighlighted = false) {
  const size = isHighlighted ? 28 : 22, radius = size / 2;
  const border = isHighlighted ? '3px solid #fff' : '2px solid #fff';
  const shadow = isHighlighted ? '0 3px 8px rgba(0,0,0,0.5)' : '0 2px 5px rgba(0,0,0,0.3)';
  return window.L?.divIcon({
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:${border};display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:#fff;box-shadow:${shadow};font-family:'Space Grotesk',sans-serif;transition:all 0.15s">${order}</div>`,
    iconSize: [size, size], iconAnchor: [radius, radius], popupAnchor: [0, -radius], className: '',
  });
}

function makeUserIcon() {
  return window.L?.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30">
      <circle cx="15" cy="15" r="7" fill="#3b82f6" stroke="#fff" stroke-width="2.5" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,.4))"/>
      <circle cx="15" cy="15" r="13" fill="none" stroke="#3b82f6" stroke-width="2" opacity="0.4">
        <animate attributeName="r" from="7" to="14" dur="1.8s" repeatCount="indefinite"/>
        <animate attributeName="opacity" from="0.4" to="0" dur="1.8s" repeatCount="indefinite"/>
      </circle></svg>`,
    iconSize: [30, 30], iconAnchor: [15, 15], className: '',
  });
}

function makeDriverIcon() {
  return window.L?.divIcon({
    html: `<div style="width:32px;height:32px;border-radius:50%;background:#ef4444;border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 3px 8px rgba(0,0,0,0.4)">👨‍✈️</div>`,
    iconSize: [32, 32], iconAnchor: [16, 16], popupAnchor: [0, -18], className: '',
  });
}

const DEFAULT_CENTER = [18.5204, 73.8567]; // Pune, India

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT MAIN
// ─────────────────────────────────────────────────────────────────────────────
const LiveMap = ({
  buses = [],
  stops = [],
  routePolyline = null,
  trackingBusId = null,
  height = '500px',
  // Advanced props passed by dashboard/admin pages
  allRoutes = [],
  onFocusChange = null,
  focusedBusId = null,
  focusedRouteId = null,
  pickedStops = [],
  pickStopMode = false,
  onStopPicked = null,
  showUserLocation = false,
  defaultLayer = 'Dark Mode 🌃',
  driverLocation = null
}) => {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [userPos, setUserPos] = useState(null);

  // Layers and Markers Refs to manage dynamic updates
  const busMarkersRef = useRef({});
  const stopMarkersRef = useRef({});
  const pickedStopMarkersRef = useRef([]);
  const routeLayersRef = useRef({});
  const userMarkerRef = useRef(null);
  const driverMarkerRef = useRef(null);
  const currentTileRef = useRef(null);

  // Get user geolocation
  useEffect(() => {
    if (showUserLocation && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setUserPos([pos.coords.latitude, pos.coords.longitude]),
        () => {},
        { enableHighAccuracy: true }
      );
    }
  }, [showUserLocation]);

  // Handle map click for PickStopMode
  const onMapClick = useCallback((e) => {
    if (!pickStopMode || !onStopPicked) return;
    const name = window.prompt('Enter stop name:');
    if (name) {
      onStopPicked({ name, lat: e.latlng.lat, lng: e.latlng.lng });
    }
  }, [pickStopMode, onStopPicked]);

  // Leaflet initialization
  useEffect(() => {
    loadLeaflet((Lf) => {
      if (!containerRef.current || mapRef.current) return;

      const map = Lf.map(containerRef.current, {
        center: DEFAULT_CENTER,
        zoom: 13,
        zoomControl: true,
        attributionControl: false
      });

      // CartoDB Dark Matter tile layer (Premium Dark Mode)
      const darkTiles = Lf.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 20
      });

      // Google Roadmap tile layer
      const streetTiles = Lf.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
        maxZoom: 20,
        subdomains: '0123'
      });

      // Google Satellite tile layer
      const satelliteTiles = Lf.tileLayer('https://mt{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}', {
        maxZoom: 20,
        subdomains: '0123'
      });

      // Set default tile
      if (defaultLayer.includes('Dark') || defaultLayer.includes('dark')) {
        darkTiles.addTo(map);
        currentTileRef.current = darkTiles;
      } else if (defaultLayer.includes('Satellite') || defaultLayer.includes('satellite')) {
        satelliteTiles.addTo(map);
        currentTileRef.current = satelliteTiles;
      } else {
        streetTiles.addTo(map);
        currentTileRef.current = streetTiles;
      }

      // Add a custom styled layer switcher widget
      const LayerSwitcher = Lf.Control.extend({
        onAdd() {
          const div = Lf.DomUtil.create('div');
          div.style.cssText = 'display:flex;flex-direction:column;gap:4px;box-shadow:0 2px 6px rgba(0,0,0,0.3);';
          Lf.DomEvent.disableClickPropagation(div);

          const layers = [
            ['Dark Mode 🌃', darkTiles],
            ['Street Map 🗺️', streetTiles],
            ['Satellite 🛰️', satelliteTiles]
          ];

          let activeIndex = defaultLayer.includes('Dark') ? 0 : defaultLayer.includes('Satellite') ? 2 : 1;

          const render = () => {
            div.innerHTML = layers.map((l, i) =>
              `<button style="padding:5px 10px;background:${i === activeIndex ? 'var(--accent, #3b82f6)' : 'rgba(15,23,42,0.9)'};color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:6px;cursor:pointer;font-size:11px;font-family:'Space Grotesk',sans-serif;white-space:nowrap;width:100%">${l[0]}</button>`
            ).join('');

            div.querySelectorAll('button').forEach((btn, idx) => {
              btn.onclick = () => {
                map.removeLayer(currentTileRef.current);
                layers[idx][1].addTo(map);
                currentTileRef.current = layers[idx][1];
                activeIndex = idx;
                render();
              };
            });
          };

          render();
          return div;
        }
      });

      new LayerSwitcher({ position: 'topright' }).addTo(map);

      mapRef.current = map;
      setMapReady(true);
    });

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        setMapReady(false);
      }
    };
  }, [defaultLayer]);

  // Bind map click handler
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    mapRef.current.off('click');
    mapRef.current.on('click', onMapClick);
  }, [mapReady, onMapClick]);

  // Render pickedStops (Admin Route Builder click-to-add stop list)
  useEffect(() => {
    if (!mapReady || !L_REF) return;
    
    // Clear old picked stop markers
    pickedStopMarkersRef.current.forEach(m => m.remove());
    pickedStopMarkersRef.current = [];

    pickedStops.forEach((stop, i) => {
      const m = L_REF.marker([stop.lat, stop.lng], {
        icon: makeStopIcon('var(--accent, #3b82f6)', i + 1, true),
        zIndexOffset: 200
      })
        .addTo(mapRef.current)
        .bindPopup(`<b>📍 Stop ${i + 1}</b><br>${stop.name}`);
      
      pickedStopMarkersRef.current.push(m);
    });
  }, [mapReady, pickedStops]);

  // Render route polylines and geofences
  useEffect(() => {
    if (!mapReady || !L_REF) return;

    // Clear old route layers
    Object.values(routeLayersRef.current).forEach(layers => {
      layers.bg.remove();
      layers.line.remove();
    });
    routeLayersRef.current = {};

    // Get combined routes
    const routesToDraw = [...allRoutes];
    if (routePolyline) {
      routesToDraw.push({
        id: 'single_polyline',
        color: '#3b82f6',
        polyline: routePolyline,
        stops: stops
      });
    }

    routesToDraw.forEach((route) => {
      const rId = route.id || route._id;
      let pts = [];

      if (route.polyline) {
        pts = decodePolyline(route.polyline);
      } else if (route.stops) {
        pts = parseStops(route.stops).map(s => [s.lat, s.lng]);
      }

      if (pts.length < 2) return;

      const color = route.color || '#3b82f6';
      const isFocused = String(focusedRouteId) === String(rId);

      const bg = L_REF.polyline(pts, {
        color,
        weight: isFocused ? 16 : 12,
        opacity: isFocused ? 0.25 : 0.1
      }).addTo(mapRef.current);

      const line = L_REF.polyline(pts, {
        color,
        weight: isFocused ? 5 : 3.5,
        opacity: isFocused ? 0.9 : 0.65
      }).addTo(mapRef.current);

      if (onFocusChange) {
        line.on('click', () => onFocusChange({ type: 'route', id: rId }));
      }

      routeLayersRef.current[rId] = { bg, line };
    });
  }, [mapReady, allRoutes, routePolyline, stops, focusedRouteId, onFocusChange]);

  // Render static stops markers & geofence circles
  useEffect(() => {
    if (!mapReady || !L_REF) return;

    Object.values(stopMarkersRef.current).forEach(layers => {
      layers.marker.remove();
      if (layers.circle) layers.circle.remove();
    });
    stopMarkersRef.current = {};

    const stopsToDraw = [];
    if (stops && stops.length > 0) {
      stopsToDraw.push(...parseStops(stops));
    }

    allRoutes.forEach(r => {
      const parsed = parseStops(r.stops);
      parsed.forEach(s => {
        stopsToDraw.push({ ...s, color: r.color });
      });
    });

    stopsToDraw.forEach((stop, idx) => {
      const key = `${stop.lat}_${stop.lng}`;
      if (stopMarkersRef.current[key]) return; // avoid duplicate pins

      const mColor = stop.color || '#f59e0b';
      const marker = L_REF.marker([stop.lat, stop.lng], {
        icon: makeStopIcon(mColor, stop.order || idx + 1, false),
        zIndexOffset: 100
      })
        .addTo(mapRef.current)
        .bindPopup(`<b>📍 ${stop.name}</b><br>Stop #${stop.order || idx + 1}${stop.scheduledArrival ? `<br>Scheduled: ${stop.scheduledArrival}` : ''}`);

      const circle = L_REF.circle([stop.lat, stop.lng], {
        radius: stop.geofenceRadius || 150,
        fillColor: mColor,
        fillOpacity: 0.05,
        color: mColor,
        opacity: 0.25,
        weight: 1
      }).addTo(mapRef.current);

      stopMarkersRef.current[key] = { marker, circle };
    });
  }, [mapReady, stops, allRoutes]);

  // Render buses markers
  useEffect(() => {
    if (!mapReady || !L_REF) return;

    // Filter buses that don't match the new list and delete them
    const newBusIds = new Set(buses.map(b => String(b.id || b.busId || b._id)));
    Object.keys(busMarkersRef.current).forEach(id => {
      if (!newBusIds.has(id)) {
        busMarkersRef.current[id].remove();
        delete busMarkersRef.current[id];
      }
    });

    buses.forEach((bus) => {
      const bId = String(bus.id || bus.busId || bus._id);
      const loc = bus.lastLocation;
      if (!loc?.lat || !loc?.lng) return;

      const isTracked = String(trackingBusId) === bId || String(focusedBusId) === bId;
      const heading = loc.heading || 0;
      
      // Determine bus route color
      let busColor = '#22c55e';
      if (bus.assignedRouteId) {
        const matchingRoute = allRoutes.find(r => String(r.id || r._id) === String(bus.assignedRouteId));
        if (matchingRoute) busColor = matchingRoute.color;
      }

      const popupContent = `
        <div style="font-family:'Space Grotesk',sans-serif;min-width:180px;padding:2px">
          <div style="font-weight:700;font-size:15px;margin-bottom:6px">🚌 Bus ${bus.busNumber || ''}</div>
          <div style="font-size:12px;color:var(--text-secondary)"><b>Speed:</b> ${Math.round(loc.speed || 0)} km/h</div>
          ${bus.driver ? `<div style="font-size:12px;color:var(--text-secondary)"><b>Driver:</b> ${bus.driver.name}</div>` : ''}
          ${loc.timestamp ? `<div style="font-size:10px;color:var(--text-muted);margin-top:6px">Last updated: ${new Date(loc.timestamp).toLocaleTimeString()}</div>` : ''}
        </div>
      `;

      if (busMarkersRef.current[bId]) {
        busMarkersRef.current[bId].setLatLng([loc.lat, loc.lng]);
        busMarkersRef.current[bId].setIcon(makeBusIcon(heading, busColor, isTracked));
        busMarkersRef.current[bId].getPopup().setContent(popupContent);
      } else {
        const m = L_REF.marker([loc.lat, loc.lng], {
          icon: makeBusIcon(heading, busColor, isTracked),
          zIndexOffset: 500
        })
          .addTo(mapRef.current)
          .bindPopup(popupContent);

        if (onFocusChange) {
          m.on('click', () => onFocusChange({ type: 'bus', id: bId }));
        }

        busMarkersRef.current[bId] = m;
      }

      // Pan map if this bus is being tracked
      if (isTracked && mapRef.current) {
        mapRef.current.panTo([loc.lat, loc.lng], { animate: true, duration: 0.5 });
      }
    });
  }, [mapReady, buses, trackingBusId, focusedBusId, allRoutes, onFocusChange]);

  // Render driver position marker
  useEffect(() => {
    if (!mapReady || !L_REF) return;

    if (driverMarkerRef.current) {
      driverMarkerRef.current.remove();
      driverMarkerRef.current = null;
    }

    if (driverLocation && driverLocation.lat && driverLocation.lng) {
      driverMarkerRef.current = L_REF.marker([driverLocation.lat, driverLocation.lng], {
        icon: makeDriverIcon(),
        zIndexOffset: 600
      })
        .addTo(mapRef.current)
        .bindPopup('<b>👨‍✈️ Driver Location</b><br>Live GPS stream from driver device');
    }
  }, [mapReady, driverLocation]);

  // Render user geolocation marker
  useEffect(() => {
    if (!mapReady || !L_REF) return;

    if (userMarkerRef.current) {
      userMarkerRef.current.remove();
      userMarkerRef.current = null;
    }

    if (userPos) {
      userMarkerRef.current = L_REF.marker(userPos, {
        icon: makeUserIcon(),
        zIndexOffset: 400
      })
        .addTo(mapRef.current)
        .bindPopup('<b>📍 You are here</b>');
    }
  }, [mapReady, userPos]);

  // Autofit / Center logic
  useEffect(() => {
    if (!mapReady || !mapRef.current) return;

    const bounds = [];

    // Include stops (properly parsed and filtered)
    parseStops(stops).forEach(s => {
      if (typeof s.lat === 'number' && typeof s.lng === 'number' && !isNaN(s.lat) && !isNaN(s.lng)) {
        bounds.push([s.lat, s.lng]);
      }
    });
    
    // Include buses
    buses.forEach(b => {
      const lat = parseFloat(b.lastLocation?.lat);
      const lng = parseFloat(b.lastLocation?.lng);
      if (!isNaN(lat) && !isNaN(lng)) {
        bounds.push([lat, lng]);
      }
    });

    // Include picked stops (Admin Route Builder)
    pickedStops.forEach(s => {
      const lat = parseFloat(s.lat ?? s.latitude);
      const lng = parseFloat(s.lng ?? s.longitude);
      if (!isNaN(lat) && !isNaN(lng)) {
        bounds.push([lat, lng]);
      }
    });

    // Include driver location
    if (driverLocation) {
      const lat = parseFloat(driverLocation.lat ?? driverLocation.latitude);
      const lng = parseFloat(driverLocation.lng ?? driverLocation.longitude);
      if (!isNaN(lat) && !isNaN(lng)) {
        bounds.push([lat, lng]);
      }
    }

    // Include user location
    if (userPos) {
      const lat = parseFloat(userPos[0]);
      const lng = parseFloat(userPos[1]);
      if (!isNaN(lat) && !isNaN(lng)) {
        bounds.push([lat, lng]);
      }
    }

    if (bounds.length > 0) {
      const validBounds = bounds.filter(b => b && typeof b[0] === 'number' && typeof b[1] === 'number' && !isNaN(b[0]) && !isNaN(b[1]));
      if (validBounds.length > 0) {
        mapRef.current.fitBounds(validBounds, { padding: [40, 40], maxZoom: 15 });
      }
    }
  }, [mapReady, stops, buses, pickedStops, driverLocation, userPos]);

  return (
    <div style={{ width: '100%', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)' }}>
      <div ref={containerRef} style={{ height, width: '100%', background: '#0f172a' }} />
    </div>
  );
};

export default LiveMap;
