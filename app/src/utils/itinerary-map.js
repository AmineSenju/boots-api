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
