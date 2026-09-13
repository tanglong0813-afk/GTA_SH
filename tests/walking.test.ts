import assert from 'node:assert/strict';
import test from 'node:test';
import { createWalker, stepWalker, isWalkerPositionClear, findVehicleExit, canEnterVehicle, isParkedVehicleBlocking } from '../src/city/walking.ts';

const clear = () => false;
const input = { forward: 1, right: 0, run: false };
const origin = { x: 0, z: 0, yaw: 0 };
const car = { ...origin, speed: 0 };
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('creates independent resting state without mutating its position', () => {
  const position = Object.freeze({ x: 2, z: 4, yaw: 0.7 });
  assert.deepEqual(createWalker(position), { ...position, speed: 0, distance: 0 });
});

test('walking speed and distance follow actual movement in metres', () => {
  const state = Object.freeze(createWalker(origin));
  const next = stepWalker(state, input, 0.1, 0, clear);
  close(next.x, 0); close(next.z, 0.22); close(next.speed, 2.2); close(next.distance, 0.22);
  assert.notEqual(next, state);
  assert.equal(state.distance, 0);
});

test('diagonal running is normalized and heading follows camera yaw', () => {
  const next = stepWalker(createWalker(origin), { forward: 1, right: 1, run: true }, 0.1, Math.PI / 2, clear);
  close(next.x, 0.45 / Math.sqrt(2)); close(next.z, -0.45 / Math.sqrt(2));
  close(next.speed, 4.5); close(next.yaw, 3 * Math.PI / 4); close(next.distance, 0.45);
  const right = stepWalker(createWalker(origin), { forward: 0, right: 1, run: false }, 0.1, 0, clear);
  close(right.x, 0.22); close(right.z, 0);
});

test('no input stops immediately and elapsed time is clamped to 0.1 seconds', () => {
  const moving = { ...createWalker(origin), speed: 4.5, distance: 12 };
  const stopped = stepWalker(moving, { forward: 0, right: 0, run: true }, 0.1, 0, clear);
  assert.deepEqual(stopped, { ...moving, speed: 0 });
  const delayed = stepWalker(moving, input, 30, 0, clear);
  close(delayed.z, 0.22); close(delayed.distance, 12.22);
  for (const dt of [0, -1, NaN, Infinity]) {
    const next = stepWalker(moving, input, dt, 0, clear);
    assert.deepEqual(next, { ...moving, speed: 0 }); assert.notEqual(next, moving);
  }
});

test('clearance samples the centre and the 0.32 metre perimeter', () => {
  assert.equal(isWalkerPositionClear(0, 0, (x, z) => Math.hypot(x, z) < 0.01), false);
  assert.equal(isWalkerPositionClear(0, 0, x => x >= 0.31), false);
  assert.equal(isWalkerPositionClear(0, 0, (_x, z) => z <= -0.31), false);
  assert.equal(isWalkerPositionClear(0, 0, x => x >= 0.33), true);
  assert.equal(isWalkerPositionClear(NaN, 0, clear), false);
});

test('running beside a river retains radius clearance and cannot tunnel after a long frame', () => {
  const river = (_x: number, z: number) => z >= 0.5;
  const next = stepWalker(createWalker(origin), { ...input, run: true }, 10, 0, river);
  assert.ok(next.z > 0 && next.z <= 0.18 + 1e-9);
  assert.equal(isWalkerPositionClear(next.x, next.z, river), true);
  close(next.distance, next.z); close(next.speed, next.distance / 0.1);
  const thinWall = (_x: number, z: number) => z >= 0.5 && z <= 0.515;
  const crossing = stepWalker(createWalker(origin), { ...input, run: true }, 10, 0, thinWall);
  assert.ok(crossing.z <= 0.18 + 1e-9);
});

test('diagonal input slides along walls while only counting actual displacement', () => {
  const state = createWalker({ x: 0.67, z: 0, yaw: 0 });
  const wall = (x: number) => x >= 1;
  const next = stepWalker(state, { forward: 1, right: 1, run: true }, 0.1, 0, wall);
  close(next.x, state.x);
  close(next.z, 0.45 / Math.sqrt(2)); close(next.distance, next.z);
  close(next.speed, next.z / 0.1);
  assert.equal(isWalkerPositionClear(next.x, next.z, wall), true);
  const trapped = stepWalker(state, input, 0.1, 0, () => true);
  assert.deepEqual(trapped, state);
});

test('vehicle exit selects the opposite safe side when one door is blocked', () => {
  const blockedLeft = (x: number) => x < -1;
  const exit = findVehicleExit(car, blockedLeft);
  assert.ok(exit); assert.ok(exit.x > 1);
  assert.equal(isWalkerPositionClear(exit.x, exit.z, blockedLeft), true);
  assert.equal(isWalkerPositionClear(exit.x, exit.z, (x, z) => isParkedVehicleBlocking(x, z, car)), true);
  close(exit.yaw, car.yaw);
});

test('exit can use rear or front and rejects trapped or moving vehicles', () => {
  const exit = findVehicleExit(car, (x, z) => Math.abs(z) < 2.5 && Math.abs(x) > 1);
  assert.ok(exit); assert.ok(Math.abs(exit.z) > 2.5);
  assert.equal(findVehicleExit(car, () => true), null);
  assert.equal(findVehicleExit({ ...car, speed: 0.601 }, clear), null);
  assert.equal(findVehicleExit({ ...car, speed: -0.601 }, clear), null);
  assert.ok(findVehicleExit({ ...car, speed: 0.6 }, clear));
});

test('exit rotates with car orientation and remains outside the parked footprint', () => {
  const rotated = { x: 10, z: -5, yaw: Math.PI / 2, speed: 0 };
  const exit = findVehicleExit(rotated, clear);
  assert.ok(exit); close(exit.x, rotated.x);
  assert.ok(Math.abs(exit.z - rotated.z) > 1.32);
  assert.equal(isWalkerPositionClear(exit.x, exit.z, (x, z) => isParkedVehicleBlocking(x, z, rotated)), true);
});

test('entry requires proximity and a stationary vehicle', () => {
  assert.equal(canEnterVehicle(createWalker({ ...origin, x: 3.4 }), car), true);
  assert.equal(canEnterVehicle(createWalker({ ...origin, x: 3.401 }), car), false);
  assert.equal(canEnterVehicle(createWalker({ ...origin, x: 3, z: 2 }), car), false);
  assert.equal(canEnterVehicle(createWalker(origin), { ...car, speed: -0.61 }), false);
  assert.equal(canEnterVehicle(createWalker(origin), { ...car, speed: 0.6 }), true);
});

test('parked car point footprint is an oriented 1.0 by 2.25 metre half-box', () => {
  assert.equal(isParkedVehicleBlocking(0.99, 2.24, car), true);
  assert.equal(isParkedVehicleBlocking(1.01, 0, car), false);
  assert.equal(isParkedVehicleBlocking(0, 2.26, car), false);
  const turned = { ...car, yaw: Math.PI / 2 };
  assert.equal(isParkedVehicleBlocking(2.24, 0.99, turned), true);
  assert.equal(isParkedVehicleBlocking(0, 1.01, turned), false);
  assert.equal(isParkedVehicleBlocking(2.26, 0, turned), false);
});
