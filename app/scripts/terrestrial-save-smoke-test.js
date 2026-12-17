'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createStrapi } = require('@strapi/strapi');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:1337';
const marker = `terrestrial-test-${randomUUID()}`;

// Creates a temporary account and private itinerary, then removes both.
(async () => {
  const app = await createStrapi({ appDir: process.cwd(), distDir: process.cwd() }).load();
  let userId;
  let documentId;
  let session;
  const request = async (path, method = 'GET', body, token) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
    return { status: response.status, payload: await response.json() };
  };
  try {
    const registration = await request('/api/auth/local/register', 'POST', {
      username: marker, email: `${marker}@example.invalid`, password: `${randomUUID()}Aa9!`,
    });
    session = registration.payload;
    userId = session.user?.id;
    assert.equal(registration.status, 200, session.error?.message);
    assert.ok(session.jwt);
    const route = await request('/api/routing', 'POST', {
      start: [8.575628, 46.479630], end: [8.54, 46.4513],
    });
    assert.equal(route.status, 200, route.payload.error?.message);
    const saved = await request('/api/itineraries', 'POST', {
      data: { ...route.payload.data, title: marker, is_public: false },
    }, session.jwt);
    documentId = saved.payload.data?.documentId;
    assert.equal(saved.status, 201, saved.payload.error?.message);
    assert.equal(saved.payload.data.difficulty, 'moyen');
    assert.equal(saved.payload.data.hiking_grade, 'T3');
    assert.equal(saved.payload.data.has_dangerous_sections, true);
    assert.ok(saved.payload.data.dangerous_sections.length > 0);
    assert.deepEqual(saved.payload.data.dangerous_sections, route.payload.data.dangerous_sections);
    assert.deepEqual(saved.payload.data.path_summary, route.payload.data.path_summary);
    const mine = await request(`/api/itineraries/mine?${new URLSearchParams({ 'filters[documentId][$eq]': documentId, populate: '*' })}`, 'GET', undefined, session.jwt);
    assert.equal(mine.status, 200);
    assert.equal(mine.payload.data.length, 1);
    assert.equal(mine.payload.data[0].documentId, documentId);
    assert.equal(mine.payload.data[0].activity_type, null);
    const hidden = await request(`/api/itineraries/${documentId}`);
    assert.equal(hidden.status, 404);
    const logout = await request('/api/auth/logout', 'POST', { refreshToken: session.refreshToken }, session.jwt);
    assert.equal(logout.status, 200);
    assert.equal(logout.payload.ok, true);
    console.log('PASS: JWT save without activity, persisted T3/moyen, /mine, private 404 and logout.');
  } finally {
    try {
      if (documentId) await app.documents('api::itinerary.itinerary').delete({ documentId });
      const user = userId ? { id: userId } : await app.db.query('plugin::users-permissions.user').findOne({ where: { username: marker } });
      if (user) await app.plugin('users-permissions').service('user').remove({ id: user.id });
      console.log('Temporary test data removed.');
    } finally {
      await app.destroy();
    }
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
