// notification.controller.js
// Notification.targetType ENUM (from model): 'all' | 'route' | 'student' | 'driver'
// NEVER store 'bus','everyone','drivers','all_students' — they are not in the ENUM

const { Notification, Route, User, Bus, Sequelize } = require('../config/database');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');
const notificationService = require('../services/notification.service');

const readSet = new Set(); // "userId:notifId"

const emitViaSocket = (req, event, payload) => {
  try { const io = req.app.get('io'); if (io) io.emit(event, payload); } catch (_) {}
};
const emitToRoom = (req, room, event, payload) => {
  try { const io = req.app.get('io'); if (io) io.to(room).emit(event, payload); } catch (_) {}
};

// Map ANY incoming targetType string to a valid DB ENUM value
const toDbTargetType = (t) => {
  if (!t || ['all','everyone','all_students'].includes(t)) return 'all';
  if (['driver','drivers'].includes(t)) return 'driver';
  if (t === 'route')   return 'route';
  if (t === 'student') return 'student';
  return 'all';
};

exports.getAllNotifications = catchAsync(async (req, res) => {
  const notifications = await Notification.findAll({ order: [['createdAt', 'DESC']], limit: 100 });
  res.json({ success: true, data: { notifications } });
});

exports.getUnread = catchAsync(async (req, res) => {
  const userId   = req.user.id;
  const userRole = req.user.role;
  const Op = Sequelize.Op;
  let whereClause = { status: 'sent' };

  if (userRole === 'student') {
    const enrolledRouteId = req.user.enrolledRouteId || null;
    const orConditions = [
      { targetType: 'all' },
      { type: 'emergency' },
    ];
    if (enrolledRouteId) orConditions.push({ targetType: 'route', targetRouteId: enrolledRouteId });
    whereClause[Op.or] = orConditions;
  } else if (userRole === 'driver') {
    whereClause[Op.or] = [
      { targetType: 'all' },
      { targetType: 'driver' },
      { type: 'emergency' },
    ];
  }
  // admin: no filter — sees all

  const notifications = await Notification.findAll({
    where: whereClause,
    order: [['createdAt', 'DESC']],
    limit: 20,
  });
  const withReadStatus = notifications.map(n => ({ ...n.toJSON(), isRead: readSet.has(`${userId}:${n.id}`) }));
  const unreadCount = withReadStatus.filter(n => !n.isRead).length;
  res.json({ success: true, data: { notifications: withReadStatus, count: unreadCount } });
});

exports.getStats = catchAsync(async (req, res) => {
  const total = await Notification.count();
  const Op = Sequelize.Op;
  const today = await Notification.count({ where: { createdAt: { [Op.gte]: new Date(new Date().setHours(0,0,0,0)) } } });
  res.json({ success: true, data: { total, today } });
});

exports.sendNotification = catchAsync(async (req, res) => {
  const { title, body, type = 'general', priority = 'normal', targetType = 'all', targetRoute, targetUser, scheduledFor } = req.body;
  if (!title || !body) return res.status(400).json({ success: false, message: 'Title and body are required' });

  const isAll     = ['all','everyone','all_students'].includes(targetType);
  const isDrivers = ['driver','drivers'].includes(targetType);
  let recipientCount = 0;
  let targetRouteId  = null;

  if (isAll) {
    recipientCount = await User.count({ where: { isActive: true } }).catch(() => 0);
  } else if (targetType === 'route' && targetRoute) {
    targetRouteId  = parseInt(targetRoute);
    recipientCount = await User.count({ where: { enrolledRouteId: targetRouteId, isActive: true } }).catch(() => 0);
  } else if (isDrivers) {
    recipientCount = await User.count({ where: { role: 'driver', isActive: true } }).catch(() => 0);
  } else {
    recipientCount = 1;
  }

  const dbTargetType = toDbTargetType(targetType);

  const notification = await Notification.create({
    title, body, type,
    targetType: dbTargetType,   // ← always a valid ENUM value
    targetRouteId,
    busId: null,
    status: scheduledFor ? 'pending' : 'sent',
    scheduledFor: scheduledFor || null,
    sentAt: scheduledFor ? null : new Date(),
    sentCount: scheduledFor ? 0 : recipientCount,
    data: { priority, originalTargetType: targetType, targetUser: targetUser || null, from: 'admin' },
  });

  if (!scheduledFor) {
    const payload = { id: notification.id, title, body, type, priority, targetType, from: 'admin', sentByAdmin: true };

    if (isAll) {
      emitViaSocket(req, 'notification', payload);           // io.emit → ALL sockets (students, drivers, admins)
    } else if (isDrivers) {
      emitToRoom(req, 'drivers', 'notification', payload);
    } else if (targetType === 'route' && targetRouteId) {
      emitToRoom(req, `route:${targetRouteId}`, 'notification', payload);
    } else if (targetType === 'user' && targetUser) {
      emitToRoom(req, `user:${targetUser}`, 'notification', payload);
    } else {
      emitViaSocket(req, 'notification', payload);
    }

    if (type === 'emergency' || priority === 'critical') emitViaSocket(req, 'emergency_alert', payload);
    try { await notificationService.sendToAll({ title, body, type, data: { priority } }); } catch (_) {}
  }

  res.status(201).json({
    success: true,
    data: { notification, recipientCount },
    message: scheduledFor ? `Scheduled for ${scheduledFor}` : `Sent to ${recipientCount} users`,
  });
});

exports.sendDelayAlert = catchAsync(async (req, res) => {
  const { busId, routeId, delayMinutes = 15, reason } = req.body;
  const title = '⏱ Bus Delay Alert';
  const body  = `Your bus is delayed by approximately ${delayMinutes} minutes.${reason ? ' ' + reason : ''}`;
  const notification = await Notification.create({
    title, body, type: 'delay',
    targetType: routeId ? 'route' : 'all',
    targetRouteId: routeId ? parseInt(routeId) : null,
    busId: null, status: 'sent', sentAt: new Date(),
    data: { priority: 'high', delayMinutes: String(delayMinutes) },
  });
  emitViaSocket(req, 'notification', { title, body, type: 'delay', priority: 'high' });
  try { if (routeId) await notificationService.sendToRoute(routeId, { title, body, type: 'delay' }); else await notificationService.sendToAll({ title, body, type: 'delay' }); } catch (_) {}
  res.json({ success: true, message: 'Delay alert sent.', data: { notification } });
});

exports.sendEmergency = catchAsync(async (req, res) => {
  const { message, busNumber, driverName, lat, lng } = req.body;
  const title = '🚨 Emergency Alert';
  const body  = message || `Emergency reported${busNumber ? ` on Bus ${busNumber}` : ''}.`;
  const notification = await Notification.create({
    title, body, type: 'emergency', targetType: 'all',
    status: 'sent', sentAt: new Date(),
    data: { priority: 'critical', busNumber, driverName, lat, lng },
  });
  emitViaSocket(req, 'emergency_alert', { title, body, busNumber, driverName, lat, lng, message: body });
  emitViaSocket(req, 'notification',    { title, body, type: 'emergency', priority: 'critical' });
  try { await notificationService.sendToAll({ title, body, type: 'emergency' }); } catch (_) {}
  res.status(201).json({ success: true, data: { notification }, message: 'Emergency broadcast sent.' });
});

exports.sendToRoute = catchAsync(async (req, res) => {
  const { routeId } = req.params;
  const { title, body, type = 'general', priority = 'normal' } = req.body;
  if (!title || !body) return res.status(400).json({ success: false, message: 'Title and body required' });
  const notification = await Notification.create({
    title, body, type, targetType: 'route',
    targetRouteId: parseInt(routeId),
    status: 'sent', sentAt: new Date(), data: { priority },
  });
  emitToRoom(req, `route:${routeId}`, 'notification', { title, body, type, priority });
  try { await notificationService.sendToRoute(routeId, { title, body, type, data: { priority } }); } catch (_) {}
  res.status(201).json({ success: true, data: { notification } });
});

exports.markRead = catchAsync(async (req, res) => {
  readSet.add(`${req.user.id}:${req.params.id}`);
  res.json({ success: true, message: 'Marked as read' });
});

exports.markAllRead = catchAsync(async (req, res) => {
  const notifications = await Notification.findAll({ attributes: ['id'], where: { status: 'sent' } });
  notifications.forEach(n => readSet.add(`${req.user.id}:${n.id}`));
  res.json({ success: true, message: 'All marked as read' });
});

exports.deleteNotification = catchAsync(async (req, res) => {
  await Notification.destroy({ where: { id: req.params.id } });
  res.json({ success: true });
});
