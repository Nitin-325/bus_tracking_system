const { Attendance, Bus, User } = require('../config/database');
const { Op } = require('../config/database');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');

exports.checkIn = catchAsync(async (req, res, next) => {
  const { busId, stopName, lat, lng, method = 'manual' } = req.body;
  const today = new Date(); today.setHours(0,0,0,0);

  const existing = await Attendance.findOne({ where:{ studentId: req.user.id, date: today, busId } });
  if (existing?.checkInTime) return next(new AppError('Already checked in for today.', 400));

  const data = {
    routeId: req.user.enrolledRouteId,
    checkInTime: new Date(), checkInStop: stopName,
    checkInLocation: { lat, lng }, method, present: true,
  };

  const record = existing
    ? await existing.update(data)
    : await Attendance.create({ studentId: req.user.id, busId, date: today, ...data });

  res.status(201).json({ success: true, data: { attendance: record } });
});

exports.checkOut = catchAsync(async (req, res, next) => {
  const { busId, stopName } = req.body;
  const today = new Date(); today.setHours(0,0,0,0);

  const record = await Attendance.findOne({
    where: { studentId: req.user.id, date: today, busId, checkInTime: { [Op.ne]: null } },
  });
  if (!record) return next(new AppError('No check-in found for today.', 404));

  await record.update({ checkOutTime: new Date(), checkOutStop: stopName });
  res.json({ success: true, data: { attendance: record } });
});

exports.getMyAttendance = catchAsync(async (req, res, next) => {
  const { startDate, endDate } = req.query;
  const where = { studentId: req.user.id };
  if (startDate || endDate) {
    where.date = {};
    if (startDate) where.date[Op.gte] = new Date(startDate);
    if (endDate)   where.date[Op.lte] = new Date(endDate);
  }
  const records = await Attendance.findAll({
    where, include: [{ model: Bus, as: 'bus', attributes: ['busNumber'] }],
    order: [['date','DESC']], limit: 60,
  });
  res.json({ success: true, count: records.length, data: { records } });
});

exports.getBusAttendance = catchAsync(async (req, res, next) => {
  const { date } = req.query;
  const queryDate = date ? new Date(date) : new Date();
  queryDate.setHours(0,0,0,0);
  const records = await Attendance.findAll({
    where: { busId: req.params.busId, date: queryDate },
    include: [{ model: User, as: 'student', attributes: ['name','studentId','email'] }],
  });
  res.json({ success: true, count: records.length, data: { records } });
});
