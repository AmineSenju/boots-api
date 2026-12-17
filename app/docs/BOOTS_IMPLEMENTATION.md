# Code complet — routage terrestre et analyse des chemins

## app/src/api/routing/routes/routing.js

```js
'use strict';

module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/routing/difficulties',
      handler: 'api::routing.routing.difficulties',
      config: { auth: false },
    },
    {
      method: 'POST',
      path: '/routing',
      handler: 'api::routing.routing.calculate',
      config: {
        // Route calculation is available to guests. Saving the result still
        // requires POST /api/itineraries with an authenticated user.
        auth: false,
      },
    },
  ],
};

```

## app/src/api/routing/controllers/routing.js

```js
'use strict';
const { difficultyLevels } = require('../../../utils/route-difficulty');

module.exports = ({ strapi }) => ({
  async difficulties(ctx) {
    ctx.body = {
      data: difficultyLevels,
      meta: {
        hiking_grades_describe: 'technical_difficulty',
        difficulty_describes: 'overall_technical_and_physical_difficulty',
        physical_thresholds: { easy_max_duration_min: 120, easy_max_elevation_gain_m: 300, medium_max_duration_min: 300, medium_max_elevation_gain_m: 1000 },
        warning_grades: ['T3', 'T4'], critical_grades: ['T5', 'T6'],
      },
    };
  },
  async calculate(ctx) {
    try {
      ctx.body = { data: await strapi.service('api::routing.routing').calculate(ctx.request.body) };
    } catch (error) {
      if (error.name === 'GraphHopperUpstreamError') {
        strapi.log.error('GraphHopper routing failed');
        ctx.status = 502;
        ctx.body = {
          data: null,
          error: {
            status: 502,
            name: 'BadGatewayError',
            message: error.message,
            details: {},
          },
        };
        return;
      }

      throw error;
    }
  },
});

```

## app/src/api/routing/services/routing.js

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
  if (start.lon === end.lon && start.lat === end.lat) {
    throw new ValidationError('start and end must be different');
  }

  if (body.activity_type !== undefined && (typeof body.activity_type !== 'string' || !body.activity_type?.trim())) {
    throw new ValidationError('activity_type must be a valid documentId');
  }

  return { start, end, activityTypeDocumentId: body.activity_type?.trim() };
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
    const { start, end, activityTypeDocumentId } = validateRequest(body);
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
          points: [
            [start.lon, start.lat],
            [end.lon, end.lat],
          ],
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
    if (Array.isArray(snapped) && snapped.length === 2 &&
        [start, end].some((point, i) => distanceM(point, snapped[i]) > (config.maxSnapDistanceM ?? 500))) {
      throw new NotFoundError('No routable road or path near the supplied locations');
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

## app/src/utils/route-difficulty.js

```js
'use strict';

// The route's grade is the highest SAC grade actually supplied by OSM.
// Missing/zero ratings mean "not recorded", not an easy trail.
const routeDifficulty = (details) => {
  const ratings = (Array.isArray(details?.hike_rating) ? details.hike_rating : [])
    .filter(segment => Array.isArray(segment) && segment[1] > segment[0])
    .map(segment => segment[2])
    .filter(rating => Number.isInteger(rating) && rating >= 1 && rating <= 6);
  if (!ratings.length) return { difficulty: null, hiking_grade: null };
  const grade = ratings.reduce((maximum, rating) => Math.max(maximum, rating), 0);
  return {
    difficulty: grade === 1 ? 'facile' : grade <= 3 ? 'moyen' : 'difficile',
    hiking_grade: `T${grade}`,
  };
};

const difficultyLevels = [
  { value: 'facile', label: 'Facile', hiking_grades: ['T1'] },
  { value: 'moyen', label: 'Moyen', hiking_grades: ['T2', 'T3'] },
  { value: 'difficile', label: 'Difficile', hiking_grades: ['T4', 'T5', 'T6'] },
];

module.exports = { routeDifficulty, difficultyLevels };

```

## app/src/utils/route-analysis.js

```js
'use strict';

const { routeDifficulty } = require('./route-difficulty');

const PATH_DETAILS = ['road_environment', 'hike_rating', 'surface', 'road_class', 'smoothness', 'track_type', 'distance', 'time'];
const round = (value, digits = 2) => Number(value.toFixed(digits));
const labels = {
  surface: {
    asphalt: 'Asphalte', paved: 'Revêtement dur', concrete: 'Béton', paving_stones: 'Pavés',
    gravel: 'Gravier', fine_gravel: 'Gravier fin', compacted: 'Sol compacté', dirt: 'Terre',
    ground: 'Sol naturel', grass: 'Herbe', sand: 'Sable', rock: 'Roche', stone: 'Pierre',
    unpaved: 'Non revêtu', cobblestone: 'Pavés irréguliers', mud: 'Boue', wood: 'Bois', other: 'Autre',
  },
  road_class: {
    path: 'Sentier', footway: 'Chemin piéton', track: 'Piste', steps: 'Escaliers',
    pedestrian: 'Voie piétonne', cycleway: 'Piste cyclable', service: 'Voie de desserte',
    residential: 'Rue résidentielle', living_street: 'Zone de rencontre', unclassified: 'Route locale',
    primary: 'Route principale', secondary: 'Route secondaire', tertiary: 'Route locale',
    trunk: 'Route principale', motorway: 'Autoroute', bridleway: 'Chemin équestre', other: 'Autre voie',
  },
  terrain: { hiking: 'Randonnée', mountain: 'Montagne', alpine: 'Alpin' },
  road_environment: { road: 'Voie terrestre', bridge: 'Pont', tunnel: 'Tunnel', ford: 'Gué', ferry: 'Ferry', other: 'Autre' },
  smoothness: { excellent: 'Excellent', good: 'Bon', intermediate: 'Moyen', bad: 'Mauvais', very_bad: 'Très mauvais', horrible: 'Très dégradé', very_horrible: 'Extrêmement dégradé', impassable: 'Impraticable' },
  track_type: { grade1: 'Piste à sol ferme', grade2: 'Piste principalement ferme', grade3: 'Piste mixte', grade4: 'Piste principalement meuble', grade5: 'Piste à sol meuble' },
};
const known = value => value !== null && value !== undefined && value !== 'missing';
const label = (field, value) => known(value) ? labels[field]?.[value] || String(value) : 'Non renseigné';
const terrain = grade => !grade ? null : grade === 1 ? 'hiking' : grade <= 3 ? 'mountain' : 'alpine';
const severity = grade => grade >= 5 ? 'critical' : grade >= 3 ? 'warning' : null;
const technical = grade => !grade ? null : grade === 1 ? 'facile' : grade <= 3 ? 'moyen' : 'difficile';

const physicalDifficulty = (minutes, ascend) => minutes > 300 || ascend > 1000
  ? 'difficile' : minutes <= 120 && ascend <= 300 ? 'facile' : 'moyen';

const haversine = (a, b) => {
  const rad = number => number * Math.PI / 180;
  const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2
    + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)));
};
const prefix = values => {
  const result = [0];
  for (const value of values) result.push(result.at(-1) + value);
  return result;
};

// Path detail [from,to,value] describes edges [from,to), i.e. coordinates from..to inclusive.
const intervals = (details, name, count) => {
  if (details?.[name] === undefined) return [];
  if (!Array.isArray(details[name])) throw new Error(`Invalid ${name} details`);
  let previous = 0;
  return details[name].map(entry => {
    if (!Array.isArray(entry) || entry.length !== 3) throw new Error(`Invalid ${name} interval`);
    const [from, to, value] = entry;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < previous || to < from || to > count) {
      throw new Error(`Invalid ${name} indices`);
    }
    if (name === 'hike_rating' && value !== null && (!Number.isInteger(value) || value < 0 || value > 6)) {
      throw new Error('Invalid SAC grade');
    }
    if (['distance', 'time'].includes(name) && value !== null && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`Invalid ${name} value`);
    }
    if (!['distance', 'time', 'hike_rating'].includes(name) && value !== null && typeof value !== 'string') {
      throw new Error(`Invalid ${name} value`);
    }
    previous = to;
    return [from, to, value];
  });
};

const analyzeRoute = (path, geometry) => {
  const coordinates = geometry.coordinates;
  const count = coordinates.length - 1;
  const geometric = coordinates.slice(1).map((point, index) => haversine(coordinates[index], point));
  const geometricPrefix = prefix(geometric);
  const parsed = Object.fromEntries(PATH_DETAILS.map(name => [name, intervals(path.details, name, count)]));
  const fields = {};
  for (const name of PATH_DETAILS.filter(name => !['distance', 'time'].includes(name))) {
    fields[name] = Array(count).fill(null);
    for (const [from, to, value] of parsed[name]) fields[name].fill(known(value) ? value : null, from, to);
  }
  // Metrics come from GH edge details; split across intermediate geometry vertices by length.
  const allocate = (name, total) => {
    const values = Array(count).fill(null);
    for (const [from, to, value] of parsed[name]) {
      if (value === null || to === from) continue;
      const length = geometricPrefix[to] - geometricPrefix[from];
      for (let i = from; i < to; i++) values[i] = value * (length > 0 ? geometric[i] / length : 1 / (to - from));
    }
    const complete = values.every(value => value !== null);
    const missingLength = geometric.reduce((sum, length, index) => sum + (values[index] === null ? length : 0), 0);
    const missingCount = values.filter(value => value === null).length;
    const remainder = Math.max(0, total - values.reduce((sum, value) => sum + (value || 0), 0));
    for (let i = 0; i < count; i++) {
      if (values[i] === null) values[i] = remainder * (missingLength > 0 ? geometric[i] / missingLength : 1 / missingCount);
    }
    return { values, complete };
  };
  const distances = allocate('distance', path.distance);
  const times = allocate('time', path.time);
  const distancePrefix = prefix(distances.values);
  const timePrefix = prefix(times.values);
  const gains = prefix(coordinates.slice(1).map((point, index) => Math.max(0, point[2] - coordinates[index][2])));
  const losses = prefix(coordinates.slice(1).map((point, index) => Math.max(0, coordinates[index][2] - point[2])));
  const statistics = (from, to) => {
    let low = Infinity; let high = -Infinity;
    for (let i = from; i <= to; i++) { low = Math.min(low, coordinates[i][2]); high = Math.max(high, coordinates[i][2]); }
    return {
      distance_km: round((distancePrefix[to] - distancePrefix[from]) / 1000, 6),
      estimated_duration_min: round((timePrefix[to] - timePrefix[from]) / 60000),
      elevation_gain_m: round(gains[to] - gains[from], 1),
      elevation_loss_m: round(losses[to] - losses[from], 1),
      min_elevation_m: round(low, 1), max_elevation_m: round(high, 1),
    };
  };
  const breakdown = (name, from = 0, to = count) => {
    const totals = new Map();
    for (let i = from; i < to; i++) {
      const value = name === 'terrain' ? terrain(fields.hike_rating[i]) : fields[name][i];
      totals.set(value, (totals.get(value) || 0) + distances.values[i]);
    }
    const total = distancePrefix[to] - distancePrefix[from];
    return [...totals].map(([value, distance]) => ({
      value, label: label(name, value), distance_km: round(distance / 1000, 6),
      percent: total ? round(distance / total * 100) : 0,
    })).sort((a, b) => b.distance_km - a.distance_km);
  };
  const range = (from, to) => ({
    from_index: from, to_index: to,
    start_distance_km: round(distancePrefix[from] / 1000, 6),
    end_distance_km: round(distancePrefix[to] / 1000, 6),
    statistics: statistics(from, to),
  });

  const pathSegments = [];
  const key = i => JSON.stringify([fields.hike_rating[i] || null, fields.surface[i], fields.road_class[i], fields.smoothness[i], fields.track_type[i], fields.road_environment[i]]);
  for (let from = 0; from < count;) {
    let to = from + 1;
    while (to < count && key(to) === key(from)) to++;
    const grade = fields.hike_rating[from];
    pathSegments.push({
      id: `segment-${pathSegments.length + 1}`, ...range(from, to),
      hiking_grade: grade ? `T${grade}` : null, technical_difficulty: technical(grade),
      severity: severity(grade), terrain: terrain(grade), terrain_label: label('terrain', terrain(grade)),
      ...Object.fromEntries(['surface', 'road_class', 'smoothness', 'track_type', 'road_environment']
        .flatMap(name => [[name, fields[name][from]], [`${name}_label`, label(name, fields[name][from])]])),
    });
    from = to;
  }

  const dangerous = [];
  let dangerousDistance = 0; let dangerousTime = 0; let dangerousGain = 0; let dangerousLoss = 0;
  for (let from = 0; from < count;) {
    const level = severity(fields.hike_rating[from]);
    if (!level) { from++; continue; }
    let to = from + 1; let maximum = fields.hike_rating[from];
    while (to < count && severity(fields.hike_rating[to]) === level) { maximum = Math.max(maximum, fields.hike_rating[to]); to++; }
    const distance = distancePrefix[to] - distancePrefix[from];
    if (distance > 0) {
      dangerousDistance += distance;
      dangerousTime += timePrefix[to] - timePrefix[from];
      dangerousGain += gains[to] - gains[from];
      dangerousLoss += losses[to] - losses[from];
      dangerous.push({
        id: `danger-${dangerous.length + 1}`, ...range(from, to), severity: level,
        reason: level === 'critical' ? 'sac_scale_t5_t6' : 'sac_scale_t3_t4',
        hiking_grade: `T${maximum}`, source: 'osm_sac_scale',
        message: level === 'critical' ? 'Passage très dangereux : expérience et équipement alpins nécessaires.' : 'Passage potentiellement dangereux : terrain exigeant, pied sûr nécessaire.',
        route_geometry: { type: 'LineString', coordinates: coordinates.slice(from, to + 1) },
        surfaces: breakdown('surface', from, to), way_types: breakdown('road_class', from, to),
      });
    }
    from = to;
  }
  const warnings = ['warning', 'critical'].flatMap(level => {
    const sections = dangerous.filter(section => section.severity === level);
    return sections.length ? [{
      code: level === 'critical' ? 'highly_dangerous_terrain' : 'potentially_dangerous_terrain',
      severity: level, section_ids: sections.map(section => section.id),
      message: level === 'critical' ? 'Cet itinéraire traverse des passages très dangereux (T5–T6).' : 'Cet itinéraire traverse des passages potentiellement dangereux (T3–T4).',
    }] : [];
  });
  const ratedDistance = fields.hike_rating.reduce((sum, grade, index) => sum + (grade > 0 ? distances.values[index] : 0), 0);
  if (ratedDistance < distancePrefix[count] - 0.01) warnings.push({
    code: 'incomplete_hiking_data', severity: 'info', section_ids: [],
    message: 'La cotation de certains passages est inconnue ; des difficultés peuvent ne pas être signalées.',
  });
  const { difficulty: technicalDifficulty, hiking_grade: hikingGrade } = routeDifficulty(path.details);
  const physical = physicalDifficulty(path.time / 60000, path.ascend);
  const ranks = ['facile', 'moyen', 'difficile'];
  const overall = technicalDifficulty ? ranks[Math.max(ranks.indexOf(technicalDifficulty), ranks.indexOf(physical))]
    : physical === 'difficile' ? 'difficile' : null;
  return {
    difficulty: overall, hiking_grade: hikingGrade,
    technical_difficulty: technicalDifficulty, physical_difficulty: physical,
    has_dangerous_sections: dangerous.length > 0, warnings,
    dangerous_sections: dangerous, path_segments: pathSegments,
    path_summary: {
      surfaces: breakdown('surface'), way_types: breakdown('road_class'), terrains: breakdown('terrain'),
      dangerous_section_count: dangerous.length,
      dangerous_distance_km: round(dangerousDistance / 1000, 6),
      dangerous_duration_min: round(dangerousTime / 60000),
      dangerous_elevation_gain_m: round(dangerousGain, 1),
      dangerous_elevation_loss_m: round(dangerousLoss, 1),
      dangerous_percent: path.distance ? round(dangerousDistance / path.distance * 100) : 0,
      hiking_grade_coverage_percent: path.distance ? round(ratedDistance / path.distance * 100) : 0,
    },
    analysis_metadata: {
      version: 'boots_hiking_v2', source: 'OpenStreetMap / GraphHopper',
      distance_method: distances.complete ? 'graphhopper_path_details' : 'estimated_from_geometry',
      duration_method: times.complete ? 'graphhopper_path_details' : 'estimated_from_geometry',
      section_elevation_method: 'geometry_altitude_differences',
      safety_scope: 'known_sac_tags_only',
    },
  };
};

module.exports = { analyzeRoute, physicalDifficulty, PATH_DETAILS };

```

## app/config/routing.js

```js
'use strict';

module.exports = ({ env }) => ({
  graphhopperUrl: env('GRAPHHOPPER_URL'),
  apiKey: env('GRAPHHOPPER_API_KEY'),
  defaultProfile: env('GRAPHHOPPER_DEFAULT_PROFILE', 'terrestrial'),
  maxSnapDistanceM: env.float('GRAPHHOPPER_MAX_SNAP_DISTANCE_M', 500),
  timeoutMs: Math.max(1, Math.min(env.int('GRAPHHOPPER_TIMEOUT_MS', 10000), 10000)),
});

```

## app/src/api/itinerary/content-types/itinerary/schema.json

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
      "enum": ["facile", "moyen", "difficile"]
    },
    "hiking_grade": {
      "type": "enumeration",
      "enum": ["T1", "T2", "T3", "T4", "T5", "T6"]
    },
    "technical_difficulty": {
      "type": "enumeration",
      "enum": ["facile", "moyen", "difficile"]
    },
    "physical_difficulty": {
      "type": "enumeration",
      "enum": ["facile", "moyen", "difficile"]
    },
    "has_dangerous_sections": { "type": "boolean" },
    "warnings": { "type": "json" },
    "dangerous_sections": { "type": "json" },
    "path_segments": { "type": "json" },
    "path_summary": { "type": "json" },
    "analysis_metadata": { "type": "json" },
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
    }
  }
}

```

## app/src/api/activity-type/content-types/activity-type/schema.json

```json
{
  "kind": "collectionType",
  "collectionName": "activity_types",
  "info": {
    "singularName": "activity-type",
    "pluralName": "activity-types",
    "displayName": "Type d'activité"
  },
  "options": {
    "draftAndPublish": false
  },
  "pluginOptions": {},
  "attributes": {
    "name": {
      "type": "string",
      "maxLength": 100,
      "column": {
        "type": "string",
        "args": [
          100
        ]
      },
      "required": true
    },
    "icon": {
      "type": "string",
      "maxLength": 100,
      "column": {
        "type": "string",
        "args": [
          100
        ]
      }
    },
    "color": {
      "type": "string",
      "maxLength": 50,
      "column": {
        "type": "string",
        "args": [
          50
        ]
      }
    },
    "graphhopper_profile": {
      "type": "string",
      "maxLength": 100,
      "default": "terrestrial",
      "required": true
    },
    "itineraries": {
      "type": "relation",
      "relation": "oneToMany",
      "target": "api::itinerary.itinerary",
      "mappedBy": "activity_type"
    },
    "routing_profile": {
      "type": "string",
      "maxLength": 100,
      "default": "terrestrial"
    }
  }
}

```

## app/src/api/activity-type/controllers/activity-type.js

```js
'use strict';

const { createCoreController } = require('@strapi/strapi').factories;

const uid = 'api::activity-type.activity-type';
const publicFields = ['name', 'icon', 'color', 'routing_profile', 'graphhopper_profile'];

module.exports = createCoreController(uid, () => ({
  async find(ctx) {
    await this.validateQuery(ctx);
    const query = await this.sanitizeQuery(ctx);
    query.fields = publicFields;

    const { results, pagination } = await strapi.service(uid).find(query);
    const output = await this.sanitizeOutput(results, ctx);
    return this.transformResponse(output, { pagination });
  },

  async findOne(ctx) {
    await this.validateQuery(ctx);
    const query = await this.sanitizeQuery(ctx);
    query.fields = publicFields;

    const entity = await strapi.service(uid).findOne(ctx.params.id, query);
    if (!entity) return ctx.notFound();

    return this.transformResponse(await this.sanitizeOutput(entity, ctx));
  },
}));

```

## app/src/utils/seed.js

```js
'use strict';

// Activity selection is retired; existing relations are kept for saved itineraries.
const seed = async (strapi) => {
  const tags = strapi.documents('api::tag.tag');
  for (const name of ['Nature', 'Panorama', 'Famille']) {
    if (!await tags.findFirst({ filters: { name } })) await tags.create({ data: { name } });
  }
};

module.exports = { seed };

```

## app/src/index.js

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
  },
};

```

## app/src/api/itinerary/controllers/itinerary.js

```js
'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const access = require('../../../utils/content-access');

const uid = 'api::itinerary.itinerary';

module.exports = createCoreController(uid, () => ({
  async find(ctx) {
    return access.findManyWithAccess(this, ctx, uid, access.itineraryAccessFilter(ctx.state.user));
  },

  async findOne(ctx) {
    await access.assertItineraryVisible(ctx.params.id, ctx.state.user);
    return access.findOneResponse(this, ctx, uid);
  },

  async mine(ctx) {
    const user = access.requireUser(ctx);
    return access.findManyWithAccess(this, ctx, uid, { user: { id: user.id } });
  },

  async create(ctx) {
    const user = access.requireUser(ctx);
    const input = access.withoutFields(access.requestData(ctx), ['user']);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);

    return access.createResponse(this, ctx, uid, { ...data, user: user.id });
  },

  async update(ctx) {
    const user = access.requireUser(ctx);
    await access.assertItineraryOwned(ctx.params.id, user);
    const input = access.withoutFields(access.requestData(ctx), ['user']);
    await this.validateInput(input, ctx);
    const data = await this.sanitizeInput(input, ctx);

    return access.updateResponse(this, ctx, uid, data);
  },

  async delete(ctx) {
    const user = access.requireUser(ctx);
    await access.assertItineraryOwned(ctx.params.id, user);
    return access.deleteResponse(ctx, uid);
  },
}));

```

## app/src/api/itinerary/routes/01-custom-itinerary.js

```js
'use strict';

module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/itineraries/mine',
      handler: 'api::itinerary.itinerary.mine',
      config: {
        auth: {
          scope: ['api::itinerary.itinerary.mine'],
        },
      },
    },
  ],
};

```

## app/.env.example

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

```
## graphhopper/config.yml

```
graphhopper:
  datareader.file: /data/switzerland.osm.pbf
  # A new cache preserves the previous working graph during the rebuild.
  graph.location: /data/graph-cache-terrestrial-v2
  graph.dataaccess.default_type: MMAP
  graph.elevation.provider: srtm
  graph.elevation.cache_dir: /data/elevation
  graph.elevation.interpolate: bilinear
  custom_models.directory: /opt/graphhopper/custom_models
  profiles:
    - name: terrestrial
      custom_model_files: [terrestrial.json, foot_elevation.json]
  profiles_ch:
    - profile: terrestrial
  profiles_lm: []
  graph.encoded_values: foot_access,foot_priority,foot_network,foot_average_speed,foot_road_access,hike_rating,average_slope,road_environment,road_class,surface,smoothness,track_type
  # Keep all highway categories; each sport's access rules still apply.
  import.osm.ignored_highways: ""
  # Preserve small isolated trail networks instead of dropping them at import.
  prepare.min_network_size: 0
  prepare.subnetworks.threads: 1
  prepare.ch.threads: 1
  routing.timeout_ms: 9000
  routing.snap_preventions_default: tunnel,bridge,ferry
  datareader.preferred_language: fr
server:
  application_connectors:
    - type: http
      port: 8989
      bind_host: 0.0.0.0
  admin_connectors:
    - type: http
      port: 8990
      bind_host: 127.0.0.1
  request_log:
    appenders: []
logging:
  level: INFO
  appenders:
    - type: console

```

## graphhopper/terrestrial.json

```
{
  "priority": [
    { "if": "!foot_access || road_environment == FERRY", "multiply_by": "0" },
    { "else": "", "multiply_by": "foot_priority" },
    { "if": "foot_network == INTERNATIONAL || foot_network == NATIONAL", "multiply_by": "1.7" },
    { "else_if": "foot_network == REGIONAL || foot_network == LOCAL", "multiply_by": "1.5" }
  ],
  "speed": [
    { "if": "true", "limit_to": "foot_average_speed" },
    { "if": "hike_rating >= 3", "limit_to": "1.5" },
    { "else_if": "hike_rating >= 1", "limit_to": "4" }
  ]
}

```

## graphhopper/Dockerfile

```
FROM eclipse-temurin:25-jre-noble

ARG GRAPHHOPPER_VERSION=11.1
RUN sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home graphhopper \
    && mkdir -p /opt/graphhopper /data \
    && curl --fail --location --retry 3 \
       "https://repo.maven.apache.org/maven2/com/graphhopper/graphhopper-web/${GRAPHHOPPER_VERSION}/graphhopper-web-${GRAPHHOPPER_VERSION}.jar" \
       --output /opt/graphhopper/graphhopper.jar \
    && chown graphhopper:graphhopper /data

COPY config.yml /opt/graphhopper/config.yml
COPY terrestrial.json /opt/graphhopper/custom_models/terrestrial.json
COPY --chmod=755 entrypoint.sh /opt/graphhopper/entrypoint.sh
USER graphhopper
WORKDIR /data
EXPOSE 8989
ENTRYPOINT ["/opt/graphhopper/entrypoint.sh"]

```

## graphhopper/entrypoint.sh

```
#!/bin/sh
set -eu

mkdir -p /data/elevation
if [ ! -s /data/switzerland.osm.pbf ]; then
  echo "Downloading OpenStreetMap Switzerland (first start only)..."
  curl --fail --location --retry 5 --connect-timeout 30 \
    "${OSM_DOWNLOAD_URL:-https://download.geofabrik.de/europe/switzerland-latest.osm.pbf}" \
    --output /data/switzerland.osm.pbf.part
  mv /data/switzerland.osm.pbf.part /data/switzerland.osm.pbf
fi

echo "Starting GraphHopper; the first start imports roads and elevation data."
exec java -jar /opt/graphhopper/graphhopper.jar server /opt/graphhopper/config.yml

```
