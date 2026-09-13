import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderReadiness } from '../src/city/render-readiness.ts';
import type { RenderObservation } from '../src/city/render-readiness.ts';

const frame = (patch: Partial<RenderObservation> = {}): RenderObservation => ({
  buildingDraws: 0, objectDraws: 0, elapsedMs: 0, contextLost: false, shaderErrors: [], ...patch,
});

test('sky-only frames and separate building/object frames never establish first readiness', () => {
  const monitor = createRenderReadiness();
  for (const observation of [frame(), frame({ elapsedMs: 1000 }), frame({ buildingDraws: 9, elapsedMs: 2000 }), frame({ objectDraws: 20, elapsedMs: 3000 })]) {
    const state = monitor.observe(observation);
    assert.equal(state.ready, false); assert.equal(state.status, 'loading'); assert.ok(state.message.length > 0);
  }
});

test('a main-pass frame containing buildings and other city objects establishes readiness', () => {
  const monitor = createRenderReadiness();
  const observation = frame({ buildingDraws: 1, objectDraws: 1, elapsedMs: 1300 }), before = structuredClone(observation);
  assert.deepEqual(monitor.observe(observation), { ready: true, status: 'ready', message: '' });
  assert.deepEqual(observation, before);
});

test('looking at the sky after a verified city frame keeps readiness beyond the loading deadline', () => {
  const monitor = createRenderReadiness();
  monitor.observe(frame({ buildingDraws: 1, objectDraws: 3, elapsedMs: 400 }));
  assert.equal(monitor.observe(frame({ elapsedMs: 80000 })).ready, true);
  assert.equal(monitor.observe(frame({ elapsedMs: 120000 })).status, 'ready');
});

test('no city draw for more than thirty seconds fails with a useful diagnosis and remains failed', () => {
  const monitor = createRenderReadiness();
  assert.equal(monitor.observe(frame({ elapsedMs: 30000 })).status, 'loading');
  const state = monitor.observe(frame({ elapsedMs: 30001 }));
  assert.equal(state.status, 'failed'); assert.equal(state.ready, false); assert.match(state.message, /30|三十/); assert.match(state.message, /城市|建筑/);
  assert.deepEqual(monitor.observe(frame({ buildingDraws: 1, objectDraws: 1, elapsedMs: 31000 })), state);
});

test('a genuine city frame arriving at the deadline is accepted before timeout is considered', () => {
  const monitor = createRenderReadiness();
  assert.equal(monitor.observe(frame({ buildingDraws: 2, objectDraws: 2, elapsedMs: 30001 })).status, 'ready');
});

test('context loss overrides readiness and restoration must draw both categories again', () => {
  const monitor = createRenderReadiness();
  monitor.observe(frame({ buildingDraws: 2, objectDraws: 3, elapsedMs: 1000 }));
  const lost = monitor.observe(frame({ contextLost: true, buildingDraws: 2, objectDraws: 3, elapsedMs: 100000 }));
  assert.equal(lost.status, 'lost'); assert.equal(lost.ready, false); assert.match(lost.message, /显卡|图形|上下文/);
  assert.equal(monitor.observe(frame({ contextLost: true, elapsedMs: 130000 })).status, 'lost');
  assert.equal(monitor.observe(frame({ elapsedMs: 140000 })).status, 'loading');
  assert.equal(monitor.observe(frame({ buildingDraws: 1, elapsedMs: 141000 })).ready, false);
  assert.equal(monitor.observe(frame({ buildingDraws: 1, objectDraws: 1, elapsedMs: 142000 })).status, 'ready');
});

test('restored contexts receive a fresh deadline instead of using the original startup age', () => {
  const monitor = createRenderReadiness();
  monitor.observe(frame({ contextLost: true, elapsedMs: 90000 }));
  assert.equal(monitor.observe(frame({ elapsedMs: 120000 })).status, 'loading');
  assert.equal(monitor.observe(frame({ elapsedMs: 149999 })).status, 'loading');
  assert.equal(monitor.observe(frame({ elapsedMs: 150001 })).status, 'failed');
});

test('shader failures override real draws and prior readiness and retain the diagnostic', () => {
  for (const readyFirst of [false, true]) {
    const monitor = createRenderReadiness();
    if (readyFirst) monitor.observe(frame({ buildingDraws: 1, objectDraws: 1 }));
    const state = monitor.observe(frame({ buildingDraws: 1, objectDraws: 1, elapsedMs: 500, shaderErrors: ['PBR fragment compile failed: varying vPositionW'] }));
    assert.equal(state.status, 'failed'); assert.equal(state.ready, false); assert.match(state.message, /着色器/); assert.match(state.message, /vPositionW/);
    assert.deepEqual(monitor.observe(frame({ elapsedMs: 600 })), state);
  }
});

test('a context restoration clears prior failure but still needs a fresh successful city draw', () => {
  const monitor = createRenderReadiness();
  monitor.observe(frame({ shaderErrors: ['lost GPU shader'] }));
  assert.equal(monitor.observe(frame({ contextLost: true, shaderErrors: ['lost GPU shader'], elapsedMs: 100 })).status, 'lost');
  assert.equal(monitor.observe(frame({ elapsedMs: 200 })).status, 'loading');
  assert.equal(monitor.observe(frame({ buildingDraws: 1, objectDraws: 1, elapsedMs: 300 })).status, 'ready');
});

test('non-finite or invalid draw counters cannot masquerade as successful rendering', () => {
  for (const invalid of [NaN, Infinity, -1, .5]) {
    const monitor = createRenderReadiness();
    assert.equal(monitor.observe(frame({ buildingDraws: invalid, objectDraws: 1 })).ready, false);
    assert.equal(monitor.observe(frame({ buildingDraws: 1, objectDraws: invalid })).ready, false);
  }
});
