// message.routes.js
const express = require('express');
const router  = express.Router();
const m       = require('../controllers/message.controller');
const { protect, restrictTo } = require('../middleware/auth');

router.use(protect);

// Messaging — any authenticated user (admin or driver)
router.post('/send',            m.sendMessage);
router.get('/sent',             m.getSent);
router.get('/incoming',         m.getIncoming);
router.get('/inbox',            m.getInbox);

// Mark read
router.patch('/read-all',       m.markAllRead);
router.patch('/:id/read',       m.markRead);
router.delete('/:id',           m.deleteMessage);

// Contact lists — anyone authenticated can get admins to message them
router.get('/contacts/admins',  m.getAdmins);
// Only admin can see driver list
router.get('/contacts/drivers', restrictTo('admin'), m.getDrivers);

module.exports = router;
