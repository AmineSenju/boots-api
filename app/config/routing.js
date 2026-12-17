'use strict';

module.exports = ({ env }) => ({
  graphhopperUrl: env('GRAPHHOPPER_URL'),
  apiKey: env('GRAPHHOPPER_API_KEY'),
  defaultProfile: env('GRAPHHOPPER_DEFAULT_PROFILE', 'terrestrial'),
  maxSnapDistanceM: env.float('GRAPHHOPPER_MAX_SNAP_DISTANCE_M', 500),
  timeoutMs: Math.max(1, Math.min(env.int('GRAPHHOPPER_TIMEOUT_MS', 10000), 10000)),
});
