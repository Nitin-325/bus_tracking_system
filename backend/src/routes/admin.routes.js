const express = require('express');
const router = express.Router();
const { protect, restrictTo } = require('../middleware/auth');
const { User, Bus, Route, Attendance } = require('../config/database');
const catchAsync = require('../utils/catchAsync');

router.use(protect, restrictTo('admin'));

router.get('/stats', catchAsync(async (req, res) => {
  const [totalStudents, totalDrivers, totalBuses, activeBuses, totalRoutes] = await Promise.all([
    User.count({ where: { role: 'student', isActive: true } }),
    User.count({ where: { role: 'driver',  isActive: true } }),
    Bus.count(),
    Bus.count({ where: { isOnTrip: true } }),
    Route.count({ where: { isActive: true } }),
  ]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayAttendance = await Attendance.count({ where: { date: today, present: true } });

  res.json({
    success: true,
    data: { totalStudents, totalDrivers, totalBuses, activeBuses, totalRoutes, todayAttendance },
  });
}));

router.get('/users', catchAsync(async (req, res) => {
  const { role, page = 1, limit = 20 } = req.query;
  const where = {};
  if (role) where.role = role;

  const offset = (parseInt(page) - 1) * parseInt(limit);
  const { count: total, rows: users } = await User.findAndCountAll({
    where,
    include: [
      { model: Route, as: 'enrolledRoute', attributes: ['routeName'] },
      { model: Bus,   as: 'assignedBus',   attributes: ['busNumber'] },
    ],
    order: [['createdAt', 'DESC']],
    limit:  parseInt(limit),
    offset,
  });

  res.json({
    success: true,
    data: { users },
    total,
    page:  parseInt(page),
    pages: Math.ceil(total / parseInt(limit)),
  });
}));

router.patch('/users/:id/toggle-status', catchAsync(async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  await user.update({ isActive: !user.isActive }, { validate: false });
  res.json({ success: true, data: { user } });
}));

module.exports = router;
