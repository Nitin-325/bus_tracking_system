/**
 * stops.controller.js
 * Full CRUD + geocoding + manual correction for bus stops.
 *
 * Flow:
 *  1. Admin searches a stop name → geocodeStop() hits Google/Nominatim
 *  2. Coordinates are returned to the frontend map for visual review
 *  3. Admin drags the marker if needed, then calls createStop() or updateStopCoords()
 *  4. Stop is saved with isVerified=true; all future references use DB coords only
 */

const { Stop, Op } = require('../config/database');
const AppError  = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');
const axios     = require('axios');
const logger    = require('../utils/logger');

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Normalise a stop name to a dedup slug */
const toSlug = (name) =>
  name.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Call Google Geocoding API with Maharashtra region bias.
 * Falls back to Nominatim if GOOGLE_MAPS_KEY is not set.
 */
async function geocodeAddress(query) {
  // Support either GOOGLE_MAPS_API_KEY or legacy GOOGLE_MAPS_KEY env var
  if (process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_KEY) {
    return geocodeGoogle(query);
  }
  return geocodeNominatim(query);
}

async function geocodeGoogle(query) {
  const url = 'https://maps.googleapis.com/maps/api/geocode/json';
  const { data } = await axios.get(url, {
    params: {
      address:    `${query}, Maharashtra, India`,
      region:     'IN',
      components: 'country:IN',
      key:        process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_KEY,
    },
    timeout: 8000,
  });

  if (data.status !== 'OK' || !data.results.length) {
    throw new AppError(`Geocoding failed: ${data.status}`, 422);
  }

  const top = data.results[0];
  return {
    lat:            top.geometry.location.lat,
    lng:            top.geometry.location.lng,
    formattedAddress: top.formatted_address,
    placeId:        top.place_id,
    locationType:   top.geometry.location_type,   // ROOFTOP / RANGE_INTERPOLATED / etc.
    source:         'google',
    allResults:     data.results.slice(0, 5).map(r => ({
      lat:     r.geometry.location.lat,
      lng:     r.geometry.location.lng,
      address: r.formatted_address,
      placeId: r.place_id,
    })),
  };
}

async function geocodeNominatim(query) {
  const url = 'https://nominatim.openstreetmap.org/search';
  const { data } = await axios.get(url, {
    params: {
      q:              `${query}, Maharashtra, India`,
      format:         'json',
      addressdetails: 1,
      limit:          5,
      countrycodes:   'in',
    },
    headers: { 'User-Agent': 'BusTrackingSystem/1.0' },
    timeout: 8000,
  });

  if (!data.length) throw new AppError('No geocoding results found.', 422);

  const top = data[0];
  return {
    lat:              parseFloat(top.lat),
    lng:              parseFloat(top.lon),
    formattedAddress: top.display_name,
    placeId:          null,
    locationType:     top.type,
    source:           'nominatim',
    allResults:       data.map(r => ({
      lat:     parseFloat(r.lat),
      lng:     parseFloat(r.lon),
      address: r.display_name,
      placeId: null,
    })),
  };
}

// ─── Controllers ──────────────────────────────────────────────────────────────

/**
 * GET /api/stops/geocode?query=SSBT+College+Bambhori
 * Returns up to 5 candidate locations without saving anything.
 * Frontend shows these on the map so admin can pick/drag the correct one.
 */
exports.geocodeStop = catchAsync(async (req, res, next) => {
  const { query } = req.query;
  if (!query || query.trim().length < 3) {
    return next(new AppError('query param must be at least 3 characters.', 400));
  }

  const result = await geocodeAddress(query.trim());

  // Warn if Google returned a low-confidence result
  const lowConfidence =
    result.source === 'google' &&
    result.locationType !== 'ROOFTOP' &&
    result.locationType !== 'RANGE_INTERPOLATED';

  res.json({
    success: true,
    data: {
      topResult: { lat: result.lat, lng: result.lng, address: result.formattedAddress, placeId: result.placeId },
      allResults: result.allResults,
      warning: lowConfidence
        ? `Low geocoding precision (${result.locationType}). Please drag the marker to the exact location.`
        : null,
    },
  });
});

/**
 * GET /api/stops
 * Return all stops, optionally filtering by ?verified=true
 */
exports.getAllStops = catchAsync(async (req, res) => {
  const where = {};
  if (req.query.verified !== undefined) {
    where.isVerified = req.query.verified === 'true';
  }
  const stops = await Stop.findAll({ where, order: [['name', 'ASC']] });
  res.json({ success: true, count: stops.length, data: { stops } });
});

/**
 * POST /api/stops
 * Create a new verified stop.
 * Body: { name, latitude, longitude, address?, placeId?, geocodeSource?, geofenceRadius?, notes? }
 */
exports.createStop = catchAsync(async (req, res, next) => {
  const { name, latitude, longitude, address, placeId, geocodeSource, geofenceRadius, notes } = req.body;

  if (!name || latitude == null || longitude == null) {
    return next(new AppError('name, latitude, longitude are required.', 400));
  }

  const slug = toSlug(name);

  // Duplicate detection: same slug OR same placeId
  const existing = await Stop.findOne({
    where: {
      [Op.or]: [
        { nameSlug: slug },
        ...(placeId ? [{ placeId }] : []),
      ],
    },
  });
  if (existing) {
    return next(new AppError(
      `Stop already exists: "${existing.name}" (id: ${existing.id}). Use PATCH to update its coordinates.`,
      409,
    ));
  }

  const stop = await Stop.create({
    name:           name.trim(),
    nameSlug:       slug,
    latitude:       parseFloat(latitude),
    longitude:      parseFloat(longitude),
    address:        address || null,
    placeId:        placeId || null,
    geocodeSource:  geocodeSource || 'manual',
    geofenceRadius: geofenceRadius || 150,
    notes:          notes || null,
    isVerified:     true,   // Saving = admin has verified
  });

  logger.info(`Stop created: "${stop.name}" (${stop.latitude}, ${stop.longitude})`);
  res.status(201).json({ success: true, data: { stop } });
});

/**
 * PATCH /api/stops/:id/coordinates
 * Update only lat/lng (admin dragged marker to correct position).
 * Body: { latitude, longitude, geocodeSource? }
 */
exports.updateStopCoords = catchAsync(async (req, res, next) => {
  const { latitude, longitude, geocodeSource } = req.body;
  if (latitude == null || longitude == null) {
    return next(new AppError('latitude and longitude are required.', 400));
  }

  const stop = await Stop.findByPk(req.params.id);
  if (!stop) return next(new AppError('Stop not found.', 404));

  await stop.update({
    latitude:      parseFloat(latitude),
    longitude:     parseFloat(longitude),
    geocodeSource: geocodeSource || 'manual',
    isVerified:    true,
  });

  logger.info(`Stop coords updated: "${stop.name}" → (${latitude}, ${longitude})`);
  res.json({ success: true, data: { stop } });
});

/**
 * PATCH /api/stops/:id
 * Update any stop field (name, notes, geofenceRadius, placeId, …).
 */
exports.updateStop = catchAsync(async (req, res, next) => {
  const stop = await Stop.findByPk(req.params.id);
  if (!stop) return next(new AppError('Stop not found.', 404));

  // If name is changing, recompute slug and re-check duplicates
  if (req.body.name && toSlug(req.body.name) !== stop.nameSlug) {
    const slug = toSlug(req.body.name);
    const clash = await Stop.findOne({ where: { nameSlug: slug, id: { [Op.ne]: stop.id } } });
    if (clash) return next(new AppError(`Another stop already uses the name "${clash.name}".`, 409));
    req.body.nameSlug = slug;
  }

  await stop.update(req.body);
  res.json({ success: true, data: { stop } });
});

/**
 * DELETE /api/stops/:id
 * Hard delete — use with care. Routes referencing this stop should be updated first.
 */
exports.deleteStop = catchAsync(async (req, res, next) => {
  const stop = await Stop.findByPk(req.params.id);
  if (!stop) return next(new AppError('Stop not found.', 404));
  await stop.destroy();
  res.json({ success: true, message: `Stop "${stop.name}" deleted.` });
});

/**
 * GET /api/stops/search?name=SSBT
 * Fuzzy name search — for admin autocomplete.
 */
exports.searchStops = catchAsync(async (req, res, next) => {
  const { name } = req.query;
  if (!name) return next(new AppError('name query param required.', 400));

  const stops = await Stop.findAll({
    where: { nameSlug: { [Op.like]: `%${toSlug(name)}%` } },
    limit: 10,
  });
  res.json({ success: true, data: { stops } });
});
