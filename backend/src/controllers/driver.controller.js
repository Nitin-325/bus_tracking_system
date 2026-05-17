/**
 * driver.controller.js  — upgraded
 * Adds: pauseTrip, updateStopStatus, getTripStats, getMyRoute
 */
const { Bus, Route, Location, User, Notification } = require('../config/database');
const { Op } = require('sequelize');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');
const notificationService = require('../services/notification.service');
const { getIO } = require('../socket/socketManager');
const logger = require('../utils/logger');

const getDriverBus = async (driverId, next) => {
  const bus = await Bus.findOne({
    where: { assignedDriverId: driverId },
    include: [{ model: Route, as: 'assignedRoute' }],
  });
  if (!bus) { next(new AppError('No bus assigned to you.', 404)); return null; }
  return bus;
};

exports.getMyBus = catchAsync(async (req, res, next) => {
  const bus = await Bus.findOne({
    where: { assignedDriverId: req.user.id },
    include: [{ model: Route, as: 'assignedRoute' }],
  });
  if (!bus) return next(new AppError('No bus assigned to you.', 404));
  res.json({ success: true, data: { bus } });
});

exports.getMyRoute = catchAsync(async (req, res, next) => {
  const bus = await Bus.findOne({
    where: { assignedDriverId: req.user.id },
    include: [{ model: Route, as: 'assignedRoute' }],
  });
  if (!bus || !bus.assignedRoute) return next(new AppError('No route assigned to your bus.', 404));
  res.json({ success: true, data: { route: bus.assignedRoute, bus: { id: bus.id, busNumber: bus.busNumber, isOnTrip: bus.isOnTrip } } });
});

exports.startTrip = catchAsync(async (req, res, next) => {
  const bus = await getDriverBus(req.user.id, next);
  if (!bus) return;
  if (bus.isOnTrip) return next(new AppError('Trip already in progress.', 400));

  // ── Guard 1: must have an assigned route ─────────────────────────────────
  if (!bus.assignedRouteId || !bus.assignedRoute) {
    return next(new AppError('Cannot start trip: no route is assigned to this bus.', 400));
  }

  // ── Guard 2: current time must be within the route schedule window ────────
  const route = bus.assignedRoute;
  if (route.startTime && route.endTime) {
    const now = new Date();
    const [sh, sm] = route.startTime.split(':').map(Number);
    const [eh, em] = route.endTime.split(':').map(Number);
    const nowMin   = now.getHours() * 60 + now.getMinutes();
    const startMin = sh * 60 + sm;
    const endMin   = eh * 60 + em;
    // Allow starting up to 30 minutes before scheduled time and until end time
    const EARLY_BUFFER_MIN = 30;
    if (nowMin < startMin - EARLY_BUFFER_MIN || nowMin > endMin) {
      return next(new AppError(
        `Cannot start trip outside schedule window. Route runs ${route.startTime}–${route.endTime}. ` +
        `You may start up to 30 min early (from ${String(Math.floor((startMin - EARLY_BUFFER_MIN) / 60)).padStart(2,'0')}:${String((startMin - EARLY_BUFFER_MIN) % 60).padStart(2,'0')}).`,
        400
      ));
    }
  }

  await bus.update({ isOnTrip: true, status: 'in_transit', currentTripStartTime: new Date(), currentOccupancy: 0 });

  const updatedBus = await Bus.findByPk(bus.id, { include: [{ model: Route, as: 'assignedRoute' }] });

  notificationService.sendToRoute(bus.assignedRouteId, {
    title: '🚌 Bus is on the way!',
    body: `Bus ${bus.busNumber} has started its trip.`,
    type: 'general',
  }).catch(err => logger.error(`Notification error: ${err.message}`));

  getIO().to(`route:${bus.assignedRouteId}`).emit('trip_started', {
    busId: bus.id, busNumber: bus.busNumber, driverName: req.user.name, timestamp: new Date().toISOString(),
  });

  logger.info(`Trip started: bus ${bus.busNumber} by ${req.user.name}`);
  res.json({ success: true, data: { bus: updatedBus }, message: 'Trip started.' });
});

exports.pauseTrip = catchAsync(async (req, res, next) => {
  const bus = await getDriverBus(req.user.id, next);
  if (!bus) return;
  if (!bus.isOnTrip) return next(new AppError('No active trip to pause.', 400));

  const isPaused = bus.status === 'paused';
  await bus.update({ status: isPaused ? 'in_transit' : 'paused' });

  const updatedBus = await Bus.findByPk(bus.id, { include: [{ model: Route, as: 'assignedRoute' }] });

  getIO().to(`route:${bus.assignedRouteId}`).emit('trip_paused', {
    busId: bus.id, paused: !isPaused, timestamp: new Date().toISOString(),
  });

  res.json({ success: true, data: { bus: updatedBus }, message: isPaused ? 'Trip resumed.' : 'Trip paused.' });
});

exports.endTrip = catchAsync(async (req, res, next) => {
  const bus = await getDriverBus(req.user.id, next);
  if (!bus) return;
  if (!bus.isOnTrip) return next(new AppError('No active trip to end.', 400));

  const durationMs  = bus.currentTripStartTime ? Date.now() - new Date(bus.currentTripStartTime).getTime() : 0;
  const durationMin = Math.round(durationMs / 60000);

  await bus.update({ isOnTrip: false, status: 'active', currentTripStartTime: null, currentOccupancy: 0 });

  getIO().to(`route:${bus.assignedRouteId}`).emit('trip_ended', {
    busId: bus.id, busNumber: bus.busNumber, durationMinutes: durationMin, timestamp: new Date().toISOString(),
  });

  notificationService.sendToRoute(bus.assignedRouteId, {
    title: '🏁 Bus trip ended',
    body: `Bus ${bus.busNumber} completed its trip (${durationMin} min).`,
    type: 'general',
  }).catch(() => {});

  logger.info(`Trip ended: bus ${bus.busNumber}, ${durationMin} min`);
  const updatedBus = await Bus.findByPk(bus.id);
  res.json({ success: true, data: { bus: updatedBus, durationMinutes: durationMin }, message: 'Trip ended.' });
});

exports.updateStopStatus = catchAsync(async (req, res, next) => {
  const { stopIndex, status } = req.body;
  if (stopIndex == null || !['reached', 'completed'].includes(status)) {
    return next(new AppError('stopIndex and status (reached|completed) required.', 400));
  }

  const bus = await getDriverBus(req.user.id, next);
  if (!bus) return;

  getIO().to(`route:${bus.assignedRouteId}`).emit('stop_status_update', {
    busId: bus.id, stopIndex, status, timestamp: new Date().toISOString(),
  });

  if (status === 'completed') {
    const stops = bus.assignedRoute?.stops;
    const parsedStops = Array.isArray(stops) ? stops : (stops ? (() => { try { return JSON.parse(stops); } catch { return []; } })() : []);
    const stop = [...parsedStops].sort((a, b) => (a.order||0)-(b.order||0))[stopIndex];
    if (stop) {
      notificationService.sendToRoute(bus.assignedRouteId, {
        title: `📍 Bus reached ${stop.name}`,
        body: `Bus ${bus.busNumber} completed stop: ${stop.name}.`,
        type: 'arrival',
      }).catch(() => {});
    }
  }

  res.json({ success: true, message: `Stop ${stopIndex} marked as ${status}.` });
});

exports.getTripStats = catchAsync(async (req, res, next) => {
  const bus = await getDriverBus(req.user.id, next);
  if (!bus) return;

  if (!bus.isOnTrip || !bus.currentTripStartTime) {
    return res.json({ success: true, data: { onTrip: false } });
  }

  const updateCount = await Location.count({
    where: { busId: bus.id, createdAt: { [Op.gte]: bus.currentTripStartTime } },
  });

  const durationSec = Math.floor((Date.now() - new Date(bus.currentTripStartTime).getTime()) / 1000);

  res.json({
    success: true,
    data: {
      onTrip: true,
      tripStartTime: bus.currentTripStartTime,
      durationSeconds: durationSec,
      locationUpdates: updateCount,
      busNumber: bus.busNumber,
      routeName: bus.assignedRoute?.routeName,
    },
  });
});

exports.triggerEmergency = catchAsync(async (req, res, next) => {
  const { message, lat, lng } = req.body;

  const bus = await getDriverBus(req.user.id, next);
  if (!bus) return;

  const title = '🚨 EMERGENCY ALERT';
  const body = `Bus ${bus.busNumber} — Driver: ${req.user.name}. ${message || 'Emergency triggered.'}`;
  const latVal = lat ?? 0;
  const lngVal = lng ?? 0;

  // Save to DB so admin sees it even if they were offline
  await Notification.create({
    title,
    body,
    type: 'emergency',
    targetType: 'all',
    status: 'sent',
    sentAt: new Date(),
    data: {
      priority: 'critical',
      busId: String(bus.id),
      busNumber: bus.busNumber,
      driverName: req.user.name,
      lat: String(latVal),
      lng: String(lngVal),
      from: 'driver',
    },
  });

  await notificationService.sendToAdmins({
    title,
    body,
    type: 'emergency',
    data: { busId: bus.id.toString(), lat: String(latVal), lng: String(lngVal) },
  });

  const io = getIO();
  const emergencyPayload = {
    busId: bus.id,
    busNumber: bus.busNumber,
    driver: req.user.name,
    driverName: req.user.name,
    message: body,
    location: { lat: latVal, lng: lngVal },
    timestamp: new Date().toISOString(),
    priority: 'critical',
    from: 'driver',
  };
  // Emit to everyone (emergency) + admins specifically
  io.emit('emergency_alert', emergencyPayload);
  io.to('admins').emit('notification', {
    id: Date.now(),
    title,
    body,
    type: 'emergency',
    priority: 'critical',
    from: 'driver',
    driverName: req.user.name,
    busNumber: bus.busNumber,
  });
  io.to('admins').emit('driver_message', emergencyPayload);

  logger.warn(`EMERGENCY: Bus ${bus.busNumber} by ${req.user.name} at ${latVal},${lngVal}`);
  res.json({ success: true, message: 'Emergency alert sent.' });
});
