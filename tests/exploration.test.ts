import test from 'node:test';
import assert from 'node:assert/strict';
import { createCityCollision } from '../src/city/driving.ts';
import {
  planBundExploration, freshExploration, readExploration, startExploration, currentStop, advanceExploration,
} from '../src/city/exploration.ts';
import type { CityData, CityRoad, Point2 } from '../src/city/types.ts';
import type { ExplorationPlan } from '../src/city/exploration.ts';

const road = (id: string, points: Point2[], patch: Partial<CityRoad> = {}): CityRoad => ({
  id, name: '中山东一路', kind: 'secondary', width: 9.6, points,
  bridge: false, tunnel: false, layer: 0, oneway: true, ...patch,
});
function city(patch: Partial<CityData> = {}): CityData {
  return {
    schemaVersion: 1,
    meta: {
      id: 'bund-test', name: 'Test city', bboxWgs84: [121.46, 31.2, 121.535, 31.26], originWgs84: [121.49, 31.23],
      projection: 'EPSG:32651', units: 'metres', bounds: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
      source: { url: 'https://example.test/source.osm.pbf', sha256: 'test-source', snapshot: '2026-09-11', attribution: 'OSM', license: 'ODbL' },
      counts: { roads: 1, buildings: 0, water: 0, green: 0 }, heightSources: {}, limitations: [],
    },
    roads: [road('starting-road', [[0, -40], [0, 240]])], buildings: [], water: [], green: [], landmarks: [],
    spawn: { x: 0, z: 0, yaw: 0, roadId: 'starting-road' }, ...patch,
  };
}
const clear = () => false;
const rectangle = (x0: number, z0: number, x1: number, z1: number): Point2[] =>
  [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
const plan: ExplorationPlan = {
  id: 'test-plan', title: '沿江探索', description: '游戏探索点位',
  stops: [
    { id: 'first', title: '沿江起点', description: '游戏点位', x: 5, z: 18, roadId: 'road', radius: 6 },
    { id: 'second', title: '街角观察', description: '游戏点位', x: 5, z: 90, roadId: 'road', radius: 6 },
    { id: 'third', title: '江岸回望', description: '游戏点位', x: 5, z: 180, roadId: 'road', radius: 6 },
  ],
};

test('planner places three distinct nearby gameplay points at the real road edge', () => {
  const data = city();
  const planned = planBundExploration(data, createCityCollision(data).blocked);
  assert.ok(planned);
  assert.equal(planned.stops.length, 3);
  for (const [i, stop] of planned.stops.entries()) {
    assert.equal(stop.roadId, 'starting-road');
    assert.ok(Math.abs(stop.z - [18, 90, 180][i]) <= 6);
    assert.ok(Math.abs(stop.x) >= 4.8 && Math.abs(stop.x) <= 8.5, 'point belongs beside the source road');
    assert.ok(Math.hypot(stop.x, stop.z) <= 350);
    assert.equal(stop.radius, 6);
    assert(stop.description.trim().length > 0);
    for (const other of planned.stops.slice(0, i)) assert.ok(Math.hypot(stop.x - other.x, stop.z - other.z) >= 20);
  }
  assert.ok(Math.hypot(planned.stops[0].x - 1.8, planned.stops[0].z) <= 25, 'first target is a short walk from exiting');
});

test('planner follows spawn heading on reversed source point order', () => {
  const data = city({ roads: [road('starting-road', [[0, 240], [0, -40]])] });
  const planned = planBundExploration(data, clear);
  assert.ok(planned);
  assert.ok(planned.stops[2].z >= 170);
});

test('planner can continue through connected ground segments but never jumps to a disconnected same-name road', () => {
  const connected = city({ roads: [
    road('starting-road', [[0, -40], [0, 55]]), road('continuation', [[0, 55], [20, 240]]),
  ] });
  const planned = planBundExploration(connected, clear);
  assert.ok(planned);
  assert.equal(planned.stops[0].roadId, 'starting-road');
  assert.equal(planned.stops[2].roadId, 'continuation');
  connected.roads[1].points[0] = [60, 55];
  assert.equal(planBundExploration(connected, clear), null);
});

test('planner is deterministic across road ordering and binds plan identity to source and selected positions', () => {
  const data = city({ roads: [road('unrelated', [[100, -30], [100, 240]]), road('starting-road', [[0, -40], [0, 240]])] });
  const first = planBundExploration(data, clear);
  assert.ok(first);
  assert.deepEqual(planBundExploration({ ...data, roads: [...data.roads].reverse() }, clear), first);
  const changedSource = structuredClone(data);
  changedSource.meta.source.sha256 = 'different-source';
  assert.notEqual(planBundExploration(changedSource, clear)!.id, first.id);
  const moved = structuredClone(data);
  moved.roads[1].points = [[1, -40], [1, 240]];
  moved.spawn.x = 1;
  assert.notEqual(planBundExploration(moved, clear)!.id, first.id);
});

test('planner rejects absent, distant, short, unnamed, elevated, bridge and tunnel starting roads', () => {
  const invalid: CityData[] = [
    city({ roads: [] }), city({ roads: [road('starting-road', [[100, -40], [100, 240]])] }),
    city({ roads: [road('starting-road', [[0, -40], [0, 120]])] }),
    city({ roads: [road('starting-road', [[0, -40], [0, 240]], { name: '其他道路' })] }),
    ...[{ bridge: true }, { tunnel: true }, { layer: 1 }].map(patch => city({ roads: [road('starting-road', [[0, -40], [0, 240]], patch)] })),
  ];
  for (const data of invalid) assert.equal(planBundExploration(data, clear), null);
  assert.equal(planBundExploration(city(), () => true), null);
});

test('planner checks building, water and point-clearance obstacles at authored sites', () => {
  const data = city({
    water: [{ id: 'river', name: 'water', rings: [rectangle(1, -60, 150, 260)], triangles: [] }],
    buildings: [{ id: 'building', name: '', kind: 'yes', rings: [rectangle(-30, 70, -4.5, 110)], roof: [], height: 20, minHeight: 0, heightSource: 'type_estimate' }],
  });
  const collision = createCityCollision(data);
  assert.equal(planBundExploration(data, collision.blocked), null, 'cannot place the middle target in water or a building');
  // Every integer-z centre is clear, but these narrow gaps cannot contain a walker.
  const poles = (x: number, z: number) => z > 8 && z < 30 && Math.abs(x) >= 4.8 && Math.abs(z - Math.round(z)) > 0.2;
  assert.equal(planBundExploration(city(), poles), null, 'a safe centre alone cannot waive surrounding point clearance');
});

test('planner never carries a local road trail across water to dry targets on the far bank', () => {
  const data = city({ water: [{ id: 'crossing-river', name: 'river', rings: [rectangle(-100, 45, 100, 65)], triangles: [] }] });
  assert.equal(planBundExploration(data, createCityCollision(data).blocked), null);
});

test('new progress previews the first stop and start does not erase existing completion or mutate state', () => {
  const initial = freshExploration(plan);
  assert.deepEqual(initial, { version: 1, planId: 'test-plan', started: false, completed: [] });
  assert.equal(currentStop(plan, initial)?.id, 'first');
  const started = startExploration(initial);
  assert.equal(started.started, true);
  assert.equal(initial.started, false);
  const progressed = { ...started, completed: ['first'] };
  assert.deepEqual(startExploration(progressed).completed, ['first']);
  assert.equal(currentStop(plan, progressed)?.id, 'second');
});

test('saved progress accepts and copies only valid sequential prefixes', () => {
  for (const completed of [[], ['first'], ['first', 'second'], ['first', 'second', 'third']]) {
    const saved = { version: 1, planId: plan.id, started: true, completed };
    const read = readExploration(saved, plan);
    assert.deepEqual(read, saved);
    assert.notStrictEqual(read.completed, completed);
  }
});

test('wrong versions, wrong plans, skipped checkpoints and malformed saves reset safely', () => {
  const base = { version: 1, planId: plan.id, started: true, completed: [] };
  const invalid: unknown[] = [null, [], 'json', {}, { ...base, version: 2 }, { ...base, planId: 'old' },
    { ...base, started: 'true' }, { ...base, completed: 'first' }, { ...base, completed: ['second'] },
    { ...base, completed: ['first', 'third'] }, { ...base, completed: ['first', 'first'] },
    { ...base, completed: ['first', 2] }, { ...base, completed: ['first', 'second', 'third', 'extra'] },
    { ...base, started: false, completed: ['first'] }];
  for (const saved of invalid) assert.deepEqual(readExploration(saved, plan), freshExploration(plan));
});

test('explicit advance requires starting the task and the active walking actor in range', () => {
  const initial = freshExploration(plan);
  const nearby = { mode: 'walk', x: 5, z: 18, speed: 0 };
  const active=startExploration(initial);
  assert.equal(advanceExploration(plan,active,{...nearby,y:12}).advanced,false,'a bridge above a ground stop does not earn progress');
  assert.equal(advanceExploration(plan,active,{...nearby,y:NaN}).advanced,false);
  assert.equal(advanceExploration(plan,active,{...nearby,y:.075}).advanced,true);
  assert.equal(advanceExploration(plan, initial, nearby).advanced, false);
  const started = startExploration(initial);
  for (const actor of [
    { ...nearby, mode: 'observe' }, { ...nearby, mode: 'drive' }, { ...nearby, mode: 'Walk' },
    { ...nearby, x: 11.001 }, { ...nearby, x: NaN }, { ...nearby, z: Infinity }, { ...nearby, speed: NaN },
  ]) assert.equal(advanceExploration(plan, started, actor).advanced, false);
  const result = advanceExploration(plan, started, { ...nearby, x: 11, speed: 4.5 });
  assert.equal(result.advanced, true);
  assert.deepEqual(result.progress.completed, ['first']);
  assert.deepEqual(started.completed, []);
});

test('exploration only advances the current stop once and completion cannot grant duplicate credit', () => {
  let progress = startExploration(freshExploration(plan));
  assert.equal(advanceExploration(plan, progress, { mode: 'walk', x: 5, z: 180, speed: 0 }).advanced, false);
  for (const stop of plan.stops) {
    const actor = { mode: 'walk', x: stop.x, z: stop.z, speed: 0 };
    const result = advanceExploration(plan, progress, actor);
    assert.equal(result.advanced, true);
    progress = result.progress;
    assert.equal(advanceExploration(plan, progress, actor).advanced, false);
  }
  assert.deepEqual(progress.completed, ['first', 'second', 'third']);
  assert.equal(currentStop(plan, progress), null);
  const loaded = readExploration(progress, plan);
  assert.equal(advanceExploration(plan, loaded, { mode: 'walk', x: 5, z: 180, speed: 0 }).advanced, false);
});

test('a progress record belonging to another plan cannot advance or reveal a checkpoint', () => {
  const stale = { ...startExploration(freshExploration(plan)), planId: 'stale-plan' };
  assert.equal(currentStop(plan, stale), null);
  const result = advanceExploration(plan, stale, { mode: 'walk', x: 5, z: 18, speed: 0 });
  assert.equal(result.advanced, false);
  assert.deepEqual(result.progress, freshExploration(plan));
});
