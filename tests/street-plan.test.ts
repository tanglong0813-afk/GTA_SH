import assert from 'node:assert/strict';
import test from 'node:test';
import { createCityCollision } from '../src/city/driving.ts';
import { buildStreetPlan, createLampCollision, selectVisibleLamps } from '../src/city/street-plan.ts';
import type { CityData, CityRoad, Point2 } from '../src/city/types.ts';

function road(id = 'bund', overrides: Partial<CityRoad> = {}): CityRoad {
  return { id, name: '中山东一路', kind: 'primary', width: 12, points: [[0, 0], [0, 400]], bridge: false, tunnel: false, layer: 0, oneway: false, ...overrides };
}
function data(roads: CityRoad[] = [road()]): CityData {
  return {
    schemaVersion: 1,
    meta: { id: 'test', name: 'test', bboxWgs84: [0, 0, 1, 1], originWgs84: [0, 0], projection: 'EPSG:32651', units: 'metres', bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 }, source: { url: '', sha256: '', snapshot: '', attribution: '', license: '' }, counts: { roads: roads.length, buildings: 0, water: 0, green: 0 }, heightSources: {}, limitations: [] },
    roads, buildings: [], water: [], green: [], landmarks: [], spawn: { x: 0, z: 0, yaw: 0, roadId: 'bund' },
  };
}
function rectangle(minX: number, minZ: number, maxX: number, maxZ: number): Point2[][] {
  return [[[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ], [minX, minZ]]];
}
function plan(city: CityData) { return buildStreetPlan(city, createCityCollision(city)); }

test('named corridors produce repeatable paint and lamp positions without mutating source data', () => {
  const city = data();
  const source = structuredClone(city);
  const first = plan(city);
  assert.ok(first.markings.length > 10);
  assert.ok(first.lamps.length > 5);
  assert.deepEqual(first, plan(city));
  assert.deepEqual(city, source);
  assert.equal(new Set(first.markings.map(mark => mark.roadId)).size, 1);
});

test('tunnels, unrelated names and short endpoint fragments receive no street details', () => {
  const result = plan(data([
    road('tunnel', { tunnel: true }),
    road('local', { name: '南京东路', points: [[100, 0], [100, 400]] }),
    road('short', { points: [[200, 0], [200, 12]] }),
  ]));
  assert.deepEqual(result, { markings: [], lamps: [] });
});

test('one-way paint uses white while two-way medians use yellow', () => {
  const oneWay = plan(data([road('one', { oneway: true })]));
  assert.ok(oneWay.markings.length > 0);
  assert.ok(oneWay.markings.every(mark => mark.color === 'white'));
  const twoWay = plan(data());
  assert.ok(twoWay.markings.some(mark => mark.color === 'yellow'));
  assert.ok(twoWay.markings.some(mark => mark.color === 'white'));
});

test('all five actual corridor names match embedded section labels', () => {
  const names = ['中山东一路', '中山东二路', '滨江大道', '陆家嘴环路', '世纪大道'];
  const city = data(names.map((name, index) => road(`${index}`, { name: `${name}（北段）`, points: [[index * 100, 0], [index * 100, 100]] })));
  assert.equal(new Set(plan(city).markings.map(mark => mark.roadId)).size, 5);
});

test('paint stops before polyline endpoints and leaves transverse intersections clear', () => {
  const city = data([road('main', { points: [[0, 0], [0, 200]] }), road('cross', { name: '支路', width: 20, points: [[-40, 100], [40, 100]] })]);
  const result = plan(city);
  assert.ok(result.markings.length > 0);
  for (const mark of result.markings) {
    assert.ok(mark.a[1] >= 6 && mark.b[1] <= 194);
    assert.ok(mark.b[1] < 88 || mark.a[1] > 112, 'paint must leave the crossing ribbon clear');
  }
  assert.ok(result.lamps.every(lamp => Math.abs(lamp.z - 100) > 10.4));
});

test('invalid vertices break a path instead of painting or sampling across the gap', () => {
  const city = data([road('broken', { points: [[0, 0], [0, 80], [NaN, NaN], [0, 200], [0, 280]] })]);
  const result = plan(city);
  assert.ok(result.markings.length > 0);
  assert.ok(result.markings.every(mark => mark.b[1] < 80 || mark.a[1] > 200));
  assert.ok(result.lamps.every(lamp => lamp.z < 80 || lamp.z > 200));
});

test('paint does not cover water or building footprints', () => {
  const city = data();
  city.water = [{ id: 'river', name: '', rings: rectangle(-20, 80, 20, 120), triangles: [] }];
  city.buildings = [{ id: 'building', name: '', kind: '', rings: rectangle(-20, 200, 20, 240), roof: [], height: 30, minHeight: 0, heightSource: 'osm_height' }];
  const result = plan(city);
  assert.ok(result.markings.length > 0);
  assert.ok(result.markings.every(mark => (mark.b[1] < 80 || mark.a[1] > 120) && (mark.b[1] < 200 || mark.a[1] > 240)));
});

test('lamp centres sit outside road ribbons at roughly forty metre intervals', () => {
  const result = plan(data());
  assert.ok(result.lamps.length > 10);
  assert.ok(result.lamps.every(lamp => Math.abs(lamp.x) === 7.5 && lamp.z >= 10 && lamp.z <= 390));
  const side = result.lamps.filter(lamp => lamp.x > 0).sort((a, b) => a.z - b.z);
  for (let i = 1; i < side.length; i++) assert.ok(Math.abs(side[i].z - side[i - 1].z - 40) < 1e-6);
});

test('a safe lamp centre is rejected if a surrounding base edge enters water or a building', () => {
  const city = data();
  city.water = [{ id: 'river', name: '', rings: rectangle(7.7, -20, 30, 420), triangles: [] }];
  city.buildings = [{ id: 'wall', name: '', kind: '', rings: rectangle(-30, -20, -7.7, 420), roof: [], height: 30, minHeight: 0, heightSource: 'osm_height' }];
  const collision = createCityCollision(city);
  assert.equal(collision.blocked(7.5, 20), false);
  assert.equal(collision.blocked(-7.5, 20), false);
  assert.equal(buildStreetPlan(city, collision).lamps.length, 0);
});

test('lamps exclude other wide roads even when the named centreline is closer', () => {
  const city = data([road(), road('parallel', { name: '另一条路', width: 40, points: [[20, 0], [20, 400]] })]);
  const result = plan(city);
  assert.ok(result.lamps.length > 0);
  assert.ok(result.lamps.every(lamp => lamp.x < 0));
});

test('lamps avoid the extended road ribbon at a sharp mitered corner', () => {
  const city = data([road(), road('corner', { name: '支路', points: [[60, 5], [15, 20], [60, 35]] })]);
  const result = plan(city);
  assert.ok(result.lamps.length > 0);
  assert.ok(!result.lamps.some(lamp => lamp.x === 7.5 && lamp.z === 20), 'the six-metre half-width grows to a twelve-metre miter at this corner');
});

test('lamp candidates stay within study bounds and deduplicate overlapping source ways', () => {
  const city = data([road('a'), road('b')]);
  city.meta.bounds.minX = -7.6;
  const result = plan(city);
  assert.ok(result.lamps.length > 0);
  assert.ok(result.lamps.every(lamp => lamp.x > 0));
  for (let i = 0; i < result.lamps.length; i++) for (let j = i + 1; j < result.lamps.length; j++) {
    assert.ok(Math.hypot(result.lamps[i].x - result.lamps[j].x, result.lamps[i].z - result.lamps[j].z) >= 8);
  }
});

test('visible lamps are nearest first, at most ninety-six, and no farther than six hundred metres', () => {
  const city = data(Array.from({ length: 10 }, (_, i) => road(`${i}`, { points: [[i * 35, -800], [i * 35, 800]] })));
  const result = plan(city);
  const visible = selectVisibleLamps(result.lamps, { x: 0, z: 0 });
  assert.equal(visible.length, 96);
  assert.ok(visible.every(lamp => Math.hypot(lamp.x, lamp.z) <= 600));
  for (let i = 1; i < visible.length; i++) assert.ok(Math.hypot(visible[i].x, visible[i].z) >= Math.hypot(visible[i - 1].x, visible[i - 1].z));
  assert.equal(selectVisibleLamps(result.lamps, { x: 5000, z: 5000 }).length, 0);
  assert.equal(selectVisibleLamps(result.lamps, { x: NaN, z: 0 }).length, 0);
});

test('lamp collision covers all authored sites independent of the visible instance budget', () => {
  const result = plan(data());
  const first = result.lamps[0];
  const blocked = createLampCollision(result.lamps);
  assert.equal(blocked(first.x, first.z), true);
  assert.equal(blocked(first.x + 0.2, first.z), true);
  assert.equal(blocked(0, first.z), false);
  assert.equal(blocked(first.x + 2, first.z), false);
});
