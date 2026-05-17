const express = require('express');
const router = express.Router();
const driverController = require('../controllers/driver.controller');
const { protect, restrictTo } = require('../middleware/auth');

router.use(protect, restrictTo('driver'));

router.get('/my-bus',      driverController.getMyBus);
router.get('/my-route',    driverController.getMyRoute);
router.get('/trip-stats',  driverController.getTripStats);
router.post('/start-trip', driverController.startTrip);
router.post('/pause-trip', driverController.pauseTrip);
router.post('/end-trip',   driverController.endTrip);
router.post('/stop-status',driverController.updateStopStatus);
router.post('/emergency',  driverController.triggerEmergency);

module.exports = router;
