'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { analyzeRoute, physicalDifficulty } = require('../src/utils/route-analysis');

const coordinates = [100, 110, 105, 135, 155, 145, 145].map((elevation, i) => [6 + i / 1000, 46, elevation]);
const geometry = { type: 'LineString', coordinates };
const fixture = () => ({
  distance: 1200, time: 1200000, ascend: 60, descend: 15,
  details: {
    distance: [[0, 2, 200], [2, 4, 400], [4, 6, 600]],
    time: [[0, 2, 120000], [2, 4, 480000], [4, 6, 600000]],
    hike_rating: [[0, 1, 1], [1, 3, 3], [3, 4, 4], [4, 5, 5], [5, 6, 2]],
    surface: [[0, 2, 'asphalt'], [2, 5, 'gravel'], [5, 6, 'ground']],
    road_class: [[0, 2, 'residential'], [2, 6, 'path']],
    road_environment: [[0, 6, 'road']],
  },
});

test('danger ranges align with original geometry, merge T3/T4 and split critical terrain', () => {
  const data = analyzeRoute(fixture(), geometry);
  assert.equal(data.has_dangerous_sections, true);
  assert.deepEqual(data.dangerous_sections.map(section => [section.from_index, section.to_index, section.severity, section.hiking_grade]),
    [[1, 4, 'warning', 'T4'], [4, 5, 'critical', 'T5']]);
  assert.deepEqual(data.dangerous_sections[0].route_geometry.coordinates, coordinates.slice(1, 5));
  assert.deepEqual(data.dangerous_sections[1].route_geometry.coordinates, coordinates.slice(4, 6));
  assert.equal(data.dangerous_sections[0].statistics.distance_km, 0.5);
  assert.equal(data.dangerous_sections[0].statistics.estimated_duration_min, 9);
  assert.equal(data.dangerous_sections[0].statistics.elevation_gain_m, 50);
  assert.equal(data.dangerous_sections[0].statistics.elevation_loss_m, 5);
  assert.equal(data.dangerous_sections[0].start_distance_km, 0.1);
  assert.equal(data.dangerous_sections[0].end_distance_km, 0.6);
  assert.equal(data.path_summary.dangerous_distance_km, 0.8);
  assert.equal(data.path_summary.dangerous_duration_min, 14);
  assert.equal(data.technical_difficulty, 'difficile');
  assert.equal(data.physical_difficulty, 'facile');
  assert.equal(data.difficulty, 'difficile');
  assert.deepEqual(data.warnings.filter(w => w.severity !== 'info').map(w => w.section_ids), [['danger-1'], ['danger-2']]);
});

test('materials partition the route without duplicate edges and use distance-weighted percentages', () => {
  const data = analyzeRoute(fixture(), geometry);
  assert.equal(data.path_segments[0].from_index, 0);
  assert.equal(data.path_segments.at(-1).to_index, 6);
  for (let i = 1; i < data.path_segments.length; i++) assert.equal(data.path_segments[i].from_index, data.path_segments[i - 1].to_index);
  assert.equal(Math.round(data.path_segments.reduce((sum, section) => sum + section.statistics.distance_km, 0) * 1000), 1200);
  assert.equal(data.path_segments.reduce((sum, section) => sum + section.statistics.estimated_duration_min, 0), 20);
  const gravel = data.path_summary.surfaces.find(surface => surface.value === 'gravel');
  assert.equal(gravel.label, 'Gravier');
  assert.equal(gravel.distance_km, 0.7);
  assert.equal(gravel.percent, 58.33);
  assert.equal(data.dangerous_sections[0].surfaces.find(surface => surface.value === 'gravel').percent, 80);
  assert.equal(data.analysis_metadata.distance_method, 'graphhopper_path_details');
  assert.equal(data.analysis_metadata.duration_method, 'graphhopper_path_details');
});

test('easy or unknown edges between dangerous ranges are not colored red', () => {
  const path = fixture();
  path.details.hike_rating = [[0, 1, 3], [1, 2, 2], [2, 3, 3], [3, 4, 0], [4, 5, 5], [5, 6, 0]];
  const data = analyzeRoute(path, geometry);
  assert.deepEqual(data.dangerous_sections.map(section => [section.from_index, section.to_index]), [[0, 1], [2, 3], [4, 5]]);
  assert.ok(data.warnings.some(warning => warning.code === 'incomplete_hiking_data'));
  assert.ok(data.path_summary.hiking_grade_coverage_percent < 100);
});

test('a long T1 route can be globally difficult without technical danger sections', () => {
  const path = fixture(); path.details.hike_rating = [[0, 6, 1]]; path.time = 301 * 60000;
  delete path.details.time;
  const data = analyzeRoute(path, geometry);
  assert.equal(data.technical_difficulty, 'facile');
  assert.equal(data.physical_difficulty, 'difficile');
  assert.equal(data.difficulty, 'difficile');
  assert.equal(data.has_dangerous_sections, false);
  assert.equal(data.dangerous_sections.length, 0);
  assert.equal(data.warnings.length, 0);
});

test('unknown ratings and surfaces remain unknown, with explicitly estimated fallback statistics', () => {
  const path = fixture(); path.details = {};
  const data = analyzeRoute(path, geometry);
  assert.equal(data.hiking_grade, null);
  assert.equal(data.technical_difficulty, null);
  assert.equal(data.difficulty, null);
  assert.equal(data.has_dangerous_sections, false);
  assert.equal(data.path_summary.surfaces[0].value, null);
  assert.equal(data.path_summary.surfaces[0].label, 'Non renseigné');
  assert.equal(data.path_summary.surfaces[0].percent, 100);
  assert.equal(data.analysis_metadata.distance_method, 'estimated_from_geometry');
  assert.equal(data.analysis_metadata.duration_method, 'estimated_from_geometry');
  assert.ok(data.warnings.some(warning => warning.code === 'incomplete_hiking_data'));
});

test('ascent/descent statistics follow traversal direction', () => {
  const path = fixture(); path.details.hike_rating = [[0, 6, 3]];
  const data = analyzeRoute(path, { type: 'LineString', coordinates: [...coordinates].reverse() });
  assert.equal(data.dangerous_sections[0].statistics.elevation_gain_m, 15);
  assert.equal(data.dangerous_sections[0].statistics.elevation_loss_m, 60);
});

test('physical thresholds are explicit and malformed detail intervals fail instead of misplacing warnings', () => {
  assert.equal(physicalDifficulty(120, 300), 'facile');
  assert.equal(physicalDifficulty(121, 300), 'moyen');
  assert.equal(physicalDifficulty(300, 1000), 'moyen');
  assert.equal(physicalDifficulty(301, 1000), 'difficile');
  assert.equal(physicalDifficulty(100, 1001), 'difficile');
  for (const hike_rating of [[[0, 7, 3]], [[0, 3, 3], [2, 4, 5]], [[-1, 2, 3]], [[0, 2, 9]]]) {
    const path = fixture(); path.details.hike_rating = hike_rating;
    assert.throws(() => analyzeRoute(path, geometry));
  }
});
