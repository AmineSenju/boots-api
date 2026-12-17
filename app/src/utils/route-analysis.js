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
