const express = require('express');
const router = express.Router();
const locationController = require('../controllers/location.controller');
const { protect, restrictTo } = require('../middleware/auth');

router.use(protect);
router.post('/update', restrictTo('driver'), locationController.updateLocation);
router.get('/bus/:busId/live', locationController.getLiveBusLocation);
router.get('/bus/:busId/history', locationController.getBusLocationHistory);
router.get('/route/:routeId/all-buses', locationController.getAllBusesOnRoute);

module.exports = router;
