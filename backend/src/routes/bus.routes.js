// bus.routes.js
const express = require('express');
const router = express.Router();
const busController = require('../controllers/bus.controller');
const { protect, restrictTo } = require('../middleware/auth');

router.use(protect);
router.get('/', busController.getAllBuses);
router.get('/:id', busController.getBus);
router.post('/', restrictTo('admin'), busController.createBus);
router.patch('/:id', restrictTo('admin'), busController.updateBus);
router.delete('/:id', restrictTo('admin'), busController.deleteBus);
router.patch('/:id/assign-driver', restrictTo('admin'), busController.assignDriver);

module.exports = router;
