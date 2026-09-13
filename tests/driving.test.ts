import test from 'node:test';
import assert from 'node:assert/strict';
import { createCityCollision, createVehicle, stepVehicle } from '../src/city/driving.ts';
import type { CityArea, CityBuilding, CityData, CityRoad, Point2 } from '../src/city/types.ts';

const rectangle = (x0: number, z0: number, x1: number, z1: number): Point2[] =>
  [[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]];
const road = (id: string, points: Point2[], patch: Partial<CityRoad> = {}): CityRoad => ({
  id, name: id, kind: 'residential', width: 6, points, bridge: false, tunnel: false, layer: 0, oneway: false, ...patch,
});
const building = (rings: Point2[][]): CityBuilding => ({
  id: 'building', name: '', kind: 'yes', rings, roof: [], height: 10, minHeight: 0, heightSource: 'type_estimate',
});
const area = (rings: Point2[][]): CityArea => ({ id: 'water', name: '', rings, triangles: [] });
function city(patch: Partial<CityData> = {}): CityData {
  return {
    schemaVersion: 1,
    meta: {
      id: 'test', name: 'Test city', bboxWgs84: [121.46, 31.2, 121.535, 31.26], originWgs84: [121.49, 31.23],
      projection: 'EPSG:32651', units: 'metres', bounds: { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 },
      source: { url: '', sha256: '', snapshot: '', attribution: '', license: 'ODbL' },
      counts: { roads: 0, buildings: 0, water: 0, green: 0 }, heightSources: {}, limitations: [],
    },
    roads: [], buildings: [], water: [], green: [], landmarks: [], spawn: { x: 0, z: 0, yaw: 0, roadId: '' }, ...patch,
  };
}
const clear = () => false;
const forward = { throttle: 1, steer: 0, brake: false };

test('acceleration moves north at yaw zero without mutating the previous state', () => {
  const initial = createVehicle({ x: 0, z: 0, yaw: 0 });
  const next = stepVehicle(initial, forward, 0.1, clear);
  assert.notStrictEqual(next, initial);
  assert.deepEqual(initial, { x: 0, z: 0, yaw: 0, speed: 0, distance: 0 });
  assert.equal(next.x, 0);
  assert.ok(next.z > 0 && next.speed > 0 && next.distance > 0);
});

test('brake stops forward or reverse motion and never starts reversing', () => {
  for (const speed of [-5, 5]) {
    let state = { ...createVehicle({ x: 0, z: 0, yaw: 0 }), speed };
    for (let i = 0; i < 20; i++) state = stepVehicle(state, { ...forward, brake: true }, 0.1, clear);
    assert.equal(state.speed, 0);
    assert.ok(Math.abs(state.z) < 2);
  }
});

test('reverse throttle first slows forward travel then drives backwards', () => {
  let state = { ...createVehicle({ x: 0, z: 0, yaw: 0 }), speed: 2 };
  const reverse = { throttle: -1, steer: 0, brake: false };
  state = stepVehicle(state, reverse, 0.1, clear);
  assert.ok(state.speed >= 0 && state.speed < 2);
  for (let i = 0; i < 20; i++) state = stepVehicle(state, reverse, 0.1, clear);
  assert.ok(state.speed < 0 && state.z < 0);
});

test('positive steering turns east at low forward speed; stopped cars do not pivot', () => {
  const parked = createVehicle({ x: 0, z: 0, yaw: 0 });
  const steer = { throttle: 0, steer: 1, brake: false };
  assert.equal(stepVehicle(parked, steer, 0.1, clear).yaw, 0);
  const next = stepVehicle({ ...parked, speed: 2 }, steer, 0.1, clear);
  assert.ok(next.yaw > 0 && next.x > 0);
});

test('elapsed time is clamped and invalid or negative time is inert', () => {
  const start = createVehicle({ x: 0, z: 0, yaw: 0 });
  assert.deepEqual(stepVehicle(start, forward, 10, clear), stepVehicle(start, forward, 0.1, clear));
  for (const dt of [0, -1, NaN]) assert.deepEqual(stepVehicle(start, forward, dt, clear), start);
});

test('a long frame cannot jump across a narrow building and collision cancels speed', () => {
  const collision = createCityCollision(city({ buildings: [building([rectangle(-5, 0.24, 5, 0.44)])] }));
  const next = stepVehicle({ ...createVehicle({ x: 0, z: 0, yaw: 0 }), speed: 30 }, forward, 5, collision.blocked);
  assert.ok(next.z < 0.24, `vehicle crossed the wall to z=${next.z}`);
  assert.equal(next.speed, 0);
  assert.equal(collision.blocked(next.x, next.z), false);
});

test('building solids block travel while polygon courtyards remain accessible', () => {
  const collision = createCityCollision(city({ buildings: [building([rectangle(0, 0, 20, 20), rectangle(5, 5, 15, 15)])] }));
  assert.equal(collision.blocked(2, 2), true);
  assert.equal(collision.blocked(10, 10), false);
  assert.equal(collision.blocked(25, 10), false);
  assert.equal(collision.blocked(0, 10), true);
  assert.equal(collision.blocked(5, 10), true);
});

test('water blocks travel except island holes and the local bridge ribbon', () => {
  const collision = createCityCollision(city({
    water: [area([rectangle(-100, -100, 100, 100), rectangle(40, 40, 60, 60)])],
    roads: [
      road('bridge', [[-120, 0], [120, 0]], { bridge: true, width: 8 }),
      road('ordinary', [[-120, 20], [120, 20]]),
      road('underwater tunnel', [[-120, -20], [120, -20]], { tunnel: true, bridge: true }),
    ],
  }));
  assert.equal(collision.blocked(0, 0), false);
  assert.equal(collision.blocked(0, 4), false);
  assert.equal(collision.blocked(0, 4.001), true);
  assert.equal(collision.blocked(0, 20), true);
  assert.equal(collision.blocked(0, -20), true);
  assert.equal(collision.blocked(50, 50), false);
  assert.equal(collision.blocked(40, 50), true);
  assert.equal(collision.blocked(110, 50), false);
});

test('a bridge never overrides building collision', () => {
  const collision = createCityCollision(city({
    buildings: [building([rectangle(-5, -5, 5, 5)])],
    water: [area([rectangle(-100, -100, 100, 100)])],
    roads: [road('bridge', [[-120, 0], [120, 0]], { bridge: true })],
  }));
  assert.equal(collision.blocked(0, 0), true);
});

test('study boundaries are inclusive and out-of-bounds or non-finite positions block', () => {
  const collision = createCityCollision(city());
  assert.equal(collision.blocked(-1000, 1000), false);
  for (const [x, z] of [[-1000.01, 0], [1000.01, 0], [0, -1000.01], [0, 1000.01], [NaN, 0], [0, Infinity]]) {
    assert.equal(collision.blocked(x, z), true);
  }
});

test('nearestRoad projects onto the nearest segment, including far buckets, and ignores tunnels', () => {
  const bent = road('bent road', [[0, 0], [100, 0], [100, 100]]);
  const collision = createCityCollision(city({ roads: [
    bent, road('tunnel', [[110, 0], [110, 100]], { tunnel: true }),
    road('far road', [[500, 400], [600, 400]]),
  ] }));
  const near = collision.nearestRoad(110, 40)!;
  assert.strictEqual(near.road, bent);
  assert.equal(near.x, 100);
  assert.equal(near.z, 40);
  assert.equal(near.distance, 10);
  assert.equal(near.yaw, 0);
  const endpoint = collision.nearestRoad(-3, -4)!;
  assert.equal(endpoint.distance, 5);
  assert.equal(endpoint.x, 0);
  assert.equal(endpoint.z, 0);
  assert.equal(endpoint.yaw, Math.PI / 2);
  const far = collision.nearestRoad(540, 900)!;
  assert.equal(far.road.id, 'far road');
  assert.equal(far.distance, 500);
  assert.equal(far.x, 540);
  assert.equal(far.z, 400);
});

test('nearestRoad returns null for empty or entirely underground networks', () => {
  assert.equal(createCityCollision(city()).nearestRoad(0, 0), null);
  const collision = createCityCollision(city({ roads: [road('tunnel', [[0, 0], [10, 10]], { tunnel: true })] }));
  assert.equal(collision.nearestRoad(0, 0), null);
});
