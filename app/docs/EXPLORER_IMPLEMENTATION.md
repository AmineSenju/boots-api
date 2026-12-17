# Explorer — code complet des fichiers créés ou modifiés

## C:/strapi-api/app/src/index.js

```js
'use strict';

const roleActions = {
  public: [
    // Let the controller produce the required 401 through requireUser.
    'api::itinerary.itinerary.mine',
    'api::itinerary.itinerary.find',
    'api::itinerary.itinerary.findOne',
    'api::activity-type.activity-type.find',
    'api::activity-type.activity-type.findOne',
    'api::comment.comment.find',
    'api::comment.comment.findOne',
    'api::itinerary-tag.itinerary-tag.find',
    'api::itinerary-tag.itinerary-tag.findOne',
    'api::tag.tag.find',
    'api::tag.tag.findOne',
    'api::waypoint.waypoint.find',
    'api::waypoint.waypoint.findOne',
  ],
  authenticated: [
    'api::activity-type.activity-type.find',
    'api::activity-type.activity-type.findOne',
    'api::comment.comment.create',
    'api::comment.comment.delete',
    'api::comment.comment.find',
    'api::comment.comment.findOne',
    'api::comment.comment.update',
    'api::favorite.favorite.create',
    'api::favorite.favorite.delete',
    'api::favorite.favorite.find',
    'api::favorite.favorite.findOne',
    'api::itinerary-tag.itinerary-tag.create',
    'api::itinerary-tag.itinerary-tag.delete',
    'api::itinerary-tag.itinerary-tag.find',
    'api::itinerary-tag.itinerary-tag.findOne',
    'api::itinerary.itinerary.create',
    'api::itinerary.itinerary.delete',
    'api::itinerary.itinerary.find',
    'api::itinerary.itinerary.findOne',
    'api::itinerary.itinerary.mine',
    'api::itinerary.itinerary.update',
    'api::tag.tag.find',
    'api::tag.tag.findOne',
    'api::waypoint.waypoint.create',
    'api::waypoint.waypoint.delete',
    'api::waypoint.waypoint.find',
    'api::waypoint.waypoint.findOne',
    'api::waypoint.waypoint.update',
  ],
};

const managedControllers = [
  'activity-type.activity-type',
  'comment.comment',
  'favorite.favorite',
  'itinerary-tag.itinerary-tag',
  'itinerary.itinerary',
  'tag.tag',
  'waypoint.waypoint',
];

const isManagedAction = (action) => managedControllers.some(
  (controller) => action.startsWith(`api::${controller}.`)
);

const syncRolePermissions = async (strapi, roleType, desiredActions) => {
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({
    where: { type: roleType },
    populate: ['permissions'],
  });

  if (!role) return;

  const desired = new Set(desiredActions);
  const existing = new Map(role.permissions.map((permission) => [permission.action, permission]));

  await Promise.all(
    role.permissions
      .filter(({ action }) => isManagedAction(action) && !desired.has(action))
      .map(({ id }) => strapi.db.query('plugin::users-permissions.permission').delete({ where: { id } }))
  );

  await Promise.all(
    desiredActions
      .filter((action) => !existing.has(action))
      .map((action) => strapi.db.query('plugin::users-permissions.permission').create({
        data: { action, role: role.id },
      }))
  );
};

module.exports = {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register(/*{ strapi }*/) {},

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */
  async bootstrap({ strapi }) {
    await require('./utils/seed').seed(strapi);
    await Promise.all(
      Object.entries(roleActions).map(([role, actions]) => syncRolePermissions(strapi, role, actions))
    );
    await require('./utils/demo-itineraries').seedDemoItineraries(strapi);
  },
};

```

## C:/strapi-api/app/src/utils/demo-itineraries.js

```js
'use strict';

const { randomBytes } = require('node:crypto');
const UID = 'api::itinerary.itinerary';
const DEMO_ROUTES = [
  { key: 'cristallina', title: 'Cristallina — du Naret au Lago Nero', description: 'Exemple de randonnée de montagne dans le Tessin. Analyse calculée sur les chemins OpenStreetMap ; les conditions réelles restent à vérifier.', start: [8.5756, 46.4796], end: [8.54, 46.4513] },
  { key: 'bachalp', title: 'Oberland bernois — vers le Bachalpsee', description: 'Parcours de démonstration au-dessus de Grindelwald, dans la région du lac de Bachalp.', start: [8.0533, 46.6589], end: [8.0270, 46.6700] },
  { key: 'val-roseg', title: 'Engadine — le Val Roseg', description: 'Une découverte de la vallée de Roseg au départ de la région de Pontresina.', start: [9.8835, 46.4916], end: [9.8730, 46.4440] },
  { key: 'pilatus', title: 'Suisse centrale — les chemins du Pilatus', description: 'Un exemple de parcours sur les pentes du Pilatus, avec dénivelé et analyse des passages techniques.', start: [8.2550, 46.9790], end: [8.2532, 46.9967] },
  { key: 'jorat', title: 'Vaud — traversée du Jorat', description: 'Une longue marche à travers la région du Jorat. Les cotations absentes restent indiquées comme inconnues.', start: [6.5764, 46.5937], end: [6.7193, 46.6239] },
  { key: 'zermatt', title: 'Valais — autour de Zermatt', description: 'Parcours de démonstration dans la région de Zermatt avec géométrie et altitudes calculées.', start: [7.7491, 46.0207], end: [7.7100, 45.9950] },
];

const seedDemoItineraries = async (strapi) => {
  if (process.env.BOOTS_DEMO_SEED_ENABLED === 'false') return { created: 0, skipped: 0 };
  const documents = strapi.documents(UID);
  const missing = [];
  for (const route of DEMO_ROUTES) {
    if (!await documents.findFirst({ filters: { demo_key: `boots-demo-v1-${route.key}` } })) missing.push(route);
  }
  if (!missing.length) return { created: 0, skipped: DEMO_ROUTES.length };
  const users = strapi.db.query('plugin::users-permissions.user');
  let owner = await users.findOne({ where: { email: 'boots-demo@example.invalid' } });
  if (!owner) {
    const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
    if (!role) throw new Error('Authenticated role is required for demo owner');
    owner = await strapi.plugin('users-permissions').service('user').add({
      username: 'Boots Démo', email: 'boots-demo@example.invalid', provider: 'local',
      password: randomBytes(48).toString('base64url'), confirmed: true, blocked: true, role: role.id,
    });
  }
  let created = 0;
  for (const route of missing) {
    const demoKey = `boots-demo-v1-${route.key}`;
    try {
      const analysis = await strapi.service('api::routing.routing').calculate({ start: route.start, end: route.end });
      await documents.create({ data: {
        ...analysis, title: route.title, description: route.description, is_public: true,
        user: owner.id, demo_key: demoKey,
      } });
      created++;
    } catch (error) {
      // Another bootstrap can have created the same unique seed key meanwhile.
      if (await documents.findFirst({ filters: { demo_key: demoKey } })) continue;
      strapi.log.warn(`Demo route ${route.key} was not seeded (${error.name}); retry on next bootstrap.`);
      // Do not block startup for six consecutive external-service timeouts.
      if (error.name === 'GraphHopperUpstreamError') break;
    }
  }
  strapi.log.info(`Boots demo: ${created} public itineraries created; existing documents preserved.`);
  return { created, skipped: DEMO_ROUTES.length - missing.length };
};

module.exports = { seedDemoItineraries, DEMO_ROUTES };

```

## C:/strapi-api/app/src/api/itinerary/content-types/itinerary/schema.json

```json
{
  "kind": "collectionType",
  "collectionName": "itineraries",
  "info": {
    "singularName": "itinerary",
    "pluralName": "itineraries",
    "displayName": "Itinéraire"
  },
  "options": {
    "draftAndPublish": false
  },
  "pluginOptions": {},
  "attributes": {
    "title": {
      "type": "string",
      "maxLength": 255,
      "required": true
    },
    "description": {
      "type": "text"
    },
    "activity_type": {
      "type": "relation",
      "relation": "manyToOne",
      "target": "api::activity-type.activity-type",
      "inversedBy": "itineraries"
    },
    "distance_km": {
      "type": "decimal",
      "min": 0
    },
    "elevation_gain_m": {
      "type": "integer",
      "min": 0
    },
    "elevation_loss_m": {
      "type": "integer",
      "min": 0
    },
    "estimated_duration_min": {
      "type": "integer",
      "min": 0
    },
    "route_geometry": {
      "type": "json"
    },
    "difficulty": {
      "type": "enumeration",
      "enum": [
        "facile",
        "moyen",
        "difficile"
      ]
    },
    "hiking_grade": {
      "type": "enumeration",
      "enum": [
        "T1",
        "T2",
        "T3",
        "T4",
        "T5",
        "T6"
      ]
    },
    "technical_difficulty": {
      "type": "enumeration",
      "enum": [
        "facile",
        "moyen",
        "difficile"
      ]
    },
    "physical_difficulty": {
      "type": "enumeration",
      "enum": [
        "facile",
        "moyen",
        "difficile"
      ]
    },
    "has_dangerous_sections": {
      "type": "boolean"
    },
    "warnings": {
      "type": "json"
    },
    "dangerous_sections": {
      "type": "json"
    },
    "path_segments": {
      "type": "json"
    },
    "path_summary": {
      "type": "json"
    },
    "analysis_metadata": {
      "type": "json"
    },
    "is_public": {
      "type": "boolean",
      "default": false
    },
    "user": {
      "type": "relation",
      "relation": "manyToOne",
      "target": "plugin::users-permissions.user",
      "required": true,
      "inversedBy": "itineraries"
    },
    "waypoints": {
      "type": "relation",
      "relation": "oneToMany",
      "target": "api::waypoint.waypoint",
      "mappedBy": "itinerary"
    },
    "favorites": {
      "type": "relation",
      "relation": "oneToMany",
      "target": "api::favorite.favorite",
      "mappedBy": "itinerary"
    },
    "itinerary_tags": {
      "type": "relation",
      "relation": "oneToMany",
      "target": "api::itinerary-tag.itinerary-tag",
      "mappedBy": "itinerary"
    },
    "comments": {
      "type": "relation",
      "relation": "oneToMany",
      "target": "api::comment.comment",
      "mappedBy": "itineraire"
    },
    "start_lng": {
      "type": "decimal",
      "min": -180,
      "max": 180,
      "column": {
        "type": "decimal",
        "args": [
          11,
          8
        ]
      }
    },
    "start_lat": {
      "type": "decimal",
      "min": -90,
      "max": 90,
      "column": {
        "type": "decimal",
        "args": [
          10,
          8
        ]
      }
    },
    "bbox": {
      "type": "json"
    },
    "route_preview": {
      "type": "json"
    },
    "demo_key": {
      "type": "string",
      "unique": true,
      "private": true
    }
  }
}

```

## C:/strapi-api/app/src/api/itinerary/content-types/itinerary/lifecycles.js

```js
'use strict';

const { itineraryMapFields } = require('../../../../utils/itinerary-map');
const UID = 'api::itinerary.itinerary';

const cascadeWaypoints = async where => {
  const parents = await strapi.db.query(UID).findMany({ where, select: ['documentId'] });
  const documentIds = [...new Set(parents.map(parent => parent.documentId))];
  if (documentIds.length) await strapi.db.query('api::waypoint.waypoint').deleteMany({
    where: { itinerary: { documentId: { $in: documentIds } } },
  });
};

module.exports = {
  beforeCreate(event) {
    Object.assign(event.params.data, itineraryMapFields(event.params.data.route_geometry));
  },
  async beforeUpdate(event) {
    const { data, where } = event.params;
    const geometry = Object.prototype.hasOwnProperty.call(data, 'route_geometry')
      ? data.route_geometry
      : (await strapi.db.query(UID).findOne({ where, select: ['route_geometry'] }))?.route_geometry;
    Object.assign(data, itineraryMapFields(geometry));
  },
  async beforeDelete(event) { await cascadeWaypoints(event.params.where); },
  async beforeDeleteMany(event) { await cascadeWaypoints(event.params.where); },
};

```

## C:/strapi-api/app/src/utils/itinerary-map.js

```js
'use strict';

const { errors: { ValidationError } } = require('@strapi/utils');
const DERIVED_FIELDS = ['start_lng', 'start_lat', 'bbox', 'route_preview'];

// Best-first Douglas–Peucker subdivision: preserve endpoints, stop at 60 points.
const simplifyPreview = (points, maximum = 60) => {
  if (points.length <= maximum) return points.map(point => point.slice(0, 2));
  const meanLatitude = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  const cos = Math.cos(meanLatitude * Math.PI / 180);
  const projected = points.map(point => [point[0] * 111320 * cos, point[1] * 111320]);
  const candidate = (from, to) => {
    const [ax, ay] = projected[from]; const [bx, by] = projected[to];
    const dx = bx - ax; const dy = by - ay; const norm = dx * dx + dy * dy;
    let index = -1; let distance = 0;
    for (let i = from + 1; i < to; i++) {
      const [x, y] = projected[i];
      const t = norm ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / norm)) : 0;
      const squared = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
      if (squared > distance) { distance = squared; index = i; }
    }
    return { from, to, index, distance };
  };
  const selected = new Set([0, points.length - 1]);
  const queue = [candidate(0, points.length - 1)];
  while (selected.size < maximum && queue.length) {
    queue.sort((a, b) => b.distance - a.distance);
    const best = queue.shift();
    if (best.index < 0 || best.distance <= 25) break; // 5 m tolerance.
    selected.add(best.index);
    queue.push(candidate(best.from, best.index), candidate(best.index, best.to));
  }
  return [...selected].sort((a, b) => a - b).map(index => points[index].slice(0, 2));
};

const itineraryMapFields = geometry => {
  if (geometry === null || geometry === undefined) return Object.fromEntries(DERIVED_FIELDS.map(field => [field, null]));
  if (geometry.type !== 'LineString' || !Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
    throw new ValidationError('route_geometry must be a GeoJSON LineString with at least two points');
  }
  const points = geometry.coordinates;
  let west = Infinity; let south = Infinity; let east = -Infinity; let north = -Infinity;
  for (const point of points) {
    if (!Array.isArray(point) || point.length < 2 || point.length > 3 || !point.every(Number.isFinite)
        || point[0] < -180 || point[0] > 180 || point[1] < -90 || point[1] > 90) {
      throw new ValidationError('route_geometry contains an invalid coordinate');
    }
    west = Math.min(west, point[0]); east = Math.max(east, point[0]);
    south = Math.min(south, point[1]); north = Math.max(north, point[1]);
  }
  return {
    start_lng: points[0][0], start_lat: points[0][1], bbox: [west, south, east, north],
    route_preview: { type: 'LineString', coordinates: simplifyPreview(points) },
  };
};

module.exports = { itineraryMapFields, simplifyPreview, DERIVED_FIELDS };

```

## C:/strapi-api/app/src/utils/itinerary-output.js

```js
'use strict';

// Enrich after sanitization. Batch only public author metadata, never populate private users in API output.
const withPublicAuthor = async (strapi, response) => {
  if (!response?.data) return response;
  const rows = Array.isArray(response.data) ? response.data : [response.data];
  if (!rows.length) return response;
  const ids = rows.map(row => row.documentId).filter(Boolean);
  const metadata = await strapi.db.query('api::itinerary.itinerary').findMany({
    where: { documentId: { $in: ids }, is_public: true },
    select: ['id', 'documentId'], populate: { user: { select: ['username'] } },
  });
  const authors = new Map(metadata.map(row => [row.documentId, row.user ? { username: row.user.username } : null]));
  const counts = new Map();
  if (metadata.length) {
    const join = strapi.db.metadata.get('api::favorite.favorite').attributes.itinerary.joinTable;
    const groups = await strapi.db.connection(join.name)
      .select({ itinerary_id: join.inverseJoinColumn.name })
      .whereIn(join.inverseJoinColumn.name, metadata.map(row => row.id))
      .groupBy(join.inverseJoinColumn.name)
      .count({ count: join.joinColumn.name });
    const byId = new Map(groups.map(group => [Number(group.itinerary_id), Number(group.count)]));
    for (const row of metadata) counts.set(row.documentId, byId.get(row.id) || 0);
  }
  for (const row of rows) {
    delete row.user;
    delete row.author;
    delete row.favorites_count;
    if (authors.has(row.documentId)) {
      row.author = authors.get(row.documentId);
      row.favorites_count = counts.get(row.documentId) || 0;
    }
  }
  return response;
};

module.exports = { withPublicAuthor };

```

## C:/strapi-api/app/src/api/itinerary/controllers/itinerary.js

```js
'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const access = require('../../../utils/content-access');
const { withPublicAuthor } = require('../../../utils/itinerary-output');
const { DERIVED_FIELDS } = require('../../../utils/itinerary-map');

const uid = 'api::itinerary.itinerary';

const readonlyFields = ['user', 'author', 'favorites_count', 'demo_key', ...DERIVED_FIELDS];

module.exports = createCoreController(uid, ({ strapi }) => ({
  async find(ctx) {
    return withPublicAuthor(strapi, await access.findManyWithAccess(this, ctx, uid, access.itineraryAccessFilter(ctx.state.user)));
  },

  async findOne(ctx) {
    await access.assertItineraryVisible(ctx.params.id, ctx.state.user);
    return withPublicAuthor(strapi, await access.findOneResponse(this, ctx, uid));
  },

  async mine(ctx) {
    const user = access.requireUser(ctx);
    return withPublicAuthor(strapi, await access.findManyWithAccess(this, ctx, uid, { user: { id: user.id } }));
  },

  async create(ctx) {
    const user = access.requireUser(ctx);
    const input = access.withoutFields(access.requestData(ctx), readonlyFields);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);

    return withPublicAuthor(strapi, await access.createResponse(this, ctx, uid, { ...data, user: user.id }));
  },

  async update(ctx) {
    const user = access.requireUser(ctx);
    await access.assertItineraryOwned(ctx.params.id, user);
    const input = access.withoutFields(access.requestData(ctx), readonlyFields);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);

    return withPublicAuthor(strapi, await access.updateResponse(this, ctx, uid, data));
  },

  async delete(ctx) {
    const user = access.requireUser(ctx);
    await access.assertItineraryOwned(ctx.params.id, user);
    return access.deleteResponse(ctx, uid);
  },
}));

```

## C:/strapi-api/app/src/api/routing/services/routing.js

```js
'use strict';

const { errors } = require('@strapi/utils');
const { analyzeRoute, PATH_DETAILS } = require('../../../utils/route-analysis');

const { NotFoundError, ValidationError } = errors;
const activityTypeUid = 'api::activity-type.activity-type';
const profilePattern = /^[A-Za-z0-9_-]{1,100}$/;

class GraphHopperUpstreamError extends Error {
  constructor(message = 'Routing service is unavailable', options = {}) {
    super(message, options);
    this.name = 'GraphHopperUpstreamError';
  }
}

const validateCoordinate = (value, fieldName) => {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new ValidationError(`${fieldName} must be [longitude, latitude]`);
  }

  const [longitude, latitude] = value;
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    throw new ValidationError(`${fieldName} coordinates must be finite numbers`);
  }
  if (longitude < -180 || longitude > 180) {
    throw new ValidationError(`${fieldName} longitude must be between -180 and 180`);
  }
  if (latitude < -90 || latitude > 90) {
    throw new ValidationError(`${fieldName} latitude must be between -90 and 90`);
  }

  return { lon: longitude, lat: latitude };
};

const validateRequest = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('A JSON request body is required');
  }

  const start = validateCoordinate(body.start, 'start');
  const end = validateCoordinate(body.end, 'end');
  if (body.via !== undefined && (!Array.isArray(body.via) || body.via.length > 8)) {
    throw new ValidationError('via must be an array of at most 8 [longitude, latitude] points');
  }
  const via = (body.via || []).map((point, index) => validateCoordinate(point, `via[${index}]`));
  const points = [start, ...via, end];
  if (points.every(point => point.lon === start.lon && point.lat === start.lat)) {
    throw new ValidationError('At least two distinct route points are required');
  }

  if (body.activity_type !== undefined && (typeof body.activity_type !== 'string' || !body.activity_type?.trim())) {
    throw new ValidationError('activity_type must be a valid documentId');
  }

  return { start, end, via, points, activityTypeDocumentId: body.activity_type?.trim() };
};

const isNoRouteResponse = (status, payload) => {
  if (status !== 400) return false;
  const hints = Array.isArray(payload?.hints) ? payload.hints : [];
  const message = [payload?.message, ...hints.flatMap((hint) => [hint?.message, hint?.details])]
    .filter(Boolean)
    .join(' ');

  return /ConnectionNotFoundException|PointNotFoundException|PointOutOfBoundsException|PointDistanceExceededException|connection between locations not found|cannot find point|out of bounds/i.test(message);
};

const parseJsonResponse = async (response) => {
  const text = await response.text();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new GraphHopperUpstreamError('GraphHopper returned an invalid response', { cause });
  }
};

const normalizeGeometry = (points) => {
  if (points?.type !== 'LineString' || !Array.isArray(points.coordinates)) {
    throw new GraphHopperUpstreamError('GraphHopper returned an invalid route geometry');
  }

  const coordinates = points.coordinates.map((coordinate) => {
    if (!Array.isArray(coordinate) || coordinate.length < 2) {
      throw new GraphHopperUpstreamError('GraphHopper returned an invalid route coordinate');
    }

    const longitude = Number(coordinate[0]);
    const latitude = Number(coordinate[1]);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)
      || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
      throw new GraphHopperUpstreamError('GraphHopper returned an invalid route coordinate');
    }

    if (coordinate.length !== 3 || typeof coordinate[2] !== 'number' || !Number.isFinite(coordinate[2])) {
      throw new GraphHopperUpstreamError('GraphHopper returned an invalid altitude');
    }
    return [longitude, latitude, coordinate[2]];
  });

  if (coordinates.length < 2) {
    throw new GraphHopperUpstreamError('GraphHopper returned an empty route geometry');
  }

  return { type: 'LineString', coordinates };
};

module.exports = ({ strapi }) => ({
  async calculate(body) {
    const { points, activityTypeDocumentId } = validateRequest(body);
    const activityType = activityTypeDocumentId ? await strapi.documents(activityTypeUid).findOne({
      documentId: activityTypeDocumentId,
      fields: ['name', 'routing_profile', 'graphhopper_profile'],
    }) : null;

    if (activityTypeDocumentId && !activityType) {
      throw new ValidationError('activity_type does not match an existing activity type');
    }

    const config = strapi.config.get('routing');
    // Activities remain metadata; all calculations use the same land network.
    const profile = config?.defaultProfile;
    if (typeof profile !== 'string' || !profilePattern.test(profile)) {
      throw new GraphHopperUpstreamError('Routing service has no valid routing profile');
    }

    if (!config?.graphhopperUrl) {
      throw new GraphHopperUpstreamError('Routing service is not configured');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    let response;
    let payload;

    try {
      const url = new URL(`${config.graphhopperUrl.replace(/\/$/, '')}/route`);
      if (config.apiKey) url.searchParams.set('key', config.apiKey);
      response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          points: points.map(point => [point.lon, point.lat]),
          profile,
          locale: 'fr',
          instructions: false,
          calc_points: true,
          points_encoded: false,
          elevation: true,
          details: PATH_DETAILS,
        }),
        signal: controller.signal,
        redirect: 'error',
      });
      payload = await parseJsonResponse(response);
    } catch (cause) {
      throw new GraphHopperUpstreamError('Routing service is unavailable', { cause });
    } finally {
      clearTimeout(timeout);
    }

    if (isNoRouteResponse(response.status, payload)) {
      throw new NotFoundError('No route found for the supplied locations');
    }
    if (!response.ok) {
      throw new GraphHopperUpstreamError('Routing service returned an unexpected error');
    }

    const path = payload?.paths?.[0];
    if (!path) {
      if (Array.isArray(payload?.paths)) {
        throw new NotFoundError('No route found for the supplied locations');
      }
      throw new GraphHopperUpstreamError('GraphHopper returned an incomplete route');
    }

    // Reject excessive snapping, including points in the middle of a lake.
    // GraphHopper can fall back to a ferry even with snap_preventions enabled.
    const environments = path.details?.road_environment;
    if (Array.isArray(environments) &&
        environments.some(segment => Array.isArray(segment) && segment[2] === 'ferry')) {
      throw new NotFoundError('Only terrestrial routes are supported');
    }
    const snapped = path.snapped_waypoints?.coordinates;
    const rad = n => n * Math.PI / 180;
    const distanceM = (a, b) => {
      const h = Math.sin(rad(b[1]-a.lat)/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b[1]))*Math.sin(rad(b[0]-a.lon)/2)**2;
      return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1,h)));
    };
    if (Array.isArray(snapped)) {
      if (snapped.length !== points.length || snapped.some(point => !Array.isArray(point)
          || !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) {
        throw new GraphHopperUpstreamError('GraphHopper returned invalid snapped waypoints');
      }
      if (points.some((point, i) => distanceM(point, snapped[i]) > (config.maxSnapDistanceM ?? 500))) {
        throw new NotFoundError('No routable road or path near the supplied locations');
      }
    }

    const distance = path.distance;
    const duration = path.time;
    const elevationGain = path.ascend;
    const elevationLoss = path.descend;
    if (![distance, duration, elevationGain, elevationLoss]
      .every((metric) => typeof metric === 'number' && Number.isFinite(metric) && metric >= 0)) {
      throw new GraphHopperUpstreamError('GraphHopper returned invalid route metrics');
    }

    const routeGeometry = normalizeGeometry(path.points);
    let analysis;
    try {
      analysis = analyzeRoute(path, routeGeometry);
    } catch (cause) {
      throw new GraphHopperUpstreamError('GraphHopper returned invalid route details', { cause });
    }
    return {
      route_geometry: routeGeometry,
      distance_km: distance / 1000,
      estimated_duration_min: Math.round(duration / 60000),
      elevation_gain_m: Math.round(elevationGain),
      elevation_loss_m: Math.round(elevationLoss),
      ...analysis,
    };
  },

  // Exposed for request validation tests without calling the external engine.
  validateRequest,
  normalizeGeometry,
});

```

## C:/strapi-api/app/scripts/backfill-itinerary-map.js

```js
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

```

## C:/strapi-api/app/scripts/explorer.test.js

```js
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

```

## C:/strapi-api/app/scripts/explorer-smoke-test.js

```js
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

```

## C:/strapi-api/app/.env.example

```env
HOST=0.0.0.0
PORT=1337
APP_KEYS="toBeModified1,toBeModified2"
API_TOKEN_SALT=tobemodified
ADMIN_JWT_SECRET=tobemodified
TRANSFER_TOKEN_SALT=tobemodified
JWT_SECRET=tobemodified
ENCRYPTION_KEY=tobemodified

# MySQL (cahier des charges)
DATABASE_CLIENT=mysql
DATABASE_HOST=mysql
DATABASE_PORT=3306
DATABASE_NAME=strapi
DATABASE_USERNAME=strapi
DATABASE_PASSWORD=change-me
DATABASE_SSL=false

# Routing
GRAPHHOPPER_URL=http://graphhopper:8989
GRAPHHOPPER_TIMEOUT_MS=10000
GRAPHHOPPER_API_KEY=
GRAPHHOPPER_DEFAULT_PROFILE=terrestrial
# Reject a start/end snapped more than 500 m from a road/path.
GRAPHHOPPER_MAX_SNAP_DISTANCE_M=500
# GraphHopper uses a single terrestrial profile.

# Seed de démonstration (false empêche les nouvelles créations ; ne supprime rien)
BOOTS_DEMO_SEED_ENABLED=true

```
