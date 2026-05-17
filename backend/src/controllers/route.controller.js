/**
 * route.controller.js
 *
 * Supports TWO stop formats in one API:
 *
 *  Format A — map-click inline coords (existing AdminDashboard workflow):
 *    stops: [{ name, lat, lng, order, scheduledArrival?, geofenceRadius? }]
 *    → auto find-or-create a Stop record, then save as stopId reference
 *
 *  Format B — Stop Manager pre-created stops (RouteBuilder workflow):
 *    stops: [{ stopId, order, scheduledArrival?, geofenceRadius? }]
 *    → validate stopId exists, resolve lat/lng from DB
 *
 * Either way, the Route record always stores only stopId references.
 * Lat/lng is ALWAYS read from the Stop table — single source of truth.
 */

const { Route, Stop, Op } = require('../config/database');
const AppError   = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');
const axios      = require('axios');
const logger     = require('../utils/logger');

// ── Helpers ───────────────────────────────────────────────────────────────────

const toSlug = (name) => name.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Accept either format and return normalized [{ stopId, order, scheduledArrival, geofenceRadius }].
 * Inline lat/lng stops are auto-upserted into the Stop table.
 */
async function normalizeStops(rawStops) {
  return Promise.all(rawStops.map(async (s, i) => {

    // ── Format B: already has stopId ─────────────────────────────────────────
    if (s.stopId) {
      return {
        stopId:           s.stopId,
        order:            s.order != null ? s.order : i + 1,
        scheduledArrival: s.scheduledArrival || null,
        geofenceRadius:   s.geofenceRadius   || 150,
      };
    }

    // ── Format A: inline lat/lng from map click ───────────────────────────────
    const lat = parseFloat(s.lat ?? s.latitude);
    const lng = parseFloat(s.lng ?? s.longitude);

    if (isNaN(lat) || isNaN(lng)) {
      throw new AppError(
        `Stop at index ${i} must have either a stopId or valid lat/lng coordinates.`, 400
      );
    }

    const name = (s.name || `Stop ${i + 1}`).trim();
    const slug = toSlug(name);

    // 1. Try to find by name slug
    let stop = await Stop.findOne({ where: { nameSlug: slug } });

    // 2. Try to find by proximity (~50 m)
    if (!stop) {
      stop = await Stop.findOne({
        where: {
          latitude:  { [Op.between]: [lat - 0.0005, lat + 0.0005] },
          longitude: { [Op.between]: [lng - 0.0005, lng + 0.0005] },
        },
      });
    }

    // 3. Create new Stop if not found
    if (!stop) {
      stop = await Stop.create({
        name,
        nameSlug:       slug,
        latitude:       lat,
        longitude:      lng,
        geocodeSource:  'manual',
        isVerified:     true,
        geofenceRadius: s.geofenceRadius || 150,
        notes:          'Auto-created from route builder',
      });
      logger.info(`Stop auto-created: "${stop.name}" (${lat}, ${lng})`);
    }

    return {
      stopId:           stop.id,
      order:            s.order != null ? s.order : i + 1,
      scheduledArrival: s.scheduledArrival || null,
      geofenceRadius:   s.geofenceRadius   || stop.geofenceRadius || 150,
    };
  }));
}

/**
 * Given normalized [{ stopId, ... }], fetch Stop rows and return enriched objects with lat/lng.
 */
async function resolveStopIds(normalizedStops) {
  if (!normalizedStops.length) return [];
  const ids = normalizedStops.map(s => s.stopId);
  const dbStops = await Stop.findAll({ where: { id: { [Op.in]: ids } } });
  const byId = Object.fromEntries(dbStops.map(s => [s.id, s]));

  const missing = ids.filter(id => !byId[id]);
  if (missing.length) {
    throw new AppError(`Stop IDs not found in DB: ${missing.join(', ')}.`, 422);
  }

  return normalizedStops.map(s => {
    const db = byId[s.stopId];
    return {
      stopId:           db.id,
      name:             db.name,
      latitude:         parseFloat(db.latitude),
      longitude:        parseFloat(db.longitude),
      address:          db.address || null,
      order:            s.order,
      scheduledArrival: s.scheduledArrival || null,
      geofenceRadius:   s.geofenceRadius   || db.geofenceRadius || 150,
    };
  }).sort((a, b) => a.order - b.order);
}

/**
 * Fetch OSRM road polyline from verified stop coordinates.
 */
async function fetchOsrmPolyline(resolvedStops) {
  if (!resolvedStops || resolvedStops.length < 2) return null;
  try {
    const coordStr = resolvedStops.map(s => `${s.longitude},${s.latitude}`).join(';');
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=polyline`;
    const { data } = await axios.get(url, { timeout: 8000 });
    if (data.code !== 'Ok' || !data.routes?.[0]) return null;
    return {
      polyline:          data.routes[0].geometry,
      totalDistance:     Math.round(data.routes[0].distance / 1000 * 10) / 10,
      estimatedDuration: Math.round(data.routes[0].duration / 60),
    };
  } catch {
    return null;
  }
}

// ── Controllers ───────────────────────────────────────────────────────────────

/**
 * GET /api/routes
 */
exports.getAllRoutes = catchAsync(async (req, res) => {
  const routes = await Route.findAll({
    where: { isActive: true },
    order: [['routeNumber', 'ASC']],
  });

  const enriched = await Promise.all(routes.map(async (route) => {
    const raw = Array.isArray(route.stops) ? route.stops
      : (typeof route.stops === 'string' ? JSON.parse(route.stops || '[]') : []);

    let resolvedStops = raw;
    try {
      if (raw.length && raw[0].stopId) {
        resolvedStops = await resolveStopIds(raw);
      }
    } catch {
      resolvedStops = raw;
    }
    return { ...route.toJSON(), stops: resolvedStops };
  }));

  res.json({ success: true, count: enriched.length, data: { routes: enriched } });
});

/**
 * GET /api/routes/:id
 */
exports.getRoute = catchAsync(async (req, res, next) => {
  const route = await Route.findByPk(req.params.id);
  if (!route) return next(new AppError('Route not found.', 404));

  const raw = Array.isArray(route.stops) ? route.stops
    : (typeof route.stops === 'string' ? JSON.parse(route.stops || '[]') : []);

  const resolvedStops = raw.length && raw[0].stopId ? await resolveStopIds(raw) : raw;
  res.json({ success: true, data: { route: { ...route.toJSON(), stops: resolvedStops } } });
});

/**
 * POST /api/routes
 *
 * Accepts BOTH formats:
 *   stops: [{ name, lat, lng, order, ... }]   ← map-click (AdminDashboard)
 *   stops: [{ stopId, order, ... }]            ← Stop Manager (RouteBuilder)
 */
exports.createRoute = catchAsync(async (req, res, next) => {
  const { routeNumber, routeName, stops: rawStops, ...rest } = req.body;

  if (!routeNumber || !routeName) {
    return next(new AppError('routeNumber and routeName are required.', 400));
  }
  if (!Array.isArray(rawStops) || rawStops.length < 2) {
    return next(new AppError('A route needs at least 2 stops.', 400));
  }

  // Normalize: convert any inline lat/lng to stopId refs (auto-creating stops as needed)
  const normalizedStops = await normalizeStops(rawStops);

  // Resolve to full objects with DB-authoritative lat/lng
  const resolvedStops = await resolveStopIds(normalizedStops);

  // Store only stopId refs in Route record — never raw lat/lng
  const stopRefs = resolvedStops.map(s => ({
    stopId:           s.stopId,
    order:            s.order,
    scheduledArrival: s.scheduledArrival,
    geofenceRadius:   s.geofenceRadius,
  }));

  // OSRM road polyline (non-fatal if unavailable)
  const osrm = await fetchOsrmPolyline(resolvedStops);

  const route = await Route.create({
    routeNumber,
    routeName,
    stops:             stopRefs,
    polyline:          osrm?.polyline          || null,
    totalDistance:     osrm?.totalDistance     || rest.totalDistance     || null,
    estimatedDuration: osrm?.estimatedDuration || rest.estimatedDuration || null,
    ...rest,
  });

  res.status(201).json({
    success: true,
    data: { route: { ...route.toJSON(), stops: resolvedStops } },
  });
});

/**
 * PATCH /api/routes/:id
 */
exports.updateRoute = catchAsync(async (req, res, next) => {
  const route = await Route.findByPk(req.params.id);
  if (!route) return next(new AppError('Route not found.', 404));

  const { stops: rawStops, ...rest } = req.body;
  let update = { ...rest };

  if (rawStops) {
    if (!Array.isArray(rawStops) || rawStops.length < 2) {
      return next(new AppError('stops must be an array of at least 2 items.', 400));
    }
    const normalizedStops = await normalizeStops(rawStops);
    const resolvedStops   = await resolveStopIds(normalizedStops);
    update.stops = resolvedStops.map(s => ({
      stopId: s.stopId, order: s.order,
      scheduledArrival: s.scheduledArrival, geofenceRadius: s.geofenceRadius,
    }));
    const osrm = await fetchOsrmPolyline(resolvedStops);
    if (osrm) {
      update.polyline          = osrm.polyline;
      update.totalDistance     = osrm.totalDistance;
      update.estimatedDuration = osrm.estimatedDuration;
    }
  }

  await route.update(update);

  const finalRaw = Array.isArray(route.stops) ? route.stops : JSON.parse(route.stops || '[]');
  const resolved = finalRaw.length && finalRaw[0].stopId
    ? await resolveStopIds(finalRaw) : finalRaw;

  res.json({ success: true, data: { route: { ...route.toJSON(), stops: resolved } } });
});

/**
 * DELETE /api/routes/:id (soft)
 */
exports.deleteRoute = catchAsync(async (req, res, next) => {
  const route = await Route.findByPk(req.params.id);
  if (!route) return next(new AppError('Route not found.', 404));
  await route.update({ isActive: false });
  res.json({ success: true, message: `Route "${route.routeName}" deactivated.` });
});

/**
 * GET /api/routes/:id/stops
 * Fully resolved stops with lat/lng from Stop table.
 */
exports.getRouteStops = catchAsync(async (req, res, next) => {
  const route = await Route.findByPk(req.params.id);
  if (!route) return next(new AppError('Route not found.', 404));

  const raw = Array.isArray(route.stops) ? route.stops : JSON.parse(route.stops || '[]');
  const resolved = raw.length && raw[0].stopId ? await resolveStopIds(raw) : raw;

  res.json({ success: true, count: resolved.length, data: { stops: resolved } });
});
