const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const authController = require('../controllers/auth.controller');
const { protect } = require('../middleware/auth');

router.post('/register', [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be 8+ characters'),
  body('role').optional().isIn(['student', 'driver', 'admin']).withMessage('Invalid role'),
], authController.register);

router.post('/login', [
  body('email').optional().isEmail().normalizeEmail(),
  body('password').optional().notEmpty(),
], authController.login);

router.get('/me', protect, authController.getMe);
router.patch('/update-fcm-token', protect, authController.updateFcmToken);
router.patch('/change-password', protect, authController.changePassword);

module.exports = router;

// Update student home stop
router.patch('/update-home-stop', protect, authController.updateHomeStop);
