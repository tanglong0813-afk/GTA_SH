import assert from 'node:assert/strict';
import test from 'node:test';
import { clipCameraPosition } from '../src/city/walking-camera.ts';

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} != ${expected}`);

test('a wall 0.5 metres away contracts both camera distance and height without a minimum distance', () => {
  const anchor = Object.freeze({ x: 0, z: 0 });
  const desired = Object.freeze({ x: 0, y: 3.45, z: 4 });
  const eye = clipCameraPosition(anchor, desired, (_x, z) => z >= 0.5);
  close(eye.x, 0); close(eye.z, 0.38); close(eye.y, 1.45 + 2 * 0.38 / 4);
  assert.ok(eye.z <= 0.38);
  assert.deepEqual(desired, { x: 0, y: 3.45, z: 4 });
});

test('detects a thin wall starting 0.15 metres from the anchor', () => {
  const blocked = (_x: number, z: number) => z >= 0.15 && z <= 0.18;
  const eye = clipCameraPosition({ x: 0, z: 0 }, { x: 0, y: 4, z: 5 }, blocked);
  assert.ok(!blocked(eye.x, eye.z));
  close(eye.z, 0.03);
  assert.ok(eye.z <= 0.03 + 1e-12);
});

test('an open ray preserves the complete desired position in an independent object', () => {
  const desired = Object.freeze({ x: 4.7, y: 3.8, z: -8.2 });
  const eye = clipCameraPosition({ x: 2, y: 1.7, z: 3 }, desired, () => false);
  assert.deepEqual(eye, desired);
  assert.notEqual(eye, desired);
});

test('diagonal clipping measures the safety gap along the horizontal ray and uses the explicit anchor height', () => {
  const eye = clipCameraPosition({ x: 2, y: 2, z: 3 }, { x: -2, y: 6, z: -1 }, x => x <= 1.5);
  const coordinateGap = 0.12 / Math.sqrt(2);
  close(eye.x, 1.5 + coordinateGap); close(eye.z, 2.5 + coordinateGap);
  close(eye.y, 2 + (2 - eye.x));
  assert.ok(eye.x >= 1.5 + coordinateGap);
});

test('reclips a smoothed midpoint inside a concave obstacle even when both original eyes were clear', () => {
  const blocked = (x: number, z: number) => x >= 0.45 && x <= 1.5 && z >= 0.45 && z <= 1.5;
  assert.ok(!blocked(2, 0) && !blocked(0, 2));
  const smoothed = { x: 1, y: 3, z: 1 };
  assert.ok(blocked(smoothed.x, smoothed.z));
  const eye = clipCameraPosition({ x: 0, z: 0 }, smoothed, blocked);
  assert.ok(!blocked(eye.x, eye.z));
  close(eye.x, 0.45 - 0.12 / Math.sqrt(2)); close(eye.z, eye.x);
  close(eye.y, 1.45 + (3 - 1.45) * eye.x);
});

test('an obstacle within the safety gap permits zero horizontal distance', () => {
  const eye = clipCameraPosition({ x: 0, y: 1.6, z: 0 }, { x: 3, y: 4, z: 0 }, x => x >= 0.08);
  assert.deepEqual(eye, { x: 0, y: 1.6, z: 0 });
});

test('checks the final short ray segment and preserves a clear vertical-only desired eye', () => {
  const clipped = clipCameraPosition({ x: 0, z: 0 }, { x: 0, y: 2, z: 0.035 }, (_x, z) => z >= 0.03);
  assert.deepEqual(clipped, { x: 0, y: 1.45, z: 0 });
  const vertical = clipCameraPosition({ x: 3, z: 4 }, { x: 3, y: 3, z: 4 }, () => false);
  assert.deepEqual(vertical, { x: 3, y: 3, z: 4 });
});

test('a blocked anchor fails closed at the anchor eye', () => {
  assert.deepEqual(clipCameraPosition({ x: 1, y: 1.8, z: 2 }, { x: 3, y: 4, z: 5 }, () => true),
    { x: 1, y: 1.8, z: 2 });
});

// Babylon Vector3 exposes coordinates as prototype accessors, not own properties.
class AccessorPosition {
  private readonly coordinates: [number, number, number];
  constructor(x: number, y: number, z: number) { this.coordinates = [x, y, z]; }
  get x(): number { return this.coordinates[0]; }
  get y(): number { return this.coordinates[1]; }
  get z(): number { return this.coordinates[2]; }
}

test('an open ray copies prototype coordinate getters into plain finite coordinates', () => {
  const desired = new AccessorPosition(4, 3.5, -6);
  const eye = clipCameraPosition({ x: 0, z: 0 }, desired, () => false);
  assert.deepEqual(eye, { x: 4, y: 3.5, z: -6 });
  assert.ok(Number.isFinite(eye.x) && Number.isFinite(eye.y) && Number.isFinite(eye.z));
});

test('a vertical-only ray copies prototype coordinate getters into plain finite coordinates', () => {
  const desired = new AccessorPosition(3, 4, 2);
  const eye = clipCameraPosition({ x: 3, z: 2 }, desired, () => false);
  assert.deepEqual(eye, { x: 3, y: 4, z: 2 });
  assert.ok(Number.isFinite(eye.x) && Number.isFinite(eye.y) && Number.isFinite(eye.z));
});
