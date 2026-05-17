/**
 * Migration: Add homeLocationLat, homeLocationLng to Users table
 * Run once: node src/seeds/migrate_home_location.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { sequelize } = require('../config/database');

async function migrate() {
  const qi = sequelize.getQueryInterface();
  const tableDesc = await qi.describeTable('Users');

  if (!tableDesc.homeLocationLat) {
    await qi.addColumn('Users', 'homeLocationLat', {
      type: require('sequelize').DataTypes.DECIMAL(10, 8),
      allowNull: true,
      after: 'busStop',
    });
    console.log('✅ Added homeLocationLat');
  } else { console.log('⏭  homeLocationLat already exists'); }

  if (!tableDesc.homeLocationLng) {
    await qi.addColumn('Users', 'homeLocationLng', {
      type: require('sequelize').DataTypes.DECIMAL(11, 8),
      allowNull: true,
      after: 'homeLocationLat',
    });
    console.log('✅ Added homeLocationLng');
  } else { console.log('⏭  homeLocationLng already exists'); }

  console.log('✅ Migration complete.');
  process.exit(0);
}

migrate().catch(err => { console.error('❌ Migration failed:', err); process.exit(1); });
