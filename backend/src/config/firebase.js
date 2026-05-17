const logger = require('../utils/logger');

let firebaseApp = null;
let admin = null;

const initFirebase = () => {
  if (firebaseApp) return firebaseApp;

  // Skip Firebase if env vars are not configured
  if (!process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_CLIENT_EMAIL || !process.env.FIREBASE_PRIVATE_KEY) {
    logger.warn('⚠️  Firebase env vars not set — push notifications disabled. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY in .env to enable.');
    return null;
  }

  try {
    admin = require('firebase-admin');
    firebaseApp = admin.initializeApp({
      credential: admin.credential.cert({
        projectId:   process.env.FIREBASE_PROJECT_ID,
        privateKey:  process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      }),
    });
    logger.info('✅ Firebase Admin initialized');
    return firebaseApp;
  } catch (error) {
    logger.error(`Firebase initialization failed: ${error.message}`);
    return null;
  }
};

const getMessaging = () => {
  // If Firebase was never initialised (no env vars), return null safely
  if (!firebaseApp) {
    const app = initFirebase();
    if (!app) return null;
  }
  try {
    return admin.messaging();
  } catch (err) {
    logger.error(`getMessaging error: ${err.message}`);
    return null;
  }
};

module.exports = { initFirebase, getMessaging };
