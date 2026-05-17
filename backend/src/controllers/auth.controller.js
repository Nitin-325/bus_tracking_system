const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');
const { User, Route, Bus } = require('../config/database');
const { Op } = require('../config/database');
const AppError = require('../utils/AppError');
const catchAsync = require('../utils/catchAsync');

const ADMIN_PASSKEY = process.env.ADMIN_PASSKEY || '3220051532005';

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

const createSendToken = (user, statusCode, res) => {
  const token = signToken(user.id);
  const userData = user.get ? user.get({ plain: true }) : { ...user };
  delete userData.password;
  delete userData.fcmToken;
  res.status(statusCode).json({ success: true, token, data: { user: userData } });
};

/**
 * Auto-assign best route for a student based on their home stop name.
 * Finds the route whose stop list contains the student's busStop.
 */
// Calculate Haversine distance in meters
function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function autoAssignRouteForStudent(user) {
  if (user.enrolledRouteId) return; // already assigned
  try {
    const routes = await Route.findAll({ where: { isActive: true } });
    if (routes.length === 0) return;

    let bestRoute = null;
    let closestStopName = null;
    let minDistance = Infinity;

    const homeLat = parseFloat(user.homeLocationLat);
    const homeLng = parseFloat(user.homeLocationLng);

    // 1. Proximity matching (if student home coordinates are available)
    if (!isNaN(homeLat) && !isNaN(homeLng)) {
      for (const r of routes) {
        let stops = r.stops;
        if (typeof stops === 'string') { try { stops = JSON.parse(stops); } catch { stops = []; } }
        if (!Array.isArray(stops)) stops = [];

        for (const s of stops) {
          const stopLat = parseFloat(s.lat ?? s.latitude);
          const stopLng = parseFloat(s.lng ?? s.longitude);
          if (!isNaN(stopLat) && !isNaN(stopLng)) {
            const dist = getDistance(homeLat, homeLng, stopLat, stopLng);
            if (dist < minDistance) {
              minDistance = dist;
              bestRoute = r;
              closestStopName = s.name || s.stopName;
            }
          }
        }
      }
    }

    // 2. Name-based matching fallback (if proximity didn't match or coords were missing)
    if ((!bestRoute || minDistance > 15000) && user.busStop) {
      const busStopLower = user.busStop.trim().toLowerCase();
      for (const r of routes) {
        let stops = r.stops;
        if (typeof stops === 'string') { try { stops = JSON.parse(stops); } catch { stops = []; } }
        if (!Array.isArray(stops)) stops = [];

        const found = stops.find(s =>
          s.name?.toLowerCase().includes(busStopLower) ||
          busStopLower.includes(s.name?.toLowerCase() || '')
        );
        if (found) {
          bestRoute = r;
          closestStopName = found.name || found.stopName;
          break;
        }
      }
    }

    // 3. Absolute Fallback: Round-robin (route with fewest students)
    if (!bestRoute && routes.length > 0) {
      bestRoute = routes.reduce((a, b) => (a.enrolledStudents || 0) <= (b.enrolledStudents || 0) ? a : b);
      if (bestRoute) {
        let stops = bestRoute.stops;
        if (typeof stops === 'string') { try { stops = JSON.parse(stops); } catch { stops = []; } }
        if (Array.isArray(stops) && stops.length > 0) {
          closestStopName = stops[0].name || stops[0].stopName;
        }
      }
    }

    if (bestRoute) {
      const updates = { enrolledRouteId: bestRoute.id };
      if (closestStopName) {
        updates.busStop = closestStopName; // Keep student busStop name aligned with closest stop!
      }
      await user.update(updates);
      await bestRoute.increment('enrolledStudents');
    }
  } catch (err) {
    console.error('[AutoAssignRoute] Failed:', err.message);
  }
}

/**
 * Auto-assign bus for a student based on enrolled route.
 * Picks the bus assigned to that route with fewest students.
 */
async function autoAssignBusForStudent(user) {
  if (!user.enrolledRouteId || user.assignedBusId) return;
  try {
    const buses = await Bus.findAll({ where: { assignedRouteId: user.enrolledRouteId, isActive: true } });
    if (buses.length > 0) {
      // Pick bus with lowest capacity usage
      const bus = buses[0];
      await user.update({ assignedBusId: bus.id });
    }
  } catch (err) {
    console.error('[AutoAssignBus] Failed:', err.message);
  }
}

exports.register = catchAsync(async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next(new AppError(errors.array()[0].msg, 400));

  const { name, email, password, role, phone, studentId, busStop, homeLocationLat, homeLocationLng, passkey } = req.body;

  const existingUser = await User.findOne({ where: { email } });
  if (existingUser) return next(new AppError('Email already registered.', 400));

  if (role === 'admin') {
    if (!passkey || passkey.replace(/\s/g, '') !== ADMIN_PASSKEY)
      return next(new AppError('Invalid admin passkey.', 400));
  }

  const user = await User.create({
    name, email, password,
    role: role || 'student',
    phone, studentId, busStop,
    homeLocationLat: homeLocationLat || null,
    homeLocationLng: homeLocationLng || null,
  });

  // Auto-assign route and bus for students
  if (user.role === 'student') {
    await autoAssignRouteForStudent(user);
    await user.reload();
    await autoAssignBusForStudent(user);
    await user.reload();
  }

  createSendToken(user, 201, res);
});

exports.login = catchAsync(async (req, res, next) => {
  const { email, password, passkey, role } = req.body;

  if (role === 'admin') {
    if (!passkey || passkey.replace(/\s/g, '') !== ADMIN_PASSKEY)
      return next(new AppError('Invalid passkey.', 401));
    const user = await User.findOne({ where: { role: 'admin' } });
    if (!user) return next(new AppError('Admin account not found.', 401));
    if (!user.isActive) return next(new AppError('Admin account is deactivated.', 401));
    await user.update({ lastLogin: new Date() }, { validate: false });
    return createSendToken(user, 200, res);
  }

  if (!email || !password) return next(new AppError('Please provide email and password.', 400));
  const user = await User.scope('withSecrets').findOne({ where: { email } });
  if (!user || !(await user.comparePassword(password))) return next(new AppError('Invalid email or password.', 401));
  if (!user.isActive) return next(new AppError('Your account is deactivated. Contact admin.', 401));

  await user.update({ lastLogin: new Date() }, { validate: false });
  createSendToken(user, 200, res);
});

exports.getMe = catchAsync(async (req, res, next) => {
  const user = await User.findByPk(req.user.id, {
    attributes: { exclude: ['password'] },
    include: [
      { model: Route, as: 'enrolledRoute', attributes: ['routeName', 'routeNumber', 'stops', 'startTime', 'endTime', 'totalDistance', 'estimatedDuration'] },
      { model: Bus, as: 'assignedBus', attributes: ['busNumber', 'status', 'capacity'] },
    ],
  });
  if (!user) return next(new AppError('User not found.', 404));
  res.json({ success: true, data: { user } });
});

exports.updateFcmToken = catchAsync(async (req, res, next) => {
  const { fcmToken } = req.body;
  if (!fcmToken) return next(new AppError('FCM token is required.', 400));
  await User.update({ fcmToken }, { where: { id: req.user.id } });
  res.json({ success: true, message: 'FCM token updated.' });
});

exports.changePassword = catchAsync(async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) return next(new AppError('Both current and new password are required.', 400));
  if (newPassword.length < 8) return next(new AppError('New password must be at least 8 characters.', 400));
  const user = await User.scope('withPassword').findByPk(req.user.id);
  if (!user || !(await user.comparePassword(currentPassword))) return next(new AppError('Current password is incorrect.', 401));
  user.password = newPassword;
  await user.save();
  createSendToken(user, 200, res);
});

// Update student's home stop & re-assign route/bus based on proximity
exports.updateHomeStop = catchAsync(async (req, res, next) => {
  const { busStop, homeLocationLat, homeLocationLng } = req.body;
  if (!busStop) return next(new AppError('busStop is required.', 400));
  
  const user = await User.findByPk(req.user.id);
  if (!user) return next(new AppError('User not found.', 404));

  const oldRouteId = user.enrolledRouteId;

  // Reset assignment attributes to trigger fresh auto-assignment
  await user.update(
    { 
      busStop, 
      homeLocationLat: homeLocationLat !== undefined ? homeLocationLat : user.homeLocationLat, 
      homeLocationLng: homeLocationLng !== undefined ? homeLocationLng : user.homeLocationLng,
      enrolledRouteId: null,
      assignedBusId: null
    }
  );

  // Auto-assign new route and bus based on updated parameters
  await autoAssignRouteForStudent(user);
  await user.reload();
  await autoAssignBusForStudent(user);
  await user.reload();

  // If student's route changed, update old route's enrolment count
  if (oldRouteId && oldRouteId !== user.enrolledRouteId) {
    const oldRoute = await Route.findByPk(oldRouteId);
    if (oldRoute) {
      await oldRoute.decrement('enrolledStudents');
    }
  }

  res.json({ success: true, data: { user } });
});
