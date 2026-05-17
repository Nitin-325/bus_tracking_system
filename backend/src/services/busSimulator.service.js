/**
 * Advanced Bus Simulator — SSBT's COET, Jalgaon
 *
 * Features:
 *  ✅ Fetches real road paths from OSRM (free, no API key)
 *  ✅ Buses follow actual road curves, turns, traffic circles
 *  ✅ Morning (09:30), Return (10:05), Evening (16:00), Evening Return (16:35)
 *  ✅ Speed varies realistically (15-40 km/h, slows near stops)
 *  ✅ Both forward + reverse route segments
 *  ✅ Emits to Socket.IO every 3 seconds
 */

const https = require('https');
const { getDistance } = require('geolib');
const logger = require('../utils/logger');

let io = null;
let loopTimer = null;
const INTERVAL_MS = 3000;

// State per bus
const busStates = new Map();
// Cache route path for each route to avoid re-fetching
const routePathCache = new Map();

// ── Helpers ───────────────────────────────────────────────────────────────────
function parseStops(stops) {
  if (!stops) return [];
  if (Array.isArray(stops)) return stops;
  try { return JSON.parse(stops); } catch { return []; }
}

function interpolate(a, b, t) {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

function calcHeading(a, b) {
  const dLng = b.lng - a.lng, dLat = b.lat - a.lat;
  return ((Math.atan2(dLng, dLat) * 180 / Math.PI) + 360) % 360;
}

function timeToMinutes(t) {
  if (!t) return 0;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function nowMinutes() {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60;
}

function distanceBetween(a, b) {
  return getDistance({ latitude: a.lat, longitude: a.lng }, { latitude: b.lat, longitude: b.lng });
}

// ── OSRM road path fetch ──────────────────────────────────────────────────────
// OSRM public demo server — returns road-following coordinates
function fetchRoadPath(stops) {
  return new Promise((resolve) => {
    const coords = stops.map(s => `${s.lng},${s.lat}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`;

    const req = https.get(url, { timeout: 5000 }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.routes?.[0]?.geometry?.coordinates) {
            // OSRM returns [lng, lat], convert to {lat, lng}
            const waypoints = parsed.routes[0].geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
            resolve(waypoints);
          } else {
            resolve(stops.map(s => ({ lat: s.lat, lng: s.lng })));
          }
        } catch { resolve(stops.map(s => ({ lat: s.lat, lng: s.lng }))); }
      });
    });
    req.on('error', () => resolve(stops.map(s => ({ lat: s.lat, lng: s.lng }))));
    req.on('timeout', () => { req.destroy(); resolve(stops.map(s => ({ lat: s.lat, lng: s.lng }))); });
  });
}

// ── Build full road path for a route ─────────────────────────────────────────
async function buildRoadPath(routeId, stops) {
  if (routePathCache.has(routeId)) return routePathCache.get(routeId);
  const sorted = [...stops].sort((a, b) => (a.order || 0) - (b.order || 0));
  const path = await fetchRoadPath(sorted);
  routePathCache.set(routeId, path);
  return path;
}

// ── Determine which trip segment is active now ─────────────────────────────────
// Segments: morning_out(09:30-10:00), morning_ret(10:05-10:30),
//           evening_out(16:00-16:30), evening_ret(16:35-17:00)
// In DEMO_MODE: always pick the closest segment and run continuously

function getActiveSegment(startTime) {
  const now = nowMinutes();
  const base = timeToMinutes(startTime); // e.g. 09:30 = 570

  // Check each segment window
  const segments = [
    { name: 'morning_out', start: base,      end: base + 30,  reversed: false },
    { name: 'morning_ret', start: base + 35, end: base + 65,  reversed: true  },
    { name: 'evening_out', start: base + 390, end: base + 420, reversed: false },
    { name: 'evening_ret', start: base + 425, end: base + 455, reversed: true  },
  ];

  // In demo mode: always active — find the nearest segment or loop
  const DEMO = true;
  if (DEMO) {
    const cycle = (now - base) % 120; // repeat every 2 hours
    if (cycle < 0) return { ...segments[0], loopProgress: 0 };
    const idx = Math.floor((cycle / 120) * 4) % 4;
    const seg = segments[idx];
    const segProgress = (cycle % 30) / 30;
    return { ...seg, loopProgress: segProgress };
  }

  for (const seg of segments) {
    if (now >= seg.start && now <= seg.end) {
      return { ...seg, loopProgress: (now - seg.start) / (seg.end - seg.start) };
    }
  }
  return null; // not running
}

// ── Init simulator ────────────────────────────────────────────────────────────
async function initSimulator(socketIO) {
  io = socketIO;

  try {
    const { Bus, Route } = require('../config/database');
    const buses = await Bus.findAll({
      where: { status: 'active' },
      include: [{ model: Route, as: 'assignedRoute' }],
    });

    logger.info(`🚌 Building road paths for ${buses.length} buses...`);

    for (const bus of buses) {
      const route = bus.assignedRoute;
      if (!route) continue;
      const stops = parseStops(route.stops);
      if (stops.length < 2) continue;

      const sorted = [...stops].sort((a, b) => (a.order || 0) - (b.order || 0));

      // Fetch road path asynchronously
      buildRoadPath(route.id, sorted).then(roadPath => {
        const reversePath = [...roadPath].reverse();
        busStates.set(String(bus.id), {
          busId:      String(bus.id),
          busNumber:  bus.busNumber,
          routeId:    String(route.id),
          startTime:  route.startTime || '09:30',
          roadPath,
          reversePath,
          pathLength: roadPath.length,
          ptIdx:      0,          // current point index in path
          ptProgress: 0,          // 0-1 progress to next point
          speedKmh:   25,
          lastAt:     Date.now(),
          reversed:   false,
          dbCounter:  0,
        });
      });
    }

    logger.info(`✅ Bus simulator initialised for ${buses.length} buses`);
    startLoop();
  } catch (err) {
    logger.error('Simulator init error: ' + err.message);
  }
}

function startLoop() {
  if (loopTimer) clearInterval(loopTimer);
  loopTimer = setInterval(tick, INTERVAL_MS);
  logger.info('🔄 Bus simulation loop running');
}

async function tick() {
  if (!io || busStates.size === 0) return;

  const toUpdate = [];

  for (const [busId, state] of busStates.entries()) {
    try {
      const seg = getActiveSegment(state.startTime);
      const path = seg?.reversed ? state.reversePath : state.roadPath;
      if (!path || path.length < 2) continue;

      const elapsed = (Date.now() - state.lastAt) / 1000;
      state.lastAt = Date.now();

      // Determine speed — slower near endpoints
      const relPos = state.ptIdx / path.length;
      const nearStop = relPos < 0.08 || relPos > 0.92;
      const targetSpeed = nearStop ? 12 : (20 + Math.random() * 20);
      state.speedKmh += (targetSpeed - state.speedKmh) * 0.3; // smooth

      const curr = path[state.ptIdx];
      const next = path[Math.min(state.ptIdx + 1, path.length - 1)];

      // Distance to next waypoint
      const legDist = distanceBetween(curr, next) / 1000; // km
      const speed = Math.max(state.speedKmh / 3600, 0.001);
      state.ptProgress += (legDist > 0.001) ? (speed * elapsed) / legDist : 0.1;

      if (state.ptProgress >= 1) {
        state.ptIdx++;
        state.ptProgress = 0;
        if (state.ptIdx >= path.length - 1) {
          // Finished this direction — loop back
          state.ptIdx = 0;
          state.reversed = !state.reversed;
        }
      }

      const pos = interpolate(curr, next, Math.min(state.ptProgress, 1));
      const heading = calcHeading(curr, next);
      const speed_kmh = Math.round(state.speedKmh);
      const ts = new Date().toISOString();

      const payload = { busId, lat: pos.lat, lng: pos.lng, speed: speed_kmh, heading, timestamp: ts };

      // Emit via socket
      io.to(`bus:${busId}`).emit('location_update', payload);
      io.to(`route:${state.routeId}`).emit('location_update', payload);
      io.to('all_buses').emit('location_update', payload);

      // Batch DB updates
      state.dbCounter++;
      if (state.dbCounter % 8 === 0) {
        toUpdate.push({ busId, lat: pos.lat, lng: pos.lng, speed: speed_kmh, heading });
      }
    } catch {}
  }

  // Batch update DB
  if (toUpdate.length > 0) {
    try {
      const { Bus } = require('../config/database');
      for (const u of toUpdate) {
        Bus.update(
          { lastLocation: { lat: u.lat, lng: u.lng, speed: u.speed, heading: u.heading, timestamp: new Date() }, isOnTrip: true, status: 'in_transit' },
          { where: { id: u.busId } }
        ).catch(() => {});
      }
    } catch {}
  }
}

function stopSimulator() {
  if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
}

module.exports = { initSimulator, stopSimulator };
