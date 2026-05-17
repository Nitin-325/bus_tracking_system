const express = require('express');
const router = express.Router();

// Public config endpoint for frontend to fetch non-sensitive runtime values
router.get('/public', (req, res) => {
  const publicConfig = {
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || null,
  };
  res.json({ success: true, data: publicConfig });
});

module.exports = router;
