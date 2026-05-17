const express = require('express');
const router = express.Router();
const attendanceController = require('../controllers/attendance.controller');
const { protect, restrictTo } = require('../middleware/auth');

router.use(protect);
router.post('/check-in', restrictTo('student'), attendanceController.checkIn);
router.post('/check-out', restrictTo('student'), attendanceController.checkOut);
router.get('/my-history', restrictTo('student'), attendanceController.getMyAttendance);
router.get('/bus/:busId', restrictTo('admin', 'driver'), attendanceController.getBusAttendance);

module.exports = router;
