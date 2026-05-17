const { Op } = require('sequelize');
const { User, Notification } = require('../config/database');
const { getMessaging } = require('../config/firebase');
const logger = require('../utils/logger');

const sendPushNotification = async ({ tokens, title, body, type, data = {} }) => {
  if (!tokens?.length) return { successCount: 0, failureCount: 0 };

  try {
    const messaging = getMessaging();
    if (!messaging) {
      logger.warn('Firebase not initialized. Skipping push notification.');
      return { successCount: 0, failureCount: 0 };
    }

    const message = {
      notification: { title, body },
      data: { type, ...data },
      tokens,
      android: {
        priority: type === 'emergency' ? 'high' : 'normal',
        notification: { sound: 'default', channelId: 'bus_tracking' },
      },
      apns: {
        payload: { aps: { sound: 'default', badge: 1 } },
      },
    };

    const response = await messaging.sendEachForMulticast(message);
    logger.info(`FCM: ${response.successCount} sent, ${response.failureCount} failed`);
    return { successCount: response.successCount, failureCount: response.failureCount };
  } catch (err) {
    logger.error(`FCM send error: ${err.message}`);
    return { successCount: 0, failureCount: tokens.length };
  }
};

const sendToRoute = async (routeId, { title, body, type, data = {} }) => {
  // FIX: use correct column name "enrolledRouteId" (not "enrolledRoute")
  const users = await User.scope('withFcmToken').findAll({
    where: {
      enrolledRouteId: routeId,
      isActive: true,
      fcmToken: { [Op.ne]: null },
    },
  });

  const tokens = users.map((u) => u.fcmToken).filter(Boolean);
  const result = await sendPushNotification({ tokens, title, body, type, data });

  await Notification.create({
    title,
    body,
    type,
    targetType: 'route',
    targetRouteId: routeId,  // FIX: correct field name is targetRouteId
    sentCount:   result.successCount,
    failedCount: result.failureCount,
    status:  'sent',
    sentAt:  new Date(),
  });

  return result;
};

const sendToAll = async ({ title, body, type, data = {} }) => {
  const users = await User.scope('withFcmToken').findAll({
    where: {
      isActive: true,
      fcmToken: { [Op.ne]: null },
    },
  });

  const tokens = users.map((u) => u.fcmToken).filter(Boolean);
  return sendPushNotification({ tokens, title, body, type, data });
};

const sendToAdmins = async ({ title, body, type, data = {} }) => {
  const admins = await User.scope('withFcmToken').findAll({
    where: {
      role: 'admin',
      isActive: true,
      fcmToken: { [Op.ne]: null },
    },
  });

  const tokens = admins.map((u) => u.fcmToken).filter(Boolean);
  return sendPushNotification({ tokens, title, body, type, data });
};

module.exports = { sendToRoute, sendToAll, sendToAdmins, sendPushNotification };
