'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createStrapi } = require('@strapi/strapi');
const { seedDemoItineraries } = require('../src/utils/demo-itineraries');
const { itineraryMapFields } = require('../src/utils/itinerary-map');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:1337';
const uid = 'api::itinerary.itinerary';
const fields = ['title', 'description', 'difficulty', 'technical_difficulty', 'hiking_grade', 'distance_km', 'estimated_duration_min', 'elevation_gain_m', 'has_dangerous_sections', 'start_lng', 'start_lat', 'route_preview', 'createdAt'];
const marker = `explorer-test-${randomUUID()}`;

const request = async (path, method = 'GET', data, token) => {
  const response = await fetch(`${base}${path}`, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(data ? { body: JSON.stringify(data) } : {}), signal: AbortSignal.timeout(15000),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const query = extras => {
  const params = new URLSearchParams({ 'filters[is_public][$eq]': 'true', 'sort[0]': 'createdAt:desc', 'sort[1]': 'documentId:asc', 'pagination[pageSize]': '100', ...extras });
  fields.forEach((field, index) => params.set(`fields[${index}]`, field));
  return `/api/itineraries?${params}`;
};

(async () => {
  const app = await createStrapi({ appDir: process.cwd(), distDir: process.cwd() }).load();
  let userId; let documentId; let favoriteId; let session;
  const waypointIds = [];
  try {
    const seedIds = async () => (await app.db.query(uid).findMany({ where: { demo_key: { $startsWith: 'boots-demo-v1-' } }, select: ['documentId'], orderBy: { documentId: 'asc' } })).map(row => row.documentId);
    const before = await seedIds();
    assert.equal(before.length, 6);
    await seedDemoItineraries(app);
    assert.deepEqual(await seedIds(), before);
    console.log('PASS: six real demo routes; seed preserves all documentIds.');

    const light = await request(query());
    assert.equal(light.status, 200, light.body?.error?.message);
    for (const id of before) assert.ok(light.body.data.some(row => row.documentId === id));
    for (const row of light.body.data) {
      assert.deepEqual(Object.keys(row.author), ['username']);
      assert.equal(row.user, undefined);
      assert.ok(Number.isInteger(row.favorites_count));
      assert.equal(row.route_geometry, undefined);
      assert.equal(row.path_segments, undefined);
      assert.equal(row.dangerous_sections, undefined);
      assert.equal(row.demo_key, undefined);
      assert.ok(Number.isFinite(Number(row.start_lng)) && Number.isFinite(Number(row.start_lat)));
      assert.ok(row.route_preview.coordinates.length <= 60);
      assert.ok(row.route_preview.coordinates.every(point => point.length === 2));
    }
    const ids = [];
    const firstPage = await request(query({ 'pagination[pageSize]': '2', 'pagination[page]': '1' }));
    for (let page = 1; page <= firstPage.body.meta.pagination.pageCount; page++) {
      const result = page === 1 ? firstPage : await request(query({ 'pagination[pageSize]': '2', 'pagination[page]': String(page) }));
      assert.equal(result.status, 200);
      ids.push(...result.body.data.map(row => row.documentId));
    }
    assert.equal(ids.length, firstPage.body.meta.pagination.total);
    assert.equal(new Set(ids).size, ids.length);
    const oberland = await request(query({ 'filters[start_lng][$gte]': '7.95', 'filters[start_lng][$lte]': '8.15', 'filters[start_lat][$gte]': '46.60', 'filters[start_lat][$lte]': '46.75' }));
    assert.equal(oberland.status, 200, oberland.body?.error?.message);
    assert.equal(oberland.body.data.length, 1);
    assert.match(oberland.body.data[0].title, /Bachalp/);
    console.log(`PASS: light selection (${JSON.stringify(light.body).length} bytes), pagination and Oberland bounds.`);

    const routed = await request('/api/routing', 'POST', { start: [8.5756, 46.4796], via: [[8.54, 46.4513]], end: [8.526976585388184, 46.47138214111328] });
    assert.equal(routed.status, 200, routed.body?.error?.message);
    const analysis = routed.body.data;
    assert.ok(analysis.distance_km > 8 && analysis.estimated_duration_min > 300);
    assert.equal(analysis.technical_difficulty, 'moyen');
    assert.equal(analysis.physical_difficulty, 'difficile');
    assert.equal(analysis.difficulty, 'difficile');
    assert.equal(analysis.path_segments.at(-1).to_index, analysis.route_geometry.coordinates.length - 1);
    for (const section of analysis.dangerous_sections) assert.deepEqual(section.route_geometry.coordinates, analysis.route_geometry.coordinates.slice(section.from_index, section.to_index + 1));
    assert.equal((await request('/api/routing', 'POST', { start: [8, 46], via: Array(9).fill([8.5, 46.5]), end: [9, 47] })).status, 400);
    assert.equal((await request('/api/routing', 'POST', { start: [6.6323, 46.5197], via: [[6.6, 46.43]], end: [6.65, 46.53] })).status, 404);
    console.log('PASS: one full via route, global indices, global difficulty and invalid/lake via handling.');

    const registration = await request('/api/auth/local/register', 'POST', { username: marker, email: `${marker}@example.invalid`, password: `${randomUUID()}Aa9!` });
    session = registration.body; userId = session.user?.id;
    assert.equal(registration.status, 200, session.error?.message);
    const saved = await request('/api/itineraries', 'POST', { data: {
      ...analysis, title: marker, is_public: false, author: { username: 'Spoof' },
      start_lng: 0, start_lat: 0, bbox: [0, 0, 0, 0], route_preview: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
      demo_key: 'boots-demo-v1-cristallina', favorites_count: 999,
    } }, session.jwt);
    documentId = saved.body.data?.documentId;
    assert.equal(saved.status, 201, saved.body?.error?.message);
    assert.equal(saved.body.data.author, undefined);
    assert.equal(saved.body.data.favorites_count, undefined);
    const expected = itineraryMapFields(analysis.route_geometry);
    assert.equal(Number(saved.body.data.start_lng), expected.start_lng);
    assert.equal(Number(saved.body.data.start_lat), expected.start_lat);
    assert.deepEqual(saved.body.data.bbox, expected.bbox);
    assert.deepEqual(saved.body.data.route_preview, expected.route_preview);
    const detail = await request(`/api/itineraries/${documentId}?populate=*`, 'GET', undefined, session.jwt);
    assert.equal(detail.status, 200);
    for (const key of ['route_geometry', 'warnings', 'dangerous_sections', 'path_segments', 'path_summary', 'analysis_metadata']) assert.deepEqual(detail.body.data[key], analysis[key]);
    assert.ok(detail.body.data.route_geometry.coordinates.every(point => point.length === 3));
    const updated = await request(`/api/itineraries/${documentId}`, 'PUT', { data: { title: `${marker}-updated`, start_lng: 0, bbox: [0, 0, 0, 0] } }, session.jwt);
    assert.equal(updated.status, 200, updated.body?.error?.message);
    assert.deepEqual(updated.body.data.bbox, expected.bbox);
    assert.equal(Number(updated.body.data.start_lng), expected.start_lng);
    assert.equal((await request(`/api/itineraries/${documentId}`)).status, 404);

    const published = await request(`/api/itineraries/${documentId}`, 'PUT', { data: { is_public: true, author: { username: 'Spoof' } } }, session.jwt);
    assert.equal(published.status, 200);
    assert.deepEqual(published.body.data.author, { username: marker });
    const favorite = await request('/api/favorites', 'POST', { data: { itinerary: documentId } }, session.jwt);
    favoriteId = favorite.body.data?.documentId;
    assert.equal(favorite.status, 201, favorite.body?.error?.message);
    const popular = await request(`/api/itineraries/${documentId}?fields[0]=title`);
    assert.equal(popular.status, 200);
    assert.equal(popular.body.data.favorites_count, 1);
    assert.deepEqual(popular.body.data.author, { username: marker });
    assert.equal((await request(`/api/favorites/${favoriteId}`, 'DELETE', undefined, session.jwt)).status, 204);
    favoriteId = null;
    assert.equal((await request(`/api/itineraries/${documentId}?fields[0]=title`)).body.data.favorites_count, 0);
    console.log('PASS: 3D analysis round trip, read-only map fields, private/public author and favorites count.');

    for (const [index, type] of ['start', 'end'].entries()) {
      const point = index === 0 ? analysis.route_geometry.coordinates[0] : analysis.route_geometry.coordinates.at(-1);
      const waypoint = await request('/api/waypoints', 'POST', { data: { itinerary: documentId, sequence_number: index, type, latitude: point[1], longitude: point[0] } }, session.jwt);
      if (waypoint.body.data?.documentId) waypointIds.push(waypoint.body.data.documentId);
      assert.equal(waypoint.status, 201, waypoint.body?.error?.message);
    }
    assert.equal((await request(`/api/itineraries/${documentId}`, 'DELETE', undefined, session.jwt)).status, 204);
    documentId = null;
    for (const waypointId of waypointIds) assert.equal((await request(`/api/waypoints/${waypointId}`, 'GET', undefined, session.jwt)).status, 404);
    assert.equal(await app.db.query('api::waypoint.waypoint').count({ where: { documentId: { $in: waypointIds } } }), 0);
    console.log('PASS: deleting itinerary deletes waypoint entities, not just their relation.');
    await request('/api/auth/logout', 'POST', { refreshToken: session.refreshToken }, session.jwt);
  } finally {
    try {
      if (favoriteId) await app.documents('api::favorite.favorite').delete({ documentId: favoriteId });
      if (documentId) await app.documents(uid).delete({ documentId });
      const user = userId ? { id: userId } : await app.db.query('plugin::users-permissions.user').findOne({ where: { username: marker } });
      if (user) await app.plugin('users-permissions').service('user').remove({ id: user.id });
      console.log('Temporary explorer account, itinerary, favorites and waypoints cleaned.');
    } finally { await app.destroy(); }
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
