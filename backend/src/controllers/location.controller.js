const { Bus, Route, Location, User } = require('../config/database');
const { Op } = require('../config/database');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');
const etaService = require('../services/eta.service');
const geofenceService = require('../services/geofence.service');
const { getIO } = require('../socket/socketManager');

exports.updateLocation = catchAsync(async (req, res, next) => {
  const { busId, lat, lng, speed = 0, heading = 0, accuracy } = req.body;
  if (lat == null || lng == null) return next(new AppError('lat and lng required.', 400));
  const bus = await Bus.findByPk(busId, { include: [{ model: Route, as: 'assignedRoute' }] });
  if (!bus) return next(new AppError('Bus not found.', 404));
  if (String(bus.assignedDriverId) !== String(req.user.id)) {
    return next(new AppError('You are not assigned to this bus.', 403));
  }
  const [locationDoc, eta] = await Promise.all([
    Location.create({ busId, driverId: req.user.id, routeId: bus.assignedRoute?.id, coordinates:{ lat,lng }, speed, heading, accuracy }),
    etaService.calculateETA(bus, { lat, lng }),
    bus.update({ lastLocation:{ lat, lng, timestamp: new Date(), speed, heading }, isOnTrip: true, status: 'in_transit' }),
    geofenceService.checkGeofences(bus, { lat, lng }),
  ]);
  getIO().to(`bus:${busId}`).emit('location_update', { busId, lat, lng, speed, heading, timestamp: new Date().toISOString(), eta });
  res.json({ success: true, data: { location: locationDoc, eta } });
});

exports.getLiveBusLocation = catchAsync(async (req, res, next) => {
  const bus = await Bus.findByPk(req.params.busId, {
    include: [
      { model: Route, as: 'assignedRoute', attributes: ['routeName', 'stops'] },
      { model: User,  as: 'assignedDriver', attributes: ['name', 'phone'] },
    ],
  });
  if (!bus) return next(new AppError('Bus not found.', 404));
  res.json({ success: true, data: { busId: bus.id, busNumber: bus.busNumber, status: bus.status, isOnTrip: bus.isOnTrip, lastLocation: bus.lastLocation, driver: bus.assignedDriver, route: bus.assignedRoute } });
});

exports.getBusLocationHistory = catchAsync(async (req, res, next) => {
  const { date } = req.query;
  const queryDate = date ? new Date(date) : new Date();
  const start = new Date(queryDate); start.setHours(0,0,0,0);
  const end   = new Date(queryDate); end.setHours(23,59,59,999);
  const locations = await Location.findAll({
    where: { busId: req.params.busId, createdAt:{ [Op.gte]:start, [Op.lte]:end } },
    order: [['createdAt','ASC']], attributes: ['coordinates','speed','heading','createdAt'], limit: 2000,
  });
  res.json({ success: true, count: locations.length, data: { locations } });
});

// Show all active/in-transit buses on a route (includes simulated buses)
exports.getAllBusesOnRoute = catchAsync(async (req, res, next) => {
  const buses = await Bus.findAll({
    where: {
      assignedRouteId: req.params.routeId,
      status: { [Op.in]: ['active', 'in_transit'] },
    },
    attributes: ['id','busNumber','lastLocation','status','isOnTrip','currentOccupancy','capacity'],
  });
  res.json({ success: true, data: { buses } });
});
