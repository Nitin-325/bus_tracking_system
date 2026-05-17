module.exports = (sequelize, DataTypes) => {
  const Location = sequelize.define('Location', {
    id:          { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    busId:       { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    driverId:    { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    routeId:     { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    coordinates: { type: DataTypes.JSON, allowNull: false },   // { lat, lng }
    speed:       { type: DataTypes.FLOAT, defaultValue: 0 },
    heading:     { type: DataTypes.FLOAT, defaultValue: 0 },
    accuracy:    { type: DataTypes.FLOAT, allowNull: true },
    tripDate:    { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
    isOnTrip:    { type: DataTypes.BOOLEAN, defaultValue: true },
    nextStop:    { type: DataTypes.STRING, allowNull: true },
    etaMinutes:  { type: DataTypes.INTEGER, allowNull: true },
  }, {
    timestamps: true,
    indexes: [
      { fields: ['busId'] },
      { fields: ['busId', 'createdAt'] },
    ],
  });

  return Location;
};