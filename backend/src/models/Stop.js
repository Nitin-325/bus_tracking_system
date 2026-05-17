/**
 * Stop Model — High-precision bus stop coordinates
 * Stores verified lat/lng so geocoding is never repeated for the same stop.
 */
module.exports = (sequelize, DataTypes) => {
  const Stop = sequelize.define('Stop', {
    id: {
      type: DataTypes.INTEGER.UNSIGNED,
      primaryKey: true,
      autoIncrement: true,
    },
    name: {
      type: DataTypes.STRING(150),
      allowNull: false,
      comment: 'Canonical display name, e.g. "SSBT College, Bambhori"',
    },
    nameSlug: {
      // Normalised lowercase key used for duplicate detection
      type: DataTypes.STRING(150),
      allowNull: false,
      unique: true,
      comment: 'Lowercase, whitespace-collapsed version of name for dedup',
    },
    latitude: {
      // DECIMAL(10,8) → precision up to ~1 mm at equator
      type: DataTypes.DECIMAL(10, 8),
      allowNull: false,
    },
    longitude: {
      type: DataTypes.DECIMAL(11, 8),
      allowNull: false,
    },
    address: {
      type: DataTypes.STRING(300),
      allowNull: true,
      comment: 'Full formatted address returned by geocoding API',
    },
    placeId: {
      // Google Place ID — uniquely identifies the physical place forever
      type: DataTypes.STRING(200),
      allowNull: true,
      unique: true,
      comment: 'Google Maps Place ID for canonical, API-independent identification',
    },
    geocodeSource: {
      type: DataTypes.ENUM('google', 'nominatim', 'mapbox', 'manual'),
      allowNull: false,
      defaultValue: 'manual',
      comment: 'Which API (or manual drag) produced the final coordinates',
    },
    isVerified: {
      // Admin must explicitly verify; unverified stops show a warning on map
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    geofenceRadius: {
      type: DataTypes.SMALLINT.UNSIGNED,
      defaultValue: 150,
      comment: 'Geofence trigger radius in metres for arrival notifications',
    },
    notes: {
      type: DataTypes.TEXT,
      allowNull: true,
      comment: 'Admin notes, e.g. "Use gate 2 entrance, not main road marker"',
    },
  }, {
    indexes: [
      { fields: ['nameSlug'] },
      { fields: ['isVerified'] },
      { fields: ['latitude', 'longitude'] },
    ],
  });

  return Stop;
};
