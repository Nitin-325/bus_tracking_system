/**
 * route.routes.js
 * Mount on /api/routes in app.js
 */
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/route.controller');
const { protect, restrictTo } = require('../middleware/auth');

// Public — students and drivers can read routes + stops
router.get('/',          ctrl.getAllRoutes);
router.get('/:id',       ctrl.getRoute);
router.get('/:id/stops', ctrl.getRouteStops); // NEW: resolved lat/lng from Stop table

// Admin only
router.use(protect, restrictTo('admin'));
router.post('/',    ctrl.createRoute);
router.patch('/:id', ctrl.updateRoute);
router.delete('/:id', ctrl.deleteRoute);

module.exports = router;
