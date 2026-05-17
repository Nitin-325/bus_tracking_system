const { getDistance } = require('geolib');
const logger = require('../utils/logger');

/**
 * Calculate ETA to each upcoming stop based on current location and speed.
 * Falls back to distance/average-speed estimate when Google Maps unavailable.
 */
const calculateETA = async (bus, currentCoords) => {
  try {
    const route = bus.assignedRoute;
    if (!route?.stops?.length) return null;

    const { lat, lng } = currentCoords;
    const speed = bus.lastLocation?.speed || 20; // km/h fallback

    // Find the next stop (closest ahead in route order)
    let nearestStopIndex = 0;
    let minDistance = Infinity;

    route.stops.forEach((stop, index) => {
      const dist = getDistance(
        { latitude: lat, longitude: lng },
        { latitude: stop.lat, longitude: stop.lng }
      );
      if (dist < minDistance) {
        minDistance = dist;
        nearestStopIndex = index;
      }
    });

    // Build ETA for all remaining stops
    const etaList = [];
    let cumulativeDistanceMeters = 0;
    let prevCoord = { latitude: lat, longitude: lng };

    for (let i = nearestStopIndex; i < route.stops.length; i++) {
      const stop = route.stops[i];
      const stopCoord = { latitude: stop.lat, longitude: stop.lng };
      cumulativeDistanceMeters += getDistance(prevCoord, stopCoord);

      const distanceKm = cumulativeDistanceMeters / 1000;
      const effectiveSpeed = Math.max(speed, 5); // minimum 5 km/h
      const etaMinutes = Math.round((distanceKm / effectiveSpeed) * 60);
      const etaTime = new Date(Date.now() + etaMinutes * 60 * 1000);

      etaList.push({
        stopName: stop.name,
        stopOrder: stop.order,
        distanceKm: Math.round(distanceKm * 10) / 10,
        etaMinutes,
        etaTime: etaTime.toISOString(),
      });

      prevCoord = stopCoord;
    }

    return {
      nextStop: etaList[0] || null,
      allStops: etaList,
      calculatedAt: new Date().toISOString(),
    };
  } catch (err) {
    logger.error(`ETA calculation error: ${err.message}`);
    return null;
  }
};

module.exports = { calculateETA };
