module.exports = (sequelize, DataTypes) => {
  const Notification = sequelize.define('Notification', {
    id:            { type: DataTypes.INTEGER.UNSIGNED, primaryKey:true, autoIncrement:true },
    title:         { type: DataTypes.STRING, allowNull:false },
    body:          { type: DataTypes.TEXT, allowNull:false },
    type:          { type: DataTypes.ENUM('arrival','delay','route_change','emergency','general','geofence'), allowNull:false, defaultValue:'general' },
    targetType:    { type: DataTypes.ENUM('all','route','student','driver'), allowNull:false, defaultValue:'all' },
    targetUsers:   { type: DataTypes.JSON, allowNull:true },
    sentCount:     { type: DataTypes.INTEGER.UNSIGNED, defaultValue:0 },
    failedCount:   { type: DataTypes.INTEGER.UNSIGNED, defaultValue:0 },
    status:        { type: DataTypes.ENUM('pending','sent','failed'), defaultValue:'pending' },
    data:          { type: DataTypes.JSON, allowNull:true },
    scheduledFor:  { type: DataTypes.DATE, allowNull:true },
    sentAt:        { type: DataTypes.DATE, allowNull:true },
    targetRouteId: { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
    busId:         { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
  }, {
    indexes: [{ fields:['type','createdAt'] }, { fields:['targetRouteId'] }, { fields:['status'] }],
  });
  return Notification;
};
