import assert from 'node:assert/strict';
import test from 'node:test';
import { createWalkwayPropCollision, selectVisibleWalkwayProps } from '../src/city/walkway-props.ts';
import type { WalkwayProp } from '../src/city/walkway-types.ts';

function prop(id: string, kind: 'tree' | 'bench', x: number, z = 0, yaw = 0): WalkwayProp {
  return { id, kind, x, z, yaw, source: 'authored', sourceId: 'way/1' };
}

test('tree trunks block a half-metre disk including negative spatial cell boundaries', () => {
  const blocked = createWalkwayPropCollision([prop('tree', 'tree', -8, -8)]);
  for (const [x, z] of [[-8, -8], [-7.5, -8], [-8.3, -8.3], [-8, -8.5]]) assert.equal(blocked(x, z), true);
  for (const [x, z] of [[-7.49, -8], [-8.4, -8.4], [0, 0]]) assert.equal(blocked(x, z), false);
});

test('bench footprint follows Babylon yaw with a one-metre half-width and .45m half-depth', () => {
  const blocked = createWalkwayPropCollision([prop('seat', 'bench', 0), prop('turned-seat', 'bench', 10, 0, Math.PI / 2)]);
  assert.equal(blocked(.99, .44), true);
  assert.equal(blocked(1.01, 0), false);
  assert.equal(blocked(0, .46), false);
  assert.equal(blocked(10.44, .99), true);
  assert.equal(blocked(10.46, 0), false);
  assert.equal(blocked(10, 1.01), false);
  const diagonal = createWalkwayPropCollision([prop('diagonal', 'bench', 0, 0, Math.PI / 4)]);
  assert.equal(diagonal(.9 / Math.sqrt(2), -.9 / Math.sqrt(2)), true);
  assert.equal(diagonal(.6 / Math.sqrt(2), .6 / Math.sqrt(2)), false);
});

test('visibility chooses the nearest 64 trees and 40 benches within 250 metres', () => {
  const sites = [
    ...Array.from({ length: 80 }, (_, i) => prop(`tree/${i}`, 'tree', 79 - i)),
    ...Array.from({ length: 60 }, (_, i) => prop(`bench/${i}`, 'bench', 59 - i)),
    prop('far-tree', 'tree', 251), prop('far-bench', 'bench', 251),
  ];
  const source = structuredClone(sites);
  const trees = selectVisibleWalkwayProps(sites, { x: 0, z: 0 }, 'tree');
  const benches = selectVisibleWalkwayProps(sites, { x: 0, z: 0 }, 'bench');
  assert.equal(trees.length, 64);
  assert.equal(benches.length, 40);
  assert.equal(trees[0].x, 0);
  assert.equal(trees[63].x, 63);
  assert.equal(benches[39].x, 39);
  assert.deepEqual(sites, source);
  assert.deepEqual(selectVisibleWalkwayProps(sites, { x: 1000, z: 0 }, 'tree'), []);
});

test('visibility ties are stable across input order and the 250-metre edge is included', () => {
  const sites = [prop('b', 'tree', -1), prop('a', 'tree', 1), prop('edge', 'tree', 250), prop('outside', 'tree', 250.01)];
  assert.deepEqual(selectVisibleWalkwayProps(sites, { x: 0, z: 0 }, 'tree').map(p => p.id), ['a', 'b', 'edge']);
  assert.deepEqual(selectVisibleWalkwayProps(sites.reverse(), { x: 0, z: 0 }, 'tree').map(p => p.id), ['a', 'b', 'edge']);
});

test('all prop collisions persist when the rendering budget or distance hides a site', () => {
  const sites = Array.from({ length: 100 }, (_, i) => prop(`tree/${i}`, 'tree', i * 10));
  const blocked = createWalkwayPropCollision(sites);
  assert.equal(selectVisibleWalkwayProps(sites, { x: 0, z: 0 }, 'tree').some(p => p.id === 'tree/99'), false);
  assert.equal(blocked(990, 0), true);
  selectVisibleWalkwayProps(sites, { x: -1000, z: -1000 }, 'tree');
  assert.equal(blocked(0, 0), true);
  assert.equal(blocked(990, 0), true);
});

test('non-finite focus and malformed sites cannot poison visibility or collision', () => {
  const sites = [prop('valid', 'tree', 0), prop('nan', 'tree', NaN), prop('bad-yaw', 'bench', 0, 0, Infinity)];
  assert.deepEqual(selectVisibleWalkwayProps(sites, { x: NaN, z: 0 }, 'tree'), []);
  assert.deepEqual(selectVisibleWalkwayProps(sites, { x: 0, z: Infinity }, 'bench'), []);
  assert.deepEqual(selectVisibleWalkwayProps(sites, { x: 0, z: 0 }, 'tree').map(p => p.id), ['valid']);
  assert.deepEqual(selectVisibleWalkwayProps(sites, { x: 0, z: 0 }, 'bench'), []);
  const blocked = createWalkwayPropCollision(sites);
  assert.equal(blocked(NaN, 0), false);
  assert.equal(blocked(0, Infinity), false);
  assert.equal(blocked(0, 0), true);
});

test('an elevated actor clears a bench while low foot positions still collide', () => {
  const blocked=createWalkwayPropCollision([prop('seat','bench',0)]);
  assert.equal(blocked(0,0),true);
  assert.equal(blocked(0,0,.075),true);
  assert.equal(blocked(0,0,.9),true);
  assert.equal(blocked(0,0,1.2),false);
  assert.equal(blocked(0,0,6.075),false);
});

test('tree collision stops at the rendered crown height and invalid heights do not poison it', () => {
  const blocked=createWalkwayPropCollision([prop('tree','tree',0)]);
  assert.equal(blocked(0,0,6.3),true);
  assert.equal(blocked(0,0,6.5),false);
  assert.equal(blocked(0,0,12.075),false);
  assert.equal(blocked(0,0,NaN),false);
});
