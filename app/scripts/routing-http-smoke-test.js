'use strict';

const assert = require('node:assert/strict');
const { createStrapi } = require('@strapi/strapi');

const baseUrl = process.env.TEST_API_URL || 'http://127.0.0.1:1337';
const marker = `routing-http-smoke-${Date.now()}`;
const graphhopperProfile = process.env.TEST_GRAPHHOPPER_PROFILE || 'foot';

const parseCoordinate = (name) => {
  const raw = process.env[name];
  if (!raw) {
    throw new Error(`${name} is required, for example ${name}=6.632273,46.519654`);
  }

  const coordinate = raw.split(',').map(Number);
  if (coordinate.length !== 2 || !coordinate.every(Number.isFinite)) {
    throw new Error(`${name} must use the format longitude,latitude`);
  }

  return coordinate;
};

(async () => {
  const start = parseCoordinate('TEST_ROUTE_START');
  const end = parseCoordinate('TEST_ROUTE_END');
  let activityType;
  const setup = await createStrapi({ appDir: '/app', distDir: '/app' }).load();

  try {
    activityType = await setup.documents('api::activity-type.activity-type').create({
      data: {
        name: marker,
        graphhopper_profile: graphhopperProfile,
      },
    });
  } finally {
    await setup.destroy();
  }

  try {
    const response = await fetch(`${baseUrl}/api/routing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        start,
        end,
        activity_type: activityType.documentId,
      }),
    });
    const payload = await response.json();

    assert.equal(response.status, 200, JSON.stringify(payload));
    assert.equal(payload.data.route_geometry?.type, 'LineString');
    assert.ok(Array.isArray(payload.data.route_geometry.coordinates));
    assert.ok(payload.data.route_geometry.coordinates.length >= 2);
    assert.ok(Number.isFinite(payload.data.distance_km));
    assert.ok(Number.isFinite(payload.data.estimated_duration_min));
    assert.ok(Number.isFinite(payload.data.elevation_gain_m));
    assert.ok(Number.isFinite(payload.data.elevation_loss_m));

    console.log('PASS: real GraphHopper returned GeoJSON and route metrics.', payload);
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
