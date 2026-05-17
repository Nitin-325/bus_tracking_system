const bcrypt = require('bcryptjs');

module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define('User', {
    id:                   { type: DataTypes.INTEGER.UNSIGNED, primaryKey:true, autoIncrement:true },
    name:                 { type: DataTypes.STRING(100), allowNull:false, validate:{ notEmpty:{ msg:'Name required' } } },
    email:                { type: DataTypes.STRING, allowNull:false, unique:true, validate:{ isEmail:{ msg:'Invalid email' } } },
    password:             { type: DataTypes.STRING, allowNull:false, validate:{ len:{ args:[8], msg:'Password min 8 chars' } } },
    role:                 { type: DataTypes.ENUM('student','driver','admin'), allowNull:false, defaultValue:'student' },
    phone:                { type: DataTypes.STRING, allowNull:true },
    studentId:            { type: DataTypes.STRING, allowNull:true },
    // Home stop name (text, for display)
    busStop:              { type: DataTypes.STRING, allowNull:true, comment:'Name of nearest bus stop to home' },
    // Home location coordinates — set during registration and shown on map
    homeLocationLat:      { type: DataTypes.DECIMAL(10,8), allowNull:true, comment:'Latitude of student home stop' },
    homeLocationLng:      { type: DataTypes.DECIMAL(11,8), allowNull:true, comment:'Longitude of student home stop' },
    licenseNumber:        { type: DataTypes.STRING, allowNull:true },
    isOnDuty:             { type: DataTypes.BOOLEAN, defaultValue:false },
    fcmToken:             { type: DataTypes.STRING(500), allowNull:true },
    isActive:             { type: DataTypes.BOOLEAN, defaultValue:true },
    isEmailVerified:      { type: DataTypes.BOOLEAN, defaultValue:false },
    passwordChangedAt:    { type: DataTypes.DATE, allowNull:true },
    passwordResetToken:   { type: DataTypes.STRING, allowNull:true },
    passwordResetExpires: { type: DataTypes.DATE, allowNull:true },
    lastLogin:            { type: DataTypes.DATE, allowNull:true },
    profilePhoto:         { type: DataTypes.STRING, allowNull:true },
    enrolledRouteId:      { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
    assignedBusId:        { type: DataTypes.INTEGER.UNSIGNED, allowNull:true },
  }, {
    defaultScope: { attributes:{ exclude:['password','fcmToken'] } },
    scopes: {
      withPassword: { attributes:{ include:['password'] } },
      withFcmToken: { attributes:{ include:['fcmToken'] } },
      withSecrets:  { attributes:{ include:['password','fcmToken'] } },
    },
  });

  User.beforeSave(async (user) => {
    if (user.changed('password')) {
      user.password = await bcrypt.hash(user.password, 12);
      user.passwordChangedAt = new Date();
    }
  });

  User.prototype.comparePassword = async function (candidate) {
    return bcrypt.compare(candidate, this.password);
  };

  User.prototype.changedPasswordAfter = function (jwtTimestamp) {
    if (this.passwordChangedAt) {
      return jwtTimestamp < Math.floor(this.passwordChangedAt.getTime() / 1000);
    }
    return false;
  };

  return User;
};
