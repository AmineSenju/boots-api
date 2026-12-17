'use strict';

const assert = require('node:assert/strict');
const { createStrapi } = require('@strapi/strapi');

const baseUrl = process.env.TEST_API_URL || 'http://127.0.0.1:1337';
const marker = `auth-smoke-${Date.now()}`;

const request = async (path, { token, method = 'GET', body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  return { response, payload };
};

const expectStatus = async (promise, statuses) => {
  const result = await promise;
  assert.ok(statuses.includes(result.response.status), JSON.stringify(result.payload));
  return result.payload;
};

const cleanup = async () => {
  const app = await createStrapi({ appDir: '/app', distDir: '/app' }).load();
  try {
    await app.db.query('api::favorite.favorite').deleteMany({ where: { itinerary: { title: { $startsWith: marker } } } });
    await app.db.query('api::comment.comment').deleteMany({ where: { content: { $startsWith: marker } } });
    await app.db.query('api::waypoint.waypoint').deleteMany({ where: { name: { $startsWith: marker } } });
    await app.db.query('api::itinerary-tag.itinerary-tag').deleteMany({ where: { itinerary: { title: { $startsWith: marker } } } });
    await app.db.query('api::itinerary.itinerary').deleteMany({ where: { title: { $startsWith: marker } } });
    await app.db.query('api::activity-type.activity-type').deleteMany({ where: { name: marker } });
    await app.db.query('plugin::users-permissions.user').deleteMany({ where: { username: { $startsWith: marker } } });
  } finally {
    await app.destroy();
  }
};

(async () => {
  let activityType;
  const setup = await createStrapi({ appDir: '/app', distDir: '/app' }).load();
  try {
    activityType = await setup.documents('api::activity-type.activity-type').create({ data: { name: marker } });
  } finally {
    await setup.destroy();
  }

  try {
    await expectStatus(request('/api/itineraries'), [401, 403]);
    await expectStatus(request('/api/itineraries', { method: 'POST', body: { data: {} } }), [401, 403]);

    const register = async (suffix) => expectStatus(request('/api/auth/local/register', {
      method: 'POST',
      body: {
        username: `${marker}-${suffix}`,
        email: `${marker}-${suffix}@example.com`,
        password: 'Test-password-123!',
      },
    }), [200]);

    const alice = await register('alice');
    const bob = await register('bob');
    assert.ok(alice.jwt && alice.refreshToken && alice.user);
    assert.ok(bob.jwt && bob.refreshToken && bob.user);

    const savedRoute = {
      distance_km: 12.5,
      estimated_duration_min: 180,
      elevation_gain_m: 650,
      elevation_loss_m: 620,
      route_geometry: {
        type: 'LineString',
        coordinates: [[6.632273, 46.519654], [6.66, 46.54]],
      },
    };

    const createItinerary = async (title, isPublic, extra = {}) => {
      const payload = await expectStatus(request('/api/itineraries', {
        method: 'POST',
        token: alice.jwt,
        body: { data: { title, is_public: isPublic, activity_type: activityType.documentId, ...extra } },
      }), [201]);
      return payload.data;
    };

    const publicItinerary = await createItinerary(`${marker}-public`, true, savedRoute);
    const privateItinerary = await createItinerary(`${marker}-private`, false);
    const deletableItinerary = await createItinerary(`${marker}-delete`, false);

    await expectStatus(request(`/api/itineraries?filters[title][$startsWith]=${marker}`), [401, 403]);
    await expectStatus(request(`/api/itineraries/${publicItinerary.documentId}`), [401, 403]);
    await expectStatus(request(`/api/itineraries/${privateItinerary.documentId}`), [401, 403]);

    const aliceList = await expectStatus(request(`/api/itineraries?filters[title][$startsWith]=${marker}`, { token: alice.jwt }), [200]);
    assert.equal(aliceList.data.length, 3);
    const mine = await expectStatus(request(`/api/itineraries/mine?filters[title][$startsWith]=${marker}`, { token: alice.jwt }), [200]);
    assert.equal(mine.data.length, 3);
    const reloaded = await expectStatus(request(`/api/itineraries/${publicItinerary.documentId}`, { token: alice.jwt }), [200]);
    assert.deepEqual(reloaded.data.route_geometry, savedRoute.route_geometry);
    assert.equal(Number(reloaded.data.distance_km), savedRoute.distance_km);
    assert.equal(reloaded.data.estimated_duration_min, savedRoute.estimated_duration_min);
    assert.equal(reloaded.data.elevation_gain_m, savedRoute.elevation_gain_m);
    assert.equal(reloaded.data.elevation_loss_m, savedRoute.elevation_loss_m);
    await expectStatus(request('/api/itineraries/mine'), [401, 403]);
    const bobList = await expectStatus(request(`/api/itineraries?filters[title][$startsWith]=${marker}`, { token: bob.jwt }), [200]);
    assert.equal(bobList.data.length, 0);
    await expectStatus(request(`/api/itineraries/${publicItinerary.documentId}`, { token: bob.jwt }), [404]);

    await expectStatus(request(`/api/itineraries/${privateItinerary.documentId}`, {
      method: 'PUT',
      token: bob.jwt,
      body: { data: { title: `${marker}-stolen` } },
    }), [404]);
    await expectStatus(request(`/api/itineraries/${privateItinerary.documentId}`, {
      method: 'DELETE',
      token: bob.jwt,
    }), [404]);

    const renamed = await expectStatus(request(`/api/itineraries/${privateItinerary.documentId}`, {
      method: 'PUT',
      token: alice.jwt,
      body: { data: { title: `${marker}-renamed` } },
    }), [200]);
    assert.equal(renamed.data.title, `${marker}-renamed`);

    await expectStatus(request('/api/waypoints', {
      method: 'POST',
      token: bob.jwt,
      body: { data: { itinerary: publicItinerary.documentId, sequence_number: 0, name: marker, latitude: 46.5, longitude: 6.6, type: 'start' } },
    }), [404]);
    await expectStatus(request('/api/waypoints', {
      method: 'POST',
      token: alice.jwt,
      body: { data: { itinerary: publicItinerary.documentId, sequence_number: 0, name: marker, latitude: 46.5, longitude: 6.6, type: 'start' } },
    }), [201]);
    await expectStatus(request('/api/waypoints', {
      method: 'POST',
      token: alice.jwt,
      body: { data: { itinerary: publicItinerary.documentId, sequence_number: 1, name: `${marker}-invalid`, latitude: 46.5, longitude: 6.6, type: 'stop' } },
    }), [400]);

    const publicComment = await expectStatus(request('/api/comments', {
      method: 'POST',
      token: bob.jwt,
      body: { data: { content: `${marker}-public-comment`, itineraire: publicItinerary.documentId } },
    }), [201]);
    await expectStatus(request('/api/comments', {
      method: 'POST',
      token: alice.jwt,
      body: { data: { content: `${marker}-private-comment`, itineraire: privateItinerary.documentId } },
    }), [201]);
    const publicComments = await expectStatus(request(`/api/comments?filters[content][$startsWith]=${marker}`), [200]);
    assert.equal(publicComments.data.length, 1);
    await expectStatus(request(`/api/comments/${publicComment.data.documentId}`, {
      method: 'PUT',
      token: alice.jwt,
      body: { data: { content: `${marker}-hijacked-comment` } },
    }), [403]);

    await expectStatus(request('/api/favorites', {
      method: 'POST',
      token: bob.jwt,
      body: { data: { itinerary: publicItinerary.documentId } },
    }), [201]);
    const bobFavorites = await expectStatus(request('/api/favorites', { token: bob.jwt }), [200]);
    assert.equal(bobFavorites.data.length, 1);
    const aliceFavorites = await expectStatus(request('/api/favorites', { token: alice.jwt }), [200]);
    assert.equal(aliceFavorites.data.length, 0);

    const refreshed = await expectStatus(request('/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: alice.refreshToken },
    }), [200]);
    assert.ok(refreshed.jwt && refreshed.refreshToken);
    assert.notEqual(refreshed.refreshToken, alice.refreshToken);
    await expectStatus(request('/api/users/me', { token: refreshed.jwt }), [200]);

    await expectStatus(request(`/api/itineraries/${deletableItinerary.documentId}`, {
      method: 'DELETE',
      token: refreshed.jwt,
    }), [204]);
    await expectStatus(request(`/api/itineraries/${deletableItinerary.documentId}`, { token: refreshed.jwt }), [404]);

    console.log('PASS: registration, JWT, owner-only CRUD, identical route reload, rename, delete, refresh, comments, waypoint enum and favorites.');
  } finally {
    await cleanup();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
