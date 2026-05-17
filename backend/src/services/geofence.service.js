/**
 * geofence.service.js  (UPDATED)
 *
 * Changes from original:
 *  • Coordinates come from the verified Stops table, not raw JSON in routes.stops
 *  • Stops are cached in memory (refreshed every 5 min) so no DB hit per location update
 *  • Falls back gracefully to inline stop coords if a stop is not in the DB yet
 */

const { getDistance } = require('geolib');
const notificationService = require('./notification.service');
const logger = require('../utils/logger');

const GEOFENCE_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_RADIUS_METERS = 150;

const firedGeofences = new Map();

// ── Stop coordinate cache ─────────────────────────────────────────────────────
// Key: stop nameSlug  →  Value: { lat, lng, geofenceRadius }
let stopCache = new Map();
let cacheLastRefreshed = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

async function refreshStopCache() {
  try {
    // Lazy-require to avoid circular dependency at module load time
    const { Stop } = require('../config/database');
    const stops = await Stop.findAll({ where: { isVerified: true } });
    const fresh = new Map();
    for (const s of stops) {
      fresh.set(s.nameSlug, {
        lat:            parseFloat(s.latitude),
        lng:            parseFloat(s.longitude),
        geofenceRadius: s.geofenceRadius || DEFAULT_RADIUS_METERS,
        name:           s.name,
      });
    }
    stopCache = fresh;
    cacheLastRefreshed = Date.now();
    logger.info(`Stop cache refreshed: ${fresh.size} verified stops loaded.`);
  } catch (err) {
    logger.error(`Stop cache refresh failed: ${err.message}`);
  }
}

async function ensureCacheFresh() {
  if (Date.now() - cacheLastRefreshed > CACHE_TTL_MS) {
    await refreshStopCache();
  }
}

/** Resolve coordinates for a stop: DB-first, fallback to inline JSON coords */
function resolveStopCoords(stop) {
  const slug = stop.name?.toLowerCase().replace(/\s+/g, ' ').trim();
  const cached = stopCache.get(slug);
  if (cached) return cached; // ← verified DB coordinates

  // Fallback: use whatever coords are stored in the route JSON
  logger.warn(`Stop "${stop.name}" not found in verified stop cache; using inline coords.`);
  return {
    lat:            stop.lat,
    lng:            stop.lng,
    geofenceRadius: stop.geofenceRadius || DEFAULT_RADIUS_METERS,
    name:           stop.name,
  };
}

// ── Main geofence check ───────────────────────────────────────────────────────

const checkGeofences = async (bus, { lat, lng }) => {
  try {
    const route = bus.assignedRoute;
    if (!route?.stops?.length) return;

    await ensureCacheFresh();

    const now = Date.now();

    const nearbyStops = route.stops.filter((stop) => {
      const coords = resolveStopCoords(stop);
      if (coords.lat == null || coords.lng == null) return false;

      const dist = getDistance(
        { latitude: lat,       longitude: lng },
        { latitude: coords.lat, longitude: coords.lng },
      );
      return dist <= coords.geofenceRadius;
    });

    await Promise.all(
      nearbyStops.map(async (stop) => {
        const key = `${bus.id}-${stop.order}`;
        const lastFired = firedGeofences.get(key) || 0;
        if (now - lastFired <= GEOFENCE_COOLDOWN_MS) return;

        firedGeofences.set(key, now);
        logger.info(`Geofence triggered: Bus ${bus.busNumber} at stop "${stop.name}"`);

        await notificationService.sendToRoute(bus.assignedRouteId ?? bus.assignedRoute, {
          title: '📍 Bus Arriving Soon',
          body:  `Bus ${bus.busNumber} is arriving at ${stop.name}. Please be ready!`,
          type:  'arrival',
          data:  {
            busId:     bus.id.toString(),
            stopName:  stop.name,
            stopOrder: String(stop.order),
          },
        });
      }),
    );
  } catch (err) {
    logger.error(`Geofence check error: ${err.message}`);
  }
};

// Periodic cleanup of stale geofence entries
setInterval(() => {
  const now = Date.now();
  for (const [key, ts] of firedGeofences.entries()) {
    if (now - ts > GEOFENCE_COOLDOWN_MS * 2) firedGeofences.delete(key);
  }
}, 10 * 60 * 1000);

module.exports = { checkGeofences, refreshStopCache };
