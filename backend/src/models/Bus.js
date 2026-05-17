module.exports = (sequelize, DataTypes) => {
  const Bus = sequelize.define('Bus', {
    id:                   { type: DataTypes.INTEGER.UNSIGNED, primaryKey:true, autoIncrement:true },
    busNumber:            { type: DataTypes.STRING, allowNull:false, unique:true,
                            set(v){ this.setDataValue('busNumber', v?.toUpperCase()); },
                            validate:{ notEmpty:{ msg:'Bus number required' } } },
    registrationNumber:   { type: DataTypes.STRING, allowNull:false, unique:true,
                            set(v){ this.setDataValue('registrationNumber', v?.toUpperCase()); },
                            validate:{ notEmpty:{ msg:'Registration required' } } },
    capacity:             { type: DataTypes.INTEGER.UNSIGNED, allowNull:false,
                            validate:{ min:{ args:[1], msg:'Capacity >= 1' } } },
    currentOccupancy:     { type: DataTypes.INTEGER.UNSIGNED, defaultValue:0 },
    model:                { type: DataTypes.STRING, allowNull:true },
    year:                 { type: DataTypes.INTEGER, allowNull:true },
    status:               { type: DataTypes.ENUM('active','inactive','maintenance','in_transit','paused'), defaultValue:'inactive' },
    isOnTrip:             { type: DataTypes.BOOLEAN, defaultValue:false },
    currentTripStartTime: { type: DataTypes.DATE, allowNull:true },
    lastLocation:         { type: DataTypes.JSON, allowNull:true },
    lastMaintenanceDate:  { type: DataTypes.DATE, allowNull:true },
    nextMaintenanceDate:  { type: DataTypes.DATE, allowNull:true },
    gpsDeviceId:          { type: DataTypes.STRING, allowNull:true },
    assignedRouteId:      { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
    assignedDriverId:     { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
  }, {
    indexes: [{ fields:['status'] }, { fields:['assignedRouteId'] }, { fields:['assignedDriverId'] }],
  });
  Bus.prototype.getOccupancyPercentage = function () {
    return this.capacity ? Math.round((this.currentOccupancy / this.capacity) * 100) : 0;
  };
  return Bus;
};
