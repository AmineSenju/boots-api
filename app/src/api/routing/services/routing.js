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
