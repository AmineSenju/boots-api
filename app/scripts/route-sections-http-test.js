'use strict';

const assert = require('node:assert/strict');
const base = process.env.TEST_API_URL || 'http://127.0.0.1:1337';

(async () => {
  for (const [name, start, end, expectedDanger] of [
    ['Lausanne', [6.6323, 46.5197], [6.65, 46.53], false],
    ['Naret → Lago Nero', [8.575628, 46.47963], [8.54, 46.4513], true],
    ['Lago Nero → Cristallina', [8.54, 46.4513], [8.526976585388184, 46.47138214111328], true],
  ]) {
    const response = await fetch(`${base}/api/routing`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ start, end }), signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json();
    assert.equal(response.status, 200, JSON.stringify(payload));
    const { data } = payload;
    assert.equal(data.has_dangerous_sections, expectedDanger);
    assert.equal(data.has_dangerous_sections, data.dangerous_sections.length > 0);
    assert.equal(data.analysis_metadata.distance_method, 'graphhopper_path_details');
    assert.equal(data.analysis_metadata.duration_method, 'graphhopper_path_details');
    assert.equal(data.path_segments[0].from_index, 0);
    assert.equal(data.path_segments.at(-1).to_index, data.route_geometry.coordinates.length - 1);
    for (let i = 1; i < data.path_segments.length; i++) assert.equal(data.path_segments[i].from_index, data.path_segments[i - 1].to_index);
    const sumDistance = data.path_segments.reduce((sum, section) => sum + section.statistics.distance_km, 0);
    const sumTime = data.path_segments.reduce((sum, section) => sum + section.statistics.estimated_duration_min, 0);
    assert.ok(Math.abs(sumDistance - data.distance_km) < 0.001);
    assert.ok(Math.abs(sumTime - data.estimated_duration_min) < 1 + data.path_segments.length * 0.01);
    let previous = 0;
    for (const section of data.dangerous_sections) {
      assert.ok(section.from_index >= previous);
      assert.ok(section.to_index > section.from_index);
      assert.deepEqual(section.route_geometry.coordinates, data.route_geometry.coordinates.slice(section.from_index, section.to_index + 1));
      assert.ok(section.statistics.distance_km > 0);
      assert.ok(section.statistics.estimated_duration_min >= 0);
      assert.ok(section.statistics.elevation_gain_m >= 0 && section.statistics.elevation_loss_m >= 0);
      previous = section.to_index;
    }
    assert.ok(data.path_summary.dangerous_distance_km <= data.distance_km + 0.00001);
    for (const distribution of [data.path_summary.surfaces, data.path_summary.way_types, data.path_summary.terrains]) {
      assert.ok(Math.abs(distribution.reduce((sum, item) => sum + item.percent, 0) - 100) <= distribution.length * 0.01 + 0.001);
    }
    const ids = new Set(data.dangerous_sections.map(section => section.id));
    assert.ok(data.warnings.every(warning => warning.section_ids.every(id => ids.has(id))));
    console.log(JSON.stringify({ name, grade: data.hiking_grade, overall: data.difficulty, technical: data.technical_difficulty, physical: data.physical_difficulty, red_sections: data.dangerous_sections.length, red_km: data.path_summary.dangerous_distance_km, red_minutes: data.path_summary.dangerous_duration_min, surfaces: data.path_summary.surfaces }));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
