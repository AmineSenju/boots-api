'use strict';

const assert = require('node:assert/strict');
const { createStrapi } = require('@strapi/strapi');

const baseUrl = process.env.TEST_API_URL || 'http://127.0.0.1:1337';
const marker = `routing-unavailable-${Date.now()}`;

(async () => {
  let activityType;
  const setup = await createStrapi({ appDir: '/app', distDir: '/app' }).load();

  try {
    activityType = await setup.documents('api::activity-type.activity-type').create({
      data: { name: marker, graphhopper_profile: 'foot' },
    });
  } finally {
    await setup.destroy();
  }

  try {
    const activityResponse = await fetch(`${baseUrl}/api/activity-types`);
    const activityPayload = await activityResponse.json();
    const publicActivity = activityPayload.data?.find(
      ({ documentId }) => documentId === activityType.documentId
    );
    assert.equal(activityResponse.status, 200);
    assert.ok(publicActivity);
    assert.equal(Object.hasOwn(publicActivity, 'graphhopper_profile'), false);

    const invalid = await fetch(`${baseUrl}/api/routing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        start: [181, 46.5],
        end: [6.66, 46.54],
        activity_type: activityType.documentId,
      }),
    });
    assert.equal(invalid.status, 400, await invalid.text());

    const unavailable = await fetch(`${baseUrl}/api/routing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        start: [6.632273, 46.519654],
        end: [6.66, 46.54],
        activity_type: activityType.documentId,
      }),
    });
    assert.equal(unavailable.status, 502, await unavailable.text());

    console.log('PASS: public activity fields, invalid coordinates 400 and stopped GraphHopper 502.');
  } finally {
    const cleanup = await createStrapi({ appDir: '/app', distDir: '/app' }).load();
    try {
      await cleanup.db.query('api::activity-type.activity-type').deleteMany({
        where: { name: marker },
      });
    } finally {
      await cleanup.destroy();
    }
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
