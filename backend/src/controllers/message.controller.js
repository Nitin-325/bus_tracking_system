// message.controller.js — Direct messaging between drivers and admin
const { Message, User, Op } = require('../config/database');
const AppError   = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');

const emitToRoom = (req, room, event, payload) => {
  try {
    const io = req.app.get('io');
    if (io) io.to(room).emit(event, payload);
  } catch (_) {}
};

// ── Get inbox (messages received by current user) ─────────────────────────────
exports.getInbox = catchAsync(async (req, res) => {
  const messages = await Message.findAll({
    where: { receiverId: req.user.id },
    include: [{ model: User, as: 'sender', attributes: ['id', 'name', 'role'] }],
    order: [['createdAt', 'DESC']],
    limit: 100,
  });
  const unreadCount = messages.filter(m => !m.isRead).length;
  res.json({ success: true, data: { messages, unreadCount } });
});

// ── Get incoming messages for the current user ────────────────────────────────
// Admin: only shows messages FROM drivers (not admin's own sent messages looping back)
// Driver: shows ALL messages received (mainly from admin)
exports.getIncoming = catchAsync(async (req, res) => {
  const whereClause = {
    receiverId: req.user.id,
    senderId: { [Op.ne]: req.user.id }, // never self-messages
  };

  // Admins only see driver-originated messages in their incoming box
  if (req.user.role === 'admin') {
    whereClause.senderRole = 'driver';
  }
  // Drivers see ALL incoming (from admin, system, etc.)

  const messages = await Message.findAll({
    where: whereClause,
    include: [{ model: User, as: 'sender', attributes: ['id', 'name', 'role'] }],
    order: [['createdAt', 'DESC']],
    limit: 100,
  });
  const unreadCount = messages.filter(m => !m.isRead).length;
  res.json({ success: true, data: { messages, unreadCount } });
});

// ── Get sent box (messages sent by current user, NOT to self) ─────────────────
exports.getSent = catchAsync(async (req, res) => {
  const messages = await Message.findAll({
    where: {
      senderId: req.user.id,
      receiverId: { [Op.ne]: req.user.id }, // exclude self-messages
    },
    include: [{ model: User, as: 'receiver', attributes: ['id', 'name', 'role'] }],
    order: [['createdAt', 'DESC']],
    limit: 100,
  });
  res.json({ success: true, data: { messages } });
});

// ── Send a message ─────────────────────────────────────────────────────────────
exports.sendMessage = catchAsync(async (req, res) => {
  const { receiverId, subject, body, type = 'general', priority = 'normal' } = req.body;

  if (!receiverId || !subject || !body)
    return res.status(400).json({ success: false, message: 'receiverId, subject and body are required' });

  // Prevent self-messaging
  if (parseInt(receiverId) === req.user.id)
    return res.status(400).json({ success: false, message: 'Cannot send a message to yourself' });

  const receiver = await User.findByPk(receiverId, { attributes: ['id', 'name', 'role'] });
  if (!receiver)
    return res.status(404).json({ success: false, message: 'Recipient not found' });

  const message = await Message.create({
    senderId:   req.user.id,
    receiverId: parseInt(receiverId),
    senderRole: req.user.role,
    subject, body, type, priority,
  });

  const full = await Message.findByPk(message.id, {
    include: [
      { model: User, as: 'sender',   attributes: ['id', 'name', 'role'] },
      { model: User, as: 'receiver', attributes: ['id', 'name', 'role'] },
    ],
  });

  // Real-time: notify receiver in their personal room
  emitToRoom(req, `user:${receiverId}`, 'new_message', { message: full });

  // If driver sending to admin, also emit driver_message event for admin dashboard
  if (req.user.role === 'driver') {
    emitToRoom(req, `user:${receiverId}`, 'driver_message', {
      messageId:  full.id,
      title:      subject,
      body,
      driverName: full.sender?.name || 'Driver',
      senderId:   req.user.id,
      priority,
    });
  }

  res.status(201).json({
    success: true,
    data: { message: full },
    message: `Message sent to ${receiver.name}`,
  });
});

// ── Mark a single message as read ────────────────────────────────────────────
exports.markRead = catchAsync(async (req, res) => {
  const msg = await Message.findOne({ where: { id: req.params.id, receiverId: req.user.id } });
  if (!msg) return res.status(404).json({ success: false, message: 'Message not found' });
  await msg.update({ isRead: true });
  res.json({ success: true, message: 'Marked as read' });
});

// ── Mark all inbox messages as read ──────────────────────────────────────────
exports.markAllRead = catchAsync(async (req, res) => {
  await Message.update(
    { isRead: true },
    { where: { receiverId: req.user.id, isRead: false } }
  );
  res.json({ success: true, message: 'All messages marked as read' });
});

// ── Delete a message ──────────────────────────────────────────────────────────
exports.deleteMessage = catchAsync(async (req, res) => {
  const msg = await Message.findOne({ where: { id: req.params.id } });
  if (!msg) return res.status(404).json({ success: false, message: 'Message not found' });
  if (msg.senderId !== req.user.id && msg.receiverId !== req.user.id && req.user.role !== 'admin')
    return res.status(403).json({ success: false, message: 'Not authorized' });
  await msg.destroy();
  res.json({ success: true, message: 'Deleted' });
});

// ── Get admins list ───────────────────────────────────────────────────────────
exports.getAdmins = catchAsync(async (req, res) => {
  const admins = await User.findAll({
    where: { role: 'admin', isActive: true },
    attributes: ['id', 'name', 'email'],
  });
  res.json({ success: true, data: { admins } });
});

// ── Get drivers list (admin only) ─────────────────────────────────────────────
exports.getDrivers = catchAsync(async (req, res) => {
  const drivers = await User.findAll({
    where: { role: 'driver', isActive: true },
    attributes: ['id', 'name', 'email'],
  });
  res.json({ success: true, data: { drivers } });
});
