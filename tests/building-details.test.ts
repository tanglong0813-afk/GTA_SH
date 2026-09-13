import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { buildDetailGeometry } from '../src/city/detail-geometry.ts';
import { createBuildingDetails } from '../src/city/building-details.ts';
import type { BuildingDetailPlan, DetailFacade } from '../src/city/building-detail-types.ts';

const facade = (patch: Partial<DetailFacade> = {}): DetailFacade => ({ id: 'face/1', buildingId: 'building/1', style: 'masonry',
  a: [-524, 700], b: [-500, 700], normal: [0, -1], minY: .12, maxY: 20, roofY: 20.2, columns: 6, rows: 4, signIndex: 0, ...patch });
function plan(facades = [facade()]): BuildingDetailPlan {
  return { facades, buildingIds: [...new Set(facades.map(face => face.buildingId))], windowCount: facades.reduce((count, face) => count + face.rows * face.columns, 0), focus: null };
}

test('architectural batches add extruded frames and cornices while preserving source edge and height limits', () => {
  const source = plan(), before = structuredClone(source), result = buildDetailGeometry(source, () => true);
  assert.equal(result.facades, 1); assert.equal(result.windows, 24); assert.ok(result.signs >= 1);
  assert.ok(result.triangles > 24 * 30, 'real frames and ledges require solid geometry beyond flat window quads');
  const depths = new Set<number>();
  for (const batch of result.batches) {
    assert.equal(Math.abs(batch.x % 512), 0); assert.equal(Math.abs(batch.z % 512), 0);
    assert.equal(batch.normals.length, batch.positions.length);
    assert.equal(batch.colors.length, batch.positions.length / 3 * 4);
    assert.equal(batch.uvs.length, batch.positions.length / 3 * 2);
    assert.ok(batch.indices.every(index => Number.isInteger(index) && index >= 0 && index < batch.positions.length / 3));
    for (let i = 0; i < batch.positions.length; i += 3) {
      const x = batch.positions[i] + batch.x, y = batch.positions[i + 1], z = batch.positions[i + 2] + batch.z;
      const depth = 700 - z;
      assert.ok(x >= -524 - 1e-8 && x <= -500 + 1e-8, `edge overflow at ${x}`);
      assert.ok(y >= .12 - 1e-8 && y <= 20.2 + 1e-8, `height overflow at ${y}`);
      assert.ok(depth >= .039 - 1e-8 && depth <= .701, `facade projection ${depth}`);
      if (y <= 3) assert.ok(depth <= .301, 'low detail must not create unmodelled pedestrian obstructions');
      assert.ok(Math.abs(Math.hypot(...batch.normals.slice(i, i + 3)) - 1) < 1e-6);
      depths.add(Math.round(depth * 1000));
    }
  }
  assert.ok(depths.size >= 5, 'skin, glass, frames, cornices and awnings occupy different real depths');
  assert.deepEqual(source, before);
});

test('reversed source edges keep visible glazing normals pointing to the independently supplied outside', () => {
  for (const face of [facade(), facade({ a: [-500, 700], b: [-524, 700] }), facade({ a: [5, 5], b: [5, 29], normal: [1, 0] })]) {
    const result = buildDetailGeometry(plan([face]), () => true);
    const glass = result.batches.filter(batch => ['glass', 'warm', 'cool'].includes(batch.material));
    assert.ok(glass.length > 0);
    for (const batch of glass) for (let i = 0; i < batch.normals.length; i += 3) {
      assert.ok(batch.normals[i] * face.normal[0] + batch.normals[i + 2] * face.normal[1] > .999);
    }
  }
});

test('atlas writing increases left-to-right for an outside viewer on both canonical edge orientations', () => {
  for (const face of [facade(), facade({ normal: [0, 1] }), facade({ a: [-500, 700], b: [-524, 700] })]) {
    const neon = buildDetailGeometry(plan([face]), () => true).batches.find(batch => batch.material === 'neon');
    assert.ok(neon);
    for (let i = 0; i < neon.positions.length; i += 12) {
      const uv = i / 3 * 2, du = neon.uvs[uv + 2] - neon.uvs[uv];
      const dx = neon.positions[i + 3] - neon.positions[i], dz = neon.positions[i + 5] - neon.positions[i + 2];
      const screenRight = dx * -face.normal[1] + dz * face.normal[0];
      assert.ok(du * screenRight > 0, 'Chinese and English labels must not mirror across source winding');
    }
  }
});

test('cornices and pilaster caps leave the readable area of horizontal and vertical signs unobstructed', () => {
  const geometry = buildDetailGeometry(plan(), () => true);
  const neon = geometry.batches.find(batch => batch.material === 'neon')!;
  const body = geometry.batches.find(batch => batch.material === 'body')!;
  for (let i = 0; i < neon.positions.length; i += 12) {
    const uv = i / 3 * 2;
    if (Math.abs(neon.uvs[uv + 1] - neon.uvs[uv + 5]) < .09) continue;
    for (const u of [.1, .5, .9]) for (const v of [.1, .5, .9]) {
      const x = neon.positions[i] + (neon.positions[i + 3] - neon.positions[i]) * u;
      const y = neon.positions[i + 1] + (neon.positions[i + 7] - neon.positions[i + 1]) * v;
      const z = neon.positions[i + 2];
      for (let j = 0; j < body.positions.length; j += 12) {
        if (body.normals[j + 2] > -.99) continue;
        const xs = [0, 3, 6, 9].map(k => body.positions[j + k]), ys = [1, 4, 7, 10].map(k => body.positions[j + k]);
        const covered = x > Math.min(...xs) + 1e-7 && x < Math.max(...xs) - 1e-7 && y > Math.min(...ys) + 1e-7 && y < Math.max(...ys) - 1e-7;
        assert.ok(!covered || body.positions[j + 2] >= z - 1e-7, 'a projecting cornice must not cut through sign glyphs');
      }
    }
  }
});

test('styles retain independent physical detailing and stable geometry across calls', () => {
  const variants = ['masonry', 'glass', 'concrete'].map((style, i) => buildDetailGeometry(plan([facade({ style: style as DetailFacade['style'], signIndex: i })]), () => true));
  assert.ok(variants.every(result => result.windows === 24 && result.triangles > 750));
  assert.equal(new Set(variants.map(result => result.triangles)).size, 3);
  assert.deepEqual(buildDetailGeometry(plan(), () => true), buildDetailGeometry(plan(), () => true));
});

test('glazing samples neutral interior patterns without picking up neon lettering from the shared atlas', () => {
  const batches = buildDetailGeometry(plan(), () => true).batches.filter(batch => ['warm', 'cool', 'glass'].includes(batch.material));
  for (const batch of batches) for (let i = 0; i < batch.uvs.length; i += 2) {
    assert.ok(batch.uvs[i] >= .5 && batch.uvs[i] < 1);
    assert.ok(batch.uvs[i + 1] >= .75 && batch.uvs[i + 1] < .8125);
  }
});

test('soft ground spill is omitted when any tested point enters a blocked footprint', () => {
  const safe = buildDetailGeometry(plan(), () => false);
  assert.ok(safe.batches.some(batch => batch.material === 'spill'));
  const masked = buildDetailGeometry(plan(), (_x, z) => z < 699.8);
  assert.ok(!masked.batches.some(batch => batch.material === 'spill'));
});

test('maximum planner output fits the fixed geometry and mesh budgets', () => {
  const faces = Array.from({ length: 80 }, (_, i) => facade({ id: `face/${i}`, buildingId: `building/${Math.floor(i / 2)}`,
    style: (['masonry', 'glass', 'concrete'] as const)[i % 3], a: [-600 + i % 10 * 40, 520 + Math.floor(i / 10) * 40],
    b: [-564 + i % 10 * 40, 520 + Math.floor(i / 10) * 40], maxY: 24, roofY: 24.2, columns: 9, rows: 5, signIndex: i }));
  const result = buildDetailGeometry(plan(faces), () => false);
  assert.equal(result.windows, 3600); assert.equal(result.facades, 80);
  assert.ok(result.triangles <= 300000); assert.ok(result.batches.length < 160);
});

test('night/day/dusk cycles reuse all resources and only small emissive details enter the glow list', () => {
  const engine = new NullEngine(); engine.getCaps().fragmentDepthSupported = true;
  const scene = new Scene(engine);
  const counts = () => ({ meshes: scene.meshes.length, materials: scene.materials.length, textures: scene.textures.length, lights: scene.lights.length });
  const baseline = counts(), details = createBuildingDetails(scene, plan(), () => false);
  assert.equal(details.stats.windows, 24); assert.ok(details.stats.meshes > 0); assert.ok(details.emissiveMeshes.length > 0);
  assert.ok(details.emissiveMeshes.every(mesh => /warm|cool|neon/.test(mesh.name)));
  assert.ok(details.emissiveMeshes.every(mesh => !/body|spill/.test(mesh.name)));
  assert.ok(scene.materials.every(material => material.useLogarithmicDepth));
  assert.equal(scene.lights.length, 0); assert.ok(scene.textures.length <= 2);
  const created = counts();
  const warm = scene.materials.find(material => material.name === 'architecture-warm');
  assert.ok(warm);
  details.setMode('night'); const night = warm.emissiveColor.r;
  details.setMode('day'); assert.ok(warm.emissiveColor.r < night);
  for (let i = 0; i < 10000; i++) details.setMode((['day', 'dusk', 'night'] as const)[i % 3]);
  assert.deepEqual(counts(), created);
  details.dispose(); details.dispose(); details.setMode('night');
  assert.deepEqual(counts(), baseline);
  scene.dispose(); engine.dispose();
});

test('empty plans allocate no facade or emissive meshes', () => {
  const engine = new NullEngine(); engine.getCaps().fragmentDepthSupported = true;
  const scene = new Scene(engine), details = createBuildingDetails(scene, plan([]), () => false);
  assert.equal(details.stats.facades, 0); assert.equal(details.stats.meshes, 0); assert.deepEqual(details.emissiveMeshes, []);
  details.dispose(); assert.equal(scene.materials.length, 0); assert.equal(scene.textures.length, 0);
  scene.dispose(); engine.dispose();
});
