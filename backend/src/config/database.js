const { Sequelize, DataTypes, Op } = require('sequelize');
const logger = require('../utils/logger');

const missing = ['DB_NAME', 'DB_USER', 'DB_HOST'].filter(k => !process.env[k]);
if (missing.length) {
  console.error('\n❌  Missing .env vars:', missing.join(', '), '\n');
  process.exit(1);
}

const sequelize = new Sequelize(
  process.env.DB_NAME, process.env.DB_USER, process.env.DB_PASSWORD || '',
  {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 3306,
    dialect: 'mysql', logging: false,
    pool: { max:10, min:0, acquire:30000, idle:10000 },
    dialectOptions: { connectTimeout: 10000 },
  }
);

// Load models
const User         = require('../models/User')(sequelize, DataTypes);
const Bus          = require('../models/Bus')(sequelize, DataTypes);
const Route        = require('../models/Route')(sequelize, DataTypes);
const Attendance   = require('../models/Attendance')(sequelize, DataTypes);
const Location     = require('../models/Location')(sequelize, DataTypes);
const Notification = require('../models/Notification')(sequelize, DataTypes);
const Stop         = require('../models/Stop')(sequelize, DataTypes);
const Message      = require('../models/Message')(sequelize, DataTypes);

// ── ALL associations defined HERE (not in models) ─────────────────────────────
// Using constraints:false prevents FK constraint errors on sync
Bus.belongsTo(Route, { foreignKey:'assignedRouteId', as:'assignedRoute',  constraints:false });
Route.hasMany(Bus,   { foreignKey:'assignedRouteId', as:'buses',          constraints:false });
Bus.belongsTo(User,  { foreignKey:'assignedDriverId',as:'assignedDriver', constraints:false });
User.hasOne(Bus,     { foreignKey:'assignedDriverId',as:'assignedBus',    constraints:false });
User.belongsTo(Route,{ foreignKey:'enrolledRouteId', as:'enrolledRoute',  constraints:false });
Route.hasMany(User,  { foreignKey:'enrolledRouteId', as:'students',       constraints:false });
Attendance.belongsTo(User, { foreignKey:'studentId', as:'student',        constraints:false });
Attendance.belongsTo(Bus,  { foreignKey:'busId',     as:'bus',            constraints:false });
User.hasMany(Attendance,   { foreignKey:'studentId', as:'attendances',    constraints:false });
Bus.hasMany(Attendance,    { foreignKey:'busId',     as:'busAttendances', constraints:false });
Location.belongsTo(Bus,    { foreignKey:'busId',     as:'bus',            constraints:false });
Bus.hasMany(Location,      { foreignKey:'busId',     as:'locations',      constraints:false });
Notification.belongsTo(Route, { foreignKey:'targetRouteId', as:'targetRoute', constraints:false });
// Message associations
Message.belongsTo(User, { foreignKey:'senderId',   as:'sender',   constraints:false });
Message.belongsTo(User, { foreignKey:'receiverId', as:'receiver', constraints:false });
User.hasMany(Message,   { foreignKey:'senderId',   as:'sentMessages',     constraints:false });
User.hasMany(Message,   { foreignKey:'receiverId', as:'receivedMessages', constraints:false });
// Stop has no FK associations; Routes embed stop IDs in JSON
// If you later link them: RouteStop.belongsTo(Stop, { ... });

const connectDB = async () => {
  try {
    await sequelize.authenticate();
    logger.info('✅ MySQL connected to ' + process.env.DB_HOST + ':' + (process.env.DB_PORT || 3306));
  } catch (err) {
    if (err.name === 'SequelizeConnectionRefusedError') {
      console.error('\n❌  MySQL not running — open XAMPP and START MySQL\n');
    } else if (err.name === 'SequelizeAccessDeniedError') {
      console.error('\n❌  Wrong DB username/password in .env\n');
    } else if (err.original?.code === 'ER_BAD_DB_ERROR') {
      console.error('\n❌  Database "' + process.env.DB_NAME + '" does not exist.');
      console.error('   Run:  CREATE DATABASE ' + process.env.DB_NAME + ';\n');
    } else {
      console.error('\n❌  DB error:', err.message, '\n');
    }
    throw err;
  }

  // SAFE sync: creates missing tables, never modifies existing ones
  // This avoids all alter:true ENUM/FK bugs in Sequelize 6 + MySQL
  await sequelize.sync({ force: false, alter: false });
  logger.info('✅ Tables synced');
};

module.exports = { sequelize, Op, connectDB, User, Bus, Route, Attendance, Location, Notification, Stop, Message };
