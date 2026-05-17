module.exports = (sequelize, DataTypes) => {
  const Route = sequelize.define('Route', {
    id:                { type: DataTypes.INTEGER.UNSIGNED, primaryKey:true, autoIncrement:true },
    routeName:         { type: DataTypes.STRING, allowNull:false, validate:{ notEmpty:{ msg:'Route name required' } } },
    routeNumber:       { type: DataTypes.STRING, allowNull:false, unique:true, validate:{ notEmpty:{ msg:'Route number required' } } },
    description:       { type: DataTypes.TEXT, allowNull:true },
    stops:             { type: DataTypes.JSON, allowNull:true },
    startTime:         { type: DataTypes.STRING, allowNull:false },
    endTime:           { type: DataTypes.STRING, allowNull:false },
    daysOfOperation:   { type: DataTypes.JSON, allowNull:false, defaultValue:['Mon','Tue','Wed','Thu','Fri'] },
    polyline:          { type: DataTypes.TEXT, allowNull:true },
    totalDistance:     { type: DataTypes.FLOAT, allowNull:true },
    estimatedDuration: { type: DataTypes.FLOAT, allowNull:true },
    isActive:          { type: DataTypes.BOOLEAN, defaultValue:true },
    enrolledStudents:  { type: DataTypes.INTEGER.UNSIGNED, defaultValue:0 },
    color:             { type: DataTypes.STRING(7), allowNull:true, defaultValue:'#3b82f6' },
  }, {
    indexes: [{ fields:['routeNumber'] }, { fields:['isActive'] }],
  });
  return Route;
};
