module.exports = (sequelize, DataTypes) => {
  const Message = sequelize.define('Message', {
    id:         { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    senderId:   { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    receiverId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    senderRole: { type: DataTypes.ENUM('admin', 'driver', 'student'), allowNull: false },
    subject:    { type: DataTypes.STRING(255), allowNull: false },
    body:       { type: DataTypes.TEXT, allowNull: false },
    isRead:     { type: DataTypes.BOOLEAN, defaultValue: false },
    type:       { type: DataTypes.ENUM('general', 'alert', 'emergency', 'delay'), defaultValue: 'general' },
    priority:   { type: DataTypes.ENUM('low', 'normal', 'high', 'critical'), defaultValue: 'normal' },
  }, {
    indexes: [
      { fields: ['senderId'] },
      { fields: ['receiverId'] },
      { fields: ['isRead'] },
    ],
  });
  return Message;
};
