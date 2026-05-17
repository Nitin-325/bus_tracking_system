module.exports = (sequelize, DataTypes) => {
  const Attendance = sequelize.define('Attendance', {
    id:              { type: DataTypes.INTEGER.UNSIGNED, primaryKey:true, autoIncrement:true },
    date:            { type: DataTypes.DATEONLY, allowNull:false, defaultValue: DataTypes.NOW },
    checkInTime:     { type: DataTypes.DATE, allowNull:true },
    checkInStop:     { type: DataTypes.STRING, allowNull:true },
    checkInLocation: { type: DataTypes.JSON, allowNull:true },
    checkOutTime:    { type: DataTypes.DATE, allowNull:true },
    checkOutStop:    { type: DataTypes.STRING, allowNull:true },
    method:          { type: DataTypes.ENUM('qr','geofence','manual'), allowNull:false, defaultValue:'manual' },
    present:         { type: DataTypes.BOOLEAN, defaultValue:true },
    studentId:       { type: DataTypes.INTEGER.UNSIGNED, allowNull:false },
    busId:           { type: DataTypes.INTEGER.UNSIGNED, allowNull:false },
    routeId:         { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
  }, {
    indexes: [{ fields:['studentId','date'] }, { fields:['busId','date'] }, { fields:['date'] }],
  });
  return Attendance;
};
