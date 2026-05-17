/**
 * stops.routes.js
 * Mount on /api/stops in app.js
 */
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/stops.controller');
const { protect, restrictTo } = require('../middleware/auth');

// Public (students/drivers can read verified stops)
router.get('/',          ctrl.getAllStops);
router.get('/search',    ctrl.searchStops);

// Admin only below
router.use(protect, restrictTo('admin'));

router.get('/geocode',             ctrl.geocodeStop);
router.post('/',                   ctrl.createStop);
router.patch('/:id',               ctrl.updateStop);
router.patch('/:id/coordinates',   ctrl.updateStopCoords);
router.delete('/:id',              ctrl.deleteStop);

module.exports = router;
