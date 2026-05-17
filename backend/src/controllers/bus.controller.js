const { Bus, Route, User } = require('../config/database');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');

// GET /api/buses
exports.getAllBuses = catchAsync(async (req, res, next) => {
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.route)  where.assignedRouteId = req.query.route;

  const buses = await Bus.findAll({
    where,
    include: [
      { model: Route, as: 'assignedRoute', attributes: ['routeName', 'routeNumber'] },
      { model: User,  as: 'assignedDriver', attributes: ['name', 'phone'] },
    ],
  });
  res.json({ success: true, count: buses.length, data: { buses } });
});

// GET /api/buses/:id
exports.getBus = catchAsync(async (req, res, next) => {
  const bus = await Bus.findByPk(req.params.id, {
    include: [
      { model: Route, as: 'assignedRoute' },
      { model: User,  as: 'assignedDriver', attributes: ['name', 'phone', 'email'] },
    ],
  });
  if (!bus) return next(new AppError('Bus not found.', 404));
  res.json({ success: true, data: { bus } });
});

// POST /api/buses  (admin only)
exports.createBus = catchAsync(async (req, res, next) => {
  const bus = await Bus.create(req.body);
  res.status(201).json({ success: true, data: { bus } });
});

// PATCH /api/buses/:id  (admin only)
exports.updateBus = catchAsync(async (req, res, next) => {
  const bus = await Bus.findByPk(req.params.id);
  if (!bus) return next(new AppError('Bus not found.', 404));
  await bus.update(req.body);
  res.json({ success: true, data: { bus } });
});

// DELETE /api/buses/:id  (admin only)
exports.deleteBus = catchAsync(async (req, res, next) => {
  const bus = await Bus.findByPk(req.params.id);
  if (!bus) return next(new AppError('Bus not found.', 404));
  await bus.destroy();
  res.json({ success: true, message: 'Bus deleted.' });
});

// PATCH /api/buses/:id/assign-driver  (admin only)
exports.assignDriver = catchAsync(async (req, res, next) => {
  const { driverId } = req.body;
  const bus = await Bus.findByPk(req.params.id);
  if (!bus) return next(new AppError('Bus not found.', 404));
  await bus.update({ assignedDriverId: driverId });
  const updated = await Bus.findByPk(bus.id, {
    include: [{ model: User, as: 'assignedDriver', attributes: ['name', 'email'] }],
  });
  res.json({ success: true, data: { bus: updated } });
});
