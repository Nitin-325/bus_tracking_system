const { Server } = require('socket.io');
const { socketAuth } = require('../middleware/auth');
const logger = require('../utils/logger');

let io;

const initSocket = (server) => {
  io = new Server(server, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
  });

  io.use(socketAuth);

  io.on('connection', (socket) => {
    const user = socket.user;
    logger.info(`Socket connected: ${user.name} (${user.role}) [${socket.id}]`);

    if (user.role === 'student' && user.enrolledRouteId) {
      socket.join(`route:${user.enrolledRouteId}`);
    }
    if (user.role === 'driver' && user.assignedBusId) {
      socket.join(`bus:${user.assignedBusId}`);
      socket.join('drivers');
    }
    if (user.role === 'admin') {
      socket.join('admins');
      // Admin gets all bus updates
      socket.join('all_buses');
    }
    // Every user joins their personal room for direct messages
    socket.join(`user:${user.id}`);

    socket.on('subscribe_bus', (busId) => {
      socket.join(`bus:${busId}`);
    });
    socket.on('unsubscribe_bus', (busId) => {
      socket.leave(`bus:${busId}`);
    });
    socket.on('ping', () => socket.emit('pong'));

    // ── Relay driver notifications to admins + students on that bus/route ──
    socket.on('driver_notification', (data) => {
      if (user.role !== 'driver') return;
      const payload = {
        id: Date.now(),
        title: data.title || 'Driver Alert',
        body: data.body || '',
        type: data.type || 'general',
        priority: data.type === 'breakdown' ? 'critical' : 'high',
        from: 'driver',
        driverName: user.name,
        busId: data.busId || user.assignedBusId,
      };
      // Send to admins room
      io.to('admins').emit('notification', payload);
      io.to('admins').emit('driver_message', payload);
      // Send to students on the same bus
      if (payload.busId) {
        io.to(`bus:${payload.busId}`).emit('notification', payload);
      }
      // Broadcast emergency to everyone
      if (data.type === 'breakdown') {
        io.emit('emergency_alert', {
          ...payload,
          busNumber: data.busNumber,
          driverName: user.name,
          message: data.body,
        });
      }
      logger.info(`Driver ${user.name} notified students/admins: ${data.type}`);
    });

    // ── Relay admin send_notification to targeted rooms ────────────────────
    socket.on('send_notification', (data) => {
      if (user.role !== 'admin') return;
      const payload = {
        id: Date.now(),
        title: data.title || 'Notification',
        body: data.body || '',
        type: data.type || 'general',
        priority: data.priority || 'normal',
        from: 'admin',
      };
      const target = data.targetType || 'all';
      if (target === 'all' || target === 'everyone') {
        io.emit('notification', payload);
      } else if (target === 'drivers') {
        io.to('drivers').emit('notification', payload);
      } else if (target === 'route' && data.targetRoute) {
        io.to(`route:${data.targetRoute}`).emit('notification', payload);
      } else if (target === 'bus' && data.targetBus) {
        io.to(`bus:${data.targetBus}`).emit('notification', payload);
      } else if (target === 'user' && data.targetUser) {
        io.to(`user:${data.targetUser}`).emit('notification', payload);
      } else {
        io.emit('notification', payload);
      }
      logger.info(`Admin ${user.name} broadcast notification [${target}]: ${data.title}`);
    });

    socket.on('disconnect', (reason) => {
      logger.info(`Socket disconnected: ${user.name} — ${reason}`);
    });
    socket.on('error', (err) => {
      logger.error(`Socket error for ${user.name}: ${err.message}`);
    });
  });

  logger.info('✅ Socket.IO initialized');

  // Start the bus simulator after a short delay (let DB settle)
  setTimeout(async () => {
    try {
      const { initSimulator } = require('../services/busSimulator.service');
      await initSimulator(io);
    } catch (err) {
      logger.error('Failed to start bus simulator: ' + err.message);
    }
  }, 3000);

  return io;
};

const getIO = () => {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
};

module.exports = { initSocket, getIO };
