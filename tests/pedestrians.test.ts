import test from 'node:test';
import assert from 'node:assert/strict';
import { createPedestrianRoutes, createPedestrians, stepPedestrians, isPedestrianBlocking } from '../src/city/pedestrians.ts';
import type { Pedestrian, PedestrianRoute } from '../src/city/pedestrians.ts';
import type { WalkwayPath } from '../src/city/walkway-types.ts';
import type { Point2 } from '../src/city/types.ts';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { createCharacterVisual, createCharacterMaterialPool } from '../src/city/character-visual.ts';
import { createPedestrianVisual } from '../src/city/pedestrian-visual.ts';

const clear = () => false;
const route = (id = 'route', points: Point2[] = [[0, 0], [0, 60]]): PedestrianRoute => ({
  id, points, length: points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0),
});
const path = (id: string, points: Point2[], sourceId = id): WalkwayPath => ({
  id, sourceId, points, kind: 'footway', name: '', footway: '', surface: 'paving_stones', width: 2.4, widthSource: 'estimate',
});
const person = (patch: Partial<Pedestrian> = {}): Pedestrian => ({
  id: 'person-a', routeId: 'route', x: 0, z: 10, yaw: 0, speed: 0, distance: 0,
  along: 10, direction: 1, waiting: 0, blockedFor: 0, ...patch,
});
const context = { player: null, vehicle: { x: 1000, z: 1000, yaw: 0, speed: 0 }, blocked: clear };

test('ground pedestrians pass below elevated vehicles and players, while ground actors still stop them',()=>{
  const obstacle={x:0,z:10,yaw:0,speed:0,y:12};
  assert(stepPedestrians([person()],[route()],.1,{...context,vehicle:obstacle,player:obstacle})[0].distance>0);
  assert.equal(stepPedestrians([person()],[route()],.1,{...context,vehicle:{...obstacle,y:.075}})[0].distance,0);
  assert.equal(stepPedestrians([person()],[route()],.1,{...context,player:{...obstacle,y:.075}})[0].distance,0);
});

test('routes stay on supplied geometry, trim to 120m and prefer distinct source ways', () => {
  const paths = [path('near-a', [[0, -200], [0, 200]], 'source-a'), path('near-a2', [[1, -200], [1, 200]], 'source-a'),
    ...Array.from({ length: 8 }, (_, i) => path(`b-${i}`, [[i + 2, -200], [i + 2, 200]], `source-b-${i}`))];
  const selected = createPedestrianRoutes(paths, { x: 0, z: 0 }, clear);
  assert.equal(selected.length, 8);
  assert.ok(selected.every(r => r.length <= 120 && r.length >= 12));
  assert.ok(selected.some(r => r.points[0][0] === 0));
  assert.ok(!selected.some(r => r.points[0][0] === 1), 'nearby duplicate source must not crowd out distinct routes');
  assert.deepEqual(selected[0].points, [[0, -60], [0, 60]]);
  assert.deepEqual(createPedestrianRoutes([...paths].reverse(), { x: 0, z: 0 }, clear), selected);
});

test('routes reject short, far, invalid, water-blocked or perimeter-obstructed lines without inventing gaps', () => {
  assert.deepEqual(createPedestrianRoutes([
    path('short', [[0, 0], [0, 11]]), path('far', [[451, 0], [451, 20]]), path('invalid', [[0, 0], [NaN, 20]]),
  ], { x: 0, z: 0 }, clear), []);
  const p = path('ground', [[0, 0], [0, 30]]);
  assert.deepEqual(createPedestrianRoutes([p], { x: 0, z: 0 }, (_x, z) => z >= 14.9 && z <= 15.1), []);
  assert.deepEqual(createPedestrianRoutes([p], { x: 0, z: 0 }, x => x >= 0.39), []);
  assert.deepEqual(createPedestrianRoutes([p], { x: NaN, z: 0 }, clear), []);
});

test('initial people are deterministic, finite and at least two metres apart on valid routes', () => {
  const routes = Array.from({ length: 12 }, (_, i) => route(`route-${i}`));
  const people = createPedestrians(routes, clear);
  assert.ok(people.length > 0 && people.length <= 8);
  assert.deepEqual(createPedestrians(routes, clear), people);
  for (const [i, p] of people.entries()) {
    assert.equal(p.x, 0); assert.equal(p.speed, 0); assert.ok(Number.isFinite(p.yaw));
    assert.ok(p.along >= 0 && p.along <= 60);
    for (const q of people.slice(0, i)) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 2);
  }
  assert.deepEqual(createPedestrians(routes, () => true), []);
});

test('movement is immutable, speed is 1..1.3m/s and long/invalid dt cannot gain distance', () => {
  const initial = person();
  const [next] = stepPedestrians([initial], [route()], 0.1, context);
  assert.notStrictEqual(next, initial);
  assert.equal(initial.z, 10);
  assert.ok(next.speed >= 1 && next.speed <= 1.300001);
  assert.ok(next.z >= 10.1 && next.z <= 10.130001);
  assert.ok(Math.abs(next.distance - (next.z - initial.z)) < 1e-9);
  assert.deepEqual(stepPedestrians([initial], [route()], 12, context), [next]);
  for (const dt of [0, -1, NaN, Infinity]) assert.deepEqual(stepPedestrians([initial], [route()], dt, context), [initial]);
});

test('arc-length movement follows a right-angle corner rather than jumping across it', () => {
  const corner = route('route', [[0, 0], [0, 10], [20, 10]]);
  const initial = person({ z: 9.96, along: 9.96 });
  const [next] = stepPedestrians([initial], [corner], 0.1, context);
  assert.equal(next.z, 10);
  assert.ok(next.x > 0 && next.x < 0.1);
  assert.ok(Math.abs(next.distance - (0.04 + next.x)) < 1e-8);
  assert.ok(Math.abs(next.yaw - Math.PI / 2) < 1e-9);
});

test('endpoints pause then reverse on the same source route without teleporting', () => {
  const r = route('route', [[0, 0], [0, 20]]);
  const [end] = stepPedestrians([person({ z: 19.96, along: 19.96 })], [r], 0.1, context);
  assert.equal(end.z, 20); assert.equal(end.direction, -1); assert.ok(end.waiting >= 0.9);
  assert.ok(Math.abs(end.distance - 0.04) < 1e-8);
  let current = end;
  for (let i = 0; i < 9; i++) {
    [current] = stepPedestrians([current], [r], 0.1, context);
    assert.equal(current.z, 20); assert.equal(current.speed, 0);
  }
  for (let i = 0; i < 4; i++) [current] = stepPedestrians([current], [r], 0.1, context);
  assert.ok(current.z < 20 && current.z > 19.5);
});

test('pedestrians wait for the player and resume when the player leaves', () => {
  const initial = person();
  const [waiting] = stepPedestrians([initial], [route()], 0.1, { ...context, player: { x: 0, z: 11 } });
  assert.equal(waiting.z, initial.z); assert.equal(waiting.speed, 0); assert.ok(waiting.blockedFor > 0);
  const [next] = stepPedestrians([waiting], [route()], 0.1, context);
  assert.ok(next.z > waiting.z);
});

test('a player already within the safety radius pauses a person even when the next step would move away', () => {
  const [next] = stepPedestrians([person()], [route()], .1, { ...context, player: { x: 0, z: 8.61 } });
  assert.equal(next.z, 10);
  assert.equal(next.speed, 0);
});

test('oriented parked vehicles and approaching vehicles create a safe waiting area', () => {
  for (const vehicle of [
    { x: 0, z: 12.8, yaw: 0, speed: 0 },
    { x: 2.8, z: 10, yaw: Math.PI / 2, speed: 0 },
    { x: 0, z: 0, yaw: 0, speed: 20 },
  ]) assert.equal(stepPedestrians([person()], [route()], 0.1, { ...context, vehicle })[0].z, 10);
  assert.ok(stepPedestrians([person()], [route()], 0.1, { ...context, vehicle: { x: 2.8, z: 10, yaw: 0, speed: 0 } })[0].z > 10);
});

test('short swept steps and body clearance prevent entering a thin obstacle', () => {
  const [stopped] = stepPedestrians([person()], [route()], 10, { ...context, blocked: (_x, z) => z >= 10.45 && z <= 10.5 });
  assert.ok(stopped.z <= 10.050001);
  assert.ok(stopped.distance <= 0.050001);
  assert.equal(stopped.x, 0);
});

test('sustained blockage reverses direction and retreats on the route', () => {
  let current = person();
  const blocked = (_x: number, z: number) => z >= 10.41;
  for (let i = 0; i < 35; i++) [current] = stepPedestrians([current], [route()], 0.1, { ...context, blocked });
  assert.equal(current.direction, -1); assert.equal(current.x, 0); assert.ok(current.z < 10);
});

test('head-on people never overlap and resolve consistently regardless of input ordering', () => {
  let people = [person({ id: 'a', z: 10, along: 10 }), person({ id: 'b', z: 12, along: 12, direction: -1, yaw: Math.PI })];
  const initial = structuredClone(people);
  const sorted = (p: Pedestrian[]) => [...p].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(sorted(stepPedestrians(people, [route()], 0.1, context)), sorted(stepPedestrians([...people].reverse(), [route()], 0.1, context)));
  for (let i = 0; i < 100; i++) {
    people = stepPedestrians(people, [route()], 0.1, context);
    assert.ok(Math.hypot(people[0].x - people[1].x, people[0].z - people[1].z) >= 1.2 - 1e-8);
  }
  assert.notDeepEqual(people, initial);
});

test('missing routes or inconsistent arc positions never snap a person to another location', () => {
  const initial = person({ x: 40 });
  assert.equal(stepPedestrians([initial], [route()], 0.1, context)[0].x, 40);
  assert.deepEqual(stepPedestrians([person()], [], 0.1, context), [person()]);
});

test('pedestrian collision uses finite centres and the requested radius boundary', () => {
  const people = [person()];
  assert.equal(isPedestrianBlocking(people, 0.5, 10), true);
  assert.equal(isPedestrianBlocking(people, 0.501, 10), false);
  assert.equal(isPedestrianBlocking(people, 2.8, 10, 2.8), true);
  assert.equal(isPedestrianBlocking(people, NaN, 10), false);
  assert.equal(isPedestrianBlocking(people, 0, 10, -1), false);
});

const resourceCounts = (scene: Scene) => ({ meshes: scene.meshes.length, materials: scene.materials.length,
  transforms: scene.transformNodes.length, geometries: scene.geometries.length });
const nullEngine = () => {
  const engine = new NullEngine();
  // These tests inspect ownership and transforms; WebGL depth rendering is verified in the browser.
  engine.getCaps().fragmentDepthSupported = true;
  return engine;
};

test('legacy no-option player retains its original dimensions and owned material cleanup', () => {
  const engine = nullEngine(); const scene = new Scene(engine);
  const baseline = resourceCounts(scene);
  const player = createCharacterVisual(scene);
  assert.deepEqual(player.stats, { meshes: 30, triangles: 1368, height: 1.75 });
  assert.equal(scene.materials.length - baseline.materials, 8);
  player.dispose(); player.dispose();
  assert.deepEqual(resourceCounts(scene), baseline);
  scene.dispose(); engine.dispose();
});

test('three character palettes share twelve materials and borrowers never dispose them', () => {
  const engine = nullEngine(); const scene = new Scene(engine);
  const baseline = resourceCounts(scene);
  const pool = createCharacterMaterialPool(scene);
  assert.equal(pool.palettes.length, 3); assert.equal(pool.materials.length, 12);
  assert.equal(new Set(pool.palettes.map(p => p.shirt)).size, 3);
  const characters = pool.palettes.map((materials, i) => createCharacterVisual(scene, { id: `borrower-${i}`, materials }));
  assert.equal(scene.materials.length - baseline.materials, 12);
  characters[0].dispose();
  assert.ok(pool.materials.every(material => scene.materials.includes(material)));
  characters[1].update(.02, 1.2, 1 / 60);
  for (const character of characters) character.dispose();
  pool.dispose(); pool.dispose();
  assert.deepEqual(resourceCounts(scene), baseline);
  scene.dispose(); engine.dispose();
});

test('the eight visual slots use actor IDs, accept getter coordinates and hide omitted actors', () => {
  const engine = nullEngine(); const scene = new Scene(engine);
  const routes = [route()];
  const a = person({ id: 'getter-a', z: 10, along: 10 });
  const b = person({ id: 'getter-b', x: 3, z: 15, along: 15 });
  const visual = createPedestrianVisual(scene, routes, [a, b]);
  assert.equal(visual.stats.capacity, 8); assert.equal(visual.stats.meshes, 240);
  assert.equal(visual.stats.triangles, 10944); assert.equal(visual.stats.materials, 12);
  const getterActor = Object.assign(new Vector3(6, 0, 15), {
    id: b.id, routeId: b.routeId, yaw: 1, speed: 0, distance: 0, along: 15, direction: 1, waiting: 0, blockedFor: 0,
  }) as unknown as Pedestrian;
  visual.update([getterActor, a], .1, new Vector3(0, 0, 10), true);
  assert.equal(visual.stats.visible, 2);
  const root = scene.getTransformNodeByName('ambient-person-1');
  assert.ok(root); assert.deepEqual([root.position.x, root.position.z], [6, 15]);
  visual.update([a], .1, { x: 0, z: 0 }, true);
  assert.equal(visual.stats.visible, 1); assert.equal(root.isEnabled(), false);
  visual.update([a, getterActor], .1, { x: 1000, z: 1000 }, true);
  assert.equal(visual.stats.visible, 0);
  visual.update([a, getterActor], .1, { x: 0, z: 0 }, false);
  assert.equal(visual.stats.visible, 0);
  visual.dispose(); scene.dispose(); engine.dispose();
});

test('ten thousand pooled visual updates, hides and resumes create no resources and dispose completely', () => {
  const engine = nullEngine(); const scene = new Scene(engine);
  const baseline = resourceCounts(scene);
  const routes = Array.from({ length: 8 }, (_, i) => route(`route-${i}`, [[i * 3, 0], [i * 3, 60]]));
  const people = createPedestrians(routes, clear);
  const visual = createPedestrianVisual(scene, routes, people);
  const allocated = resourceCounts(scene);
  assert.equal(visual.stats.capacity, 8);
  for (let i = 0; i < 10000; i++) {
    for (const p of people) { p.distance += .02; p.speed = 1.2; }
    visual.update(i % 11 === 0 ? people.slice(0, 3) : people, 1 / 60, { x: 10, z: 30 }, i % 7 !== 0);
  }
  assert.deepEqual(resourceCounts(scene), allocated);
  assert.ok(Object.isFrozen(visual.stats), 'debug stats are read-only');
  visual.update(people, .1, { x: 10, z: 30 }, true);
  assert.equal(visual.stats.visible, 8);
  visual.dispose(); visual.dispose();
  visual.update(people, .1, { x: 10, z: 30 }, true);
  assert.equal(visual.stats.visible, 0);
  assert.deepEqual(resourceCounts(scene), baseline);
  scene.dispose(); engine.dispose();
});
