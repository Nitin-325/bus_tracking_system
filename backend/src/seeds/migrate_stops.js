/**
 * migrate_stops.js
 *
 * One-time migration: reads the STOPS constants from jalgaon.seed.js
 * and inserts them into the new `Stops` table with isVerified = true.
 *
 * Run AFTER the Stops table has been created:
 *   node backend/src/seeds/migrate_stops.js
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const { sequelize, connectDB, Stop } = require('../config/database');

// ── Copy the STOPS object from jalgaon.seed.js ────────────────────────────────
const STOPS = {
  SSBT:      { name: 'SSBT College, Bambhori',      lat: 21.0037, lng: 75.5690 },
  AJINTHA:   { name: 'Ajintha Chowk',               lat: 21.0075, lng: 75.5735 },
  RAILWAY:   { name: 'Jalgaon Railway Station',     lat: 20.9983, lng: 75.5638 },
  PHULE:     { name: 'Phule Market',                lat: 21.0005, lng: 75.5660 },
  TOWER:     { name: 'Tower Chowk',                 lat: 21.0028, lng: 75.5672 },
  CBS:       { name: 'Central Bus Stand',           lat: 20.9975, lng: 75.5620 },
  PIMPRALA:  { name: 'Pimprala',                    lat: 21.0110, lng: 75.5598 },
  MEHRUN:    { name: 'Mehrun',                      lat: 21.0088, lng: 75.5635 },
  GANESH:    { name: 'Ganesh Colony',               lat: 21.0050, lng: 75.5648 },
  ZILHA:     { name: 'Zilha Peth',                  lat: 21.0020, lng: 75.5642 },
  AYODHYA:   { name: 'Ayodhya Nagar',               lat: 21.0095, lng: 75.5710 },
  SHAHU:     { name: 'Shahunagar',                  lat: 21.0062, lng: 75.5698 },
  NAVI:      { name: 'Navi Peth',                   lat: 21.0010, lng: 75.5655 },
  MJ:        { name: 'MJ College',                  lat: 21.0042, lng: 75.5718 },
  RAISONI:   { name: 'G.H. Raisoni College',        lat: 21.0060, lng: 75.5730 },
  GOVTPOLY:  { name: 'Government Polytechnic',      lat: 21.0038, lng: 75.5745 },
  CIVIL:     { name: 'Civil Hospital Jalgaon',      lat: 21.0130, lng: 75.5760 },
  BAHINABAI: { name: 'Bahinabai Garden',            lat: 20.9995, lng: 75.5650 },
  GANDHI:    { name: 'Gandhi Research Foundation',  lat: 21.0145, lng: 75.5810 },
  SAGAR:     { name: 'Sagar Park',                  lat: 21.0100, lng: 75.5620 },
  BALIRAM:   { name: 'Baliram Peth',                lat: 21.0013, lng: 75.5635 },
};

const toSlug = (name) => name.toLowerCase().replace(/\s+/g, ' ').trim();

async function migrate() {
  await connectDB();

  let created = 0;
  let skipped = 0;

  for (const [key, data] of Object.entries(STOPS)) {
    const slug = toSlug(data.name);
    const [stop, wasCreated] = await Stop.findOrCreate({
      where: { nameSlug: slug },
      defaults: {
        name:          data.name,
        nameSlug:      slug,
        latitude:      data.lat,
        longitude:     data.lng,
        geocodeSource: 'manual',
        isVerified:    true,
        geofenceRadius: 150,
        notes:         `Migrated from seed constant: ${key}`,
      },
    });

    if (wasCreated) {
      console.log(`✅  Created: ${stop.name} (${stop.latitude}, ${stop.longitude})`);
      created++;
    } else {
      console.log(`⏭️   Skipped (already exists): ${stop.name}`);
      skipped++;
    }
  }

  console.log(`\nMigration complete: ${created} created, ${skipped} skipped.`);
  console.log('⚠️  IMPORTANT: Review each stop on the admin map and drag markers');
  console.log('   to exact physical locations (building gates, not road centre points).');
  await sequelize.close();
}

migrate().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
