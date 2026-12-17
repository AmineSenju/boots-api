'use strict';

const { createStrapi } = require('@strapi/strapi');
const { itineraryMapFields } = require('../src/utils/itinerary-map');

(async () => {
  const app = await createStrapi({ appDir: process.cwd(), distDir: process.cwd() }).load();
  let updated = 0; let invalid = 0;
  try {
    let offset = 0;
    while (true) {
      const entries = await app.db.query('api::itinerary.itinerary').findMany({
        select: ['id', 'documentId', 'route_geometry'], orderBy: { id: 'asc' }, offset, limit: 50,
      });
      if (!entries.length) break;
      for (const entry of entries) {
        try {
          const fields = itineraryMapFields(entry.route_geometry);
          await app.db.query('api::itinerary.itinerary').update({ where: { id: entry.id }, data: fields });
          updated++;
        } catch (error) {
          if (error.name !== 'ValidationError') throw error;
          invalid++;
          console.warn(`Skipped invalid geometry: ${entry.documentId}`);
        }
      }
      offset += entries.length;
    }
    console.log(`Map backfill: ${updated} updated, ${invalid} invalid; original route geometry untouched.`);
    if (invalid) process.exitCode = 1;
  } finally { await app.destroy(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
