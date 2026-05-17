// notification.routes.js — Advanced Communication Center routes
const express = require('express');
const router  = express.Router();
const n       = require('../controllers/notification.controller');
const { protect, restrictTo } = require('../middleware/auth');

router.use(protect);

// Admin-only
router.get('/',                   restrictTo('admin'),                    n.getAllNotifications);
router.get('/stats',              restrictTo('admin'),                    n.getStats);
router.post('/send',              restrictTo('admin'),                    n.sendNotification);  // FIX: admin only — drivers use /delay-alert or /driver/emergency
router.post('/route/:routeId',    restrictTo('admin'),                    n.sendToRoute);
router.delete('/:id',             restrictTo('admin'),                    n.deleteNotification);

// Admin + driver
router.get('/unread',             restrictTo('admin', 'driver', 'student'), n.getUnread);       // FIX: students can also fetch unread
router.post('/emergency',         restrictTo('admin', 'driver'),          n.sendEmergency);
router.post('/delay-alert',       restrictTo('admin', 'driver'),          n.sendDelayAlert);    // FIX: drivers can send delay alerts

// Any authenticated user
router.patch('/:id/read',         n.markRead);
router.patch('/read-all',         n.markAllRead);

module.exports = router;
