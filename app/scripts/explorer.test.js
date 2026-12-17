'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { itineraryMapFields } = require('../src/utils/itinerary-map');
const { withPublicAuthor } = require('../src/utils/itinerary-output');
const routing = require('../src/api/routing/services/routing');

test('map fields preserve the 3D source, simplify to <=60 2D points and retain endpoints', () => {
  const coordinates = Array.from({ length: 5000 }, (_, i) => [8 + i / 100000, 46 + Math.sin(i / 15) / 1000, 2000 + i / 10]);
  const geometry = { type: 'LineString', coordinates };
  const before = JSON.stringify(geometry);
  const derived = itineraryMapFields(geometry);
  assert.equal(JSON.stringify(geometry), before);
  assert.equal(derived.start_lng, coordinates[0][0]);
  assert.equal(derived.start_lat, coordinates[0][1]);
  assert.equal(derived.bbox[0], Math.min(...coordinates.map(point => point[0])));
  assert.equal(derived.bbox[1], Math.min(...coordinates.map(point => point[1])));
  assert.equal(derived.bbox[2], Math.max(...coordinates.map(point => point[0])));
  assert.equal(derived.bbox[3], Math.max(...coordinates.map(point => point[1])));
  assert.ok(derived.route_preview.coordinates.length <= 60);
  assert.deepEqual(derived.route_preview.coordinates[0], coordinates[0].slice(0, 2));
  assert.deepEqual(derived.route_preview.coordinates.at(-1), coordinates.at(-1).slice(0, 2));
  assert.ok(derived.route_preview.coordinates.every(point => point.length === 2));
});

test('missing geometry stays unknown and malformed geometry is rejected', () => {
  assert.deepEqual(itineraryMapFields(null), { start_lng: null, start_lat: null, bbox: null, route_preview: null });
  for (const geometry of [{}, { type: 'Point', coordinates: [1, 2] }, { type: 'LineString', coordinates: [[1, 2]] },
    { type: 'LineString', coordinates: [[181, 0], [1, 2]] }, { type: 'LineString', coordinates: [[1, 91], [1, 2]] },
    { type: 'LineString', coordinates: [[1, 2, NaN], [1, 2]] }]) {
    assert.throws(() => itineraryMapFields(geometry), { name: 'ValidationError' });
  }
});

test('public author enrichment is batched, exposes only username and never enriches private rows', async () => {
  let calls = 0;
  const strapi = { db: { query: () => ({ findMany: async query => {
    calls++; assert.equal(query.where.is_public, true);
    assert.deepEqual(query.populate.user.select, ['username']);
    return [{ id: 1, documentId: 'public', user: { id: 1, username: 'Demo', email: 'private@example.invalid' } }];
  } }), metadata: { get: () => ({ attributes: { itinerary: { joinTable: { name: 'favorites_itinerary_lnk', joinColumn: { name: 'favorite_id' }, inverseJoinColumn: { name: 'itinerary_id' } } } } }) },
    connection: () => ({ select() { return this; }, whereIn() { return this; }, groupBy() { return this; }, async count() { return [{ itinerary_id: 1, count: '2' }]; } }),
  } };
  const response = { data: [{ documentId: 'public', user: { email: 'secret' } }, { documentId: 'private', author: { username: 'spoof' } }], meta: { pagination: { total: 2 } } };
  const enriched = await withPublicAuthor(strapi, response);
  assert.deepEqual(enriched.data[0].author, { username: 'Demo' });
  assert.equal(enriched.data[0].user, undefined);
  assert.equal(enriched.data[1].author, undefined);
  assert.equal(enriched.data[0].favorites_count, 2);
  assert.equal(enriched.data[1].favorites_count, undefined);
  assert.equal(calls, 1);
  assert.equal(enriched.meta.pagination.total, 2);
});

test('via validates every coordinate and permits a real loop while rejecting empty loops', () => {
  const service = routing({ strapi: {} });
  const base = { start: [8, 46], end: [9, 47] };
  assert.equal(service.validateRequest({ ...base, via: [[8.5, 46.5]] }).points.length, 3);
  assert.equal(service.validateRequest({ start: [8, 46], end: [8, 46], via: [[8.5, 46.5]] }).points.length, 3);
  for (const via of [null, {}, Array(9).fill([8.5, 46.5]), [[181, 46]], [['8', 46]], [[8]]]) {
    assert.throws(() => service.validateRequest({ ...base, via }), { name: 'ValidationError' });
  }
  assert.throws(() => service.validateRequest({ start: [8, 46], end: [8, 46], via: [] }), { name: 'ValidationError' });
});

test('all via points are sent in order in exactly one upstream call and snap distance is checked for via', async () => {
  let calls = 0;
  const original = global.fetch;
  const coordinates = [[8, 46, 100], [8.5, 46.5, 200], [9, 47, 150]];
  const config = { graphhopperUrl: 'https://example.invalid', defaultProfile: 'terrestrial', timeoutMs: 1000, maxSnapDistanceM: 500 };
  const service = routing({ strapi: { config: { get: () => config } } });
  const body = { start: [8, 46], via: [[8.5, 46.5]], end: [9, 47] };
  try {
    global.fetch = async (url, options) => {
      calls++;
      assert.deepEqual(JSON.parse(options.body).points, [[8, 46], [8.5, 46.5], [9, 47]]);
      return { ok: true, status: 200, text: async () => JSON.stringify({ paths: [{ distance: 1000, time: 100000, ascend: 100, descend: 50,
        points: { type: 'LineString', coordinates }, snapped_waypoints: { coordinates: calls === 1 ? coordinates : [[8, 46], [8.6, 46.6], [9, 47]] },
      }] }) };
    };
    await service.calculate(body);
    assert.equal(calls, 1);
    await assert.rejects(service.calculate(body), { name: 'NotFoundError' });
  } finally { global.fetch = original; }
});
