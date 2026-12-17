'use strict';

const assert = require('node:assert/strict');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:1337';
const engine = process.env.GRAPHHOPPER_URL || 'http://127.0.0.1:8989';

(async () => {
  const info = await (await fetch(`${engine}/info`)).json();
  assert.deepEqual(info.profiles.map(profile => profile.name), ['terrestrial']);
  assert.equal(info.elevation, true);
  const levels = await (await fetch(`${base}/api/routing/difficulties`)).json();
  assert.deepEqual(levels.data.map(level => level.value), ['facile', 'moyen', 'difficile']);
  for (const [name, start, end] of [
    ['Lausanne', [6.6323, 46.5197], [6.65, 46.53]],
    ['Naret → Lago Nero', [8.575628, 46.479630], [8.5400, 46.4513]],
    ['Lago Nero → Passo Cristallina', [8.5400, 46.4513], [8.526976585388184, 46.47138214111328]],
  ]) {
    const response = await fetch(`${base}/api/routing`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ start, end }), signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json();
    assert.equal(response.status, 200, JSON.stringify(payload));
    const { data } = payload;
    assert.ok(data.distance_km > 0 && data.estimated_duration_min > 0);
    assert.equal(data.route_geometry.type, 'LineString');
    assert.ok(data.route_geometry.coordinates.length > 1);
    assert.ok(data.route_geometry.coordinates.every(point => point.length === 3 && point.every(Number.isFinite)));
    assert.ok(data.difficulty === null || ['facile','moyen','difficile'].includes(data.difficulty));
    assert.ok(data.hiking_grade === null || /^T[1-6]$/.test(data.hiking_grade));
    if (name !== 'Lausanne') assert.ok(data.hiking_grade, 'Mountain path should have a recorded SAC grade');
    console.log(`${name}: ${data.distance_km} km, ${data.estimated_duration_min} min, +${data.elevation_gain_m}/-${data.elevation_loss_m} m, ${data.difficulty}/${data.hiking_grade}`);
  }
  const lake = await fetch(`${base}/api/routing`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ start: [6.6, 46.43], end: [6.65, 46.53] }), signal: AbortSignal.timeout(12000),
  });
  assert.equal(lake.status, 404, JSON.stringify(await lake.json()));
  console.log('Lake point: 404. Unified terrestrial routing checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
