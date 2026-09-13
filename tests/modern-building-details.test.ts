import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { buildModernDetailGeometry, createModernBuildingDetails } from '../src/city/modern-building-details.ts';
import type { ModernDetailBatch } from '../src/city/modern-building-details.ts';
import type { CityBuilding, CityData, Point2 } from '../src/city/types.ts';
import type { BuildingDetailPlan, DetailFacade } from '../src/city/building-detail-types.ts';

function building(id = 'way/1', x = 0, z = 0, kind = 'office'): CityBuilding {
  const rings: Point2[][] = [[[x, z], [x + 24, z], [x + 24, z + 18], [x, z + 18], [x, z]]];
  return { id, name: '', kind, rings, roof: [[[x, z], [x + 24, z], [x + 24, z + 18]], [[x, z], [x + 24, z + 18], [x, z + 18]]],
    height: 32, minHeight: 0, heightSource: 'osm_height' };
}
function city(buildings = [building()]): CityData {
  return { schemaVersion: 1, meta: { id: 'fixture', name: '', bboxWgs84: [0, 0, 1, 1], originWgs84: [121.49, 31.23], projection: 'EPSG:32651', units: 'metres',
    bounds: { minX: -2000, maxX: 2000, minZ: -2000, maxZ: 2000 }, source: { url: '', sha256: '', snapshot: '', attribution: '', license: '' }, counts: { roads: 0, buildings: buildings.length, water: 0, green: 0 }, heightSources: {}, limitations: [] },
    buildings, roads: [], water: [], green: [], land: [], landmarks: [], spawn: { x: 0, z: -20, yaw: 0, roadId: '' } };
}
function face(source: CityBuilding, patch: Partial<DetailFacade> = {}): DetailFacade {
  return { id: `${source.id}:front`, buildingId: source.id, style: 'concrete', a: [...source.rings[0][0]], b: [...source.rings[0][1]], normal: [0, -1],
    minY: .12, maxY: 26, roofY: source.height, columns: 6, rows: 6, signIndex: 0, ...patch };
}
function plan(facades: DetailFacade[]): BuildingDetailPlan {
  return { facades, buildingIds: [...new Set(facades.map(f => f.buildingId))], windowCount: 0, focus: null };
}
function points(batch: ModernDetailBatch): Array<[number, number, number]> {
  return Array.from({ length: batch.positions.length / 3 }, (_, i) => [batch.positions[i * 3] + batch.x, batch.positions[i * 3 + 1], batch.positions[i * 3 + 2] + batch.z]);
}

test('modern accessories preserve the source backing and add real shallow mounted geometry', () => {
  const data = city(), selected = plan([face(data.buildings[0])]), snapshot = structuredClone(data), result = buildModernDetailGeometry(data, selected);
  assert.equal(result.buildings, 1); assert.equal(result.facades, 1); assert.ok(result.triangles > 40);
  for (const batch of result.batches) {
    assert.equal(Math.abs(batch.x % 512), 0); assert.equal(Math.abs(batch.z % 512), 0);
    assert.equal(batch.normals.length, batch.positions.length); assert.equal(batch.colors.length, batch.positions.length / 3 * 4);
    assert.ok(batch.indices.every(index => Number.isInteger(index) && index >= 0 && index < batch.positions.length / 3));
    const p = points(batch);
    for (let i = 0; i < p.length; i++) {
      const [x, y, z] = p[i]; assert.ok([x, y, z].every(Number.isFinite));
      assert.ok(Math.abs(Math.hypot(...batch.normals.slice(i * 3, i * 3 + 3)) - 1) < 1e-6);
      assert.ok(x >= -.001 && x <= 24.001);
      if (batch.role !== 'roof') { assert.ok(z < 0 && z >= -.901); assert.ok(y >= .12 && y <= 26.001); if (y <= 3) assert.ok(z >= -.251); }
      else assert.ok(y >= 32 && y <= 33.2);
    }
    for (let i = 0; i < p.length; i += 4) {
      if (Math.abs(batch.normals[i * 3 + 1]) > .1) continue;
      const quad = p.slice(i, i + 4), height = Math.max(...quad.map(q => q[1])) - Math.min(...quad.map(q => q[1]));
      const width = Math.max(...quad.map(q => q[0])) - Math.min(...quad.map(q => q[0]));
      assert.ok(height <= 3.6 || width < .5, 'no wall-sized skin may hide the eight-family PBR facade');
    }
  }
  assert.deepEqual(data, snapshot);
});

test('source edge reversal preserves mounting on the supplied outside and rejects invented edges', () => {
  const b = building(), data = city([b]);
  const forward = buildModernDetailGeometry(data, plan([face(b)]));
  const reversed = buildModernDetailGeometry(data, plan([face(b, { a: [24, 0], b: [0, 0] })]));
  assert.equal(forward.triangles, reversed.triangles);
  for (const result of [forward, reversed]) for (const batch of result.batches.filter(b => b.role !== 'roof')) assert.ok(points(batch).every(p => p[2] < 0));
  const back = buildModernDetailGeometry(data, plan([face(b, { id: 'back', a: [24, 18], b: [0, 18], normal: [0, 1] })]));
  assert.equal(back.facades, 1);
  for (const batch of back.batches.filter(b => b.role !== 'roof')) assert.ok(points(batch).every(p => p[2] > 18));
  assert.equal(buildModernDetailGeometry(data, plan([face(b, { a: [2, 2], b: [20, 2] })])).facades, 0);
});

test('ribbon fins stay on whole source bays for a 23m edge in either source and plan direction', () => {
  for (const sourceReversed of [false, true]) for (const planReversed of [false, true]) {
    const b = building();
    b.rings = [[[0, 0], [23, 0], [23, 18], [0, 18], [0, 0]]];
    b.roof = [];
    if (sourceReversed) b.rings[0].reverse();
    const f = face(b, { a: planReversed ? [23, 0] : [0, 0], b: planReversed ? [0, 0] : [23, 0], normal: [0, -1] });
    const result = buildModernDetailGeometry(city([b]), plan([f]));
    const positions: number[] = [];
    for (const batch of result.batches.filter(batch => batch.role === 'metal')) {
      const p = points(batch);
      for (let i = 0; i < p.length; i += 4) {
        const quad = p.slice(i, i + 4), height = Math.max(...quad.map(point => point[1])) - Math.min(...quad.map(point => point[1]));
        if (batch.normals[i * 3 + 2] > -.99 || height < 10) continue;
        const xs = quad.map(point => point[0]);
        positions.push(Number(((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(6)));
      }
    }
    // Ribbon bay width is 4.8 m: the first and fourth source grid lines fit.
    assert.deepEqual(positions.sort((a, b) => a - b), sourceReversed ? [3.8, 18.2] : [4.8, 19.2],
      `sourceReversed=${sourceReversed}, planReversed=${planReversed}`);
  }
});

test('balconies and canopies are omitted when their stand-off footprint reaches another building', () => {
  const b = building(), obstacle = building('way/2', 6, -.65);
  obstacle.rings = [[[6, -.65], [18, -.65], [18, -.35], [6, -.35], [6, -.65]]]; obstacle.roof = [];
  const result = buildModernDetailGeometry(city([b, obstacle]), plan([face(b)]));
  assert.equal(result.facades, 1);
  for (const batch of result.batches.filter(b => b.role !== 'roof')) for (const [x, , z] of points(batch)) {
    assert.ok(!(x > 6 && x < 18 && z > -.65 && z < -.35));
  }
});

test('rooftop units remain supported over the whole footprint, including narrow courtyard holes', () => {
  const b = building(), narrowHole: Point2[] = [[11.8, .7], [12.2, .7], [12.2, 12], [11.8, 12], [11.8, .7]];
  b.rings.push(narrowHole);
  // Source triangles conservatively cover the two wings; courtyard and central strip are absent.
  b.roof = [[[0, 0], [11, 0], [11, 18]], [[0, 0], [11, 18], [0, 18]], [[13, 0], [24, 0], [24, 18]], [[13, 0], [24, 18], [13, 18]]];
  const result = buildModernDetailGeometry(city([b]), plan([face(b)]));
  const roof = result.batches.filter(b => b.role === 'roof');
  assert.ok(roof.length > 0, 'safe side wings can support a restrained unit');
  for (const batch of roof) {
    const p = points(batch);
    for (let i = 0; i < p.length; i += 4) {
      if (batch.normals[i * 3 + 1] < .99) continue;
      for (const u of [0, .25, .5, .75, 1]) for (const v of [0, .25, .5, .75, 1]) {
        const x = p[i][0] + (p[i + 1][0] - p[i][0]) * u + (p[i + 3][0] - p[i][0]) * v;
        const z = p[i][2] + (p[i + 1][2] - p[i][2]) * u + (p[i + 3][2] - p[i][2]) * v;
        assert.ok(x >= 0 && x <= 24 && z >= 0 && z <= 18);
        assert.ok(x <= 11.0001 || x >= 12.9999, 'unit cannot bridge a source roof gap even when its corners clear the courtyard');
      }
    }
  }
  b.roof = [];
  assert.ok(!buildModernDetailGeometry(city([b]), plan([face(b)])).batches.some(batch => batch.role === 'roof'));
});

test('the complete 48-building detail scope remains under the mesh and triangle budgets', () => {
  const buildings = Array.from({ length: 48 }, (_, i) => building(`way/${i + 1}`, -600 + i % 8 * 60, 520 + Math.floor(i / 8) * 50, i % 2 ? 'apartments' : 'office'));
  const faces = buildings.flatMap((b, i) => [face(b), ...(i < 32 ? [face(b, { id: `${b.id}:back`, a: [...b.rings[0][2]], b: [...b.rings[0][3]], normal: [0, 1] })] : [])]);
  const result = buildModernDetailGeometry(city(buildings), plan(faces));
  assert.equal(result.buildings, 48); assert.equal(result.facades, 80);
  assert.ok(result.triangles < 160000); assert.ok(result.batches.length < 100);
});

test('a roof gap narrower than the support sampling step still rejects a bridging unit', () => {
  const b = building();
  b.rings.push([[11.89, .7], [11.91, .7], [11.91, 12], [11.89, 12], [11.89, .7]]);
  b.roof = [[[0, 0], [11.89, 0], [11.89, 18]], [[0, 0], [11.89, 18], [0, 18]], [[11.91, 0], [24, 0], [24, 18]], [[11.91, 0], [24, 18], [11.91, 18]]];
  const roof = buildModernDetailGeometry(city([b]), plan([face(b)])).batches.filter(batch => batch.role === 'roof');
  assert.ok(roof.length > 0);
  for (const batch of roof) {
    const p = points(batch);
    for (let i = 0; i < p.length; i += 4) {
      if (batch.normals[i * 3 + 1] < .99) continue;
      const xs = p.slice(i, i + 4).map(point => point[0]);
      assert.ok(Math.max(...xs) <= 11.890001 || Math.min(...xs) >= 11.909999, 'a continuous rooftop face cannot span an unsupported two-centimetre gap');
    }
  }
});

test('shared PBR accessories have no neon and keep resources stable through all lighting presets', () => {
  const engine = new NullEngine(); engine.getCaps().fragmentDepthSupported = true;
  const scene = new Scene(engine), data = city(), selected = plan([face(data.buildings[0])]);
  // The city look already owns the scene's shared PBR BRDF lookup before details exist.
  const external = new PBRMaterial('external-base-building', scene); external.useLogarithmicDepth = true;
  const counts = () => ({ meshes: scene.meshes.length, materials: scene.materials.length, textures: scene.textures.length, lights: scene.lights.length });
  const baseline = counts(), details = createModernBuildingDetails(scene, data, selected), allocated = counts();
  assert.ok(details.meshes.length > 0); assert.equal(details.stats.signs, 0); assert.equal(details.stats.windows, 0);
  assert.equal(details.stats.meshes, details.meshes.length);
  assert.ok(scene.materials.length - baseline.materials <= 10); assert.equal(scene.textures.length, baseline.textures); assert.equal(scene.lights.length, 0);
  assert.ok(scene.materials.every(material => material instanceof PBRMaterial && material.useLogarithmicDepth && material.emissiveColor.equalsFloats(0, 0, 0)));
  for (let i = 0; i < 10000; i++) details.setMode((['day', 'dusk', 'night'] as const)[i % 3]);
  assert.deepEqual(counts(), allocated);
  assert.ok(scene.materials.every(material => material instanceof PBRMaterial && material.emissiveColor.equalsFloats(0, 0, 0)));
  details.dispose(); details.dispose(); details.setMode('day');
  assert.deepEqual(counts(), baseline); assert.ok(scene.materials.includes(external)); scene.dispose(); engine.dispose();
});

test('display hex colours reach PBR albedo as linear values after exactly one conversion', () => {
  const engine = new NullEngine(); engine.getCaps().fragmentDepthSupported = true;
  const scene = new Scene(engine), data = city(), details = createModernBuildingDetails(scene, data, plan([face(data.buildings[0])]));
  // Independent gamma-2.2 decode matches Babylon's default colour-space contract.
  for (const [role, displayRGB] of [['metal', [190, 199, 200]], ['glass', [87, 122, 132]]] as const) {
    const material = scene.getMaterialByName(`modern-detail-${role}`);
    assert.ok(material instanceof PBRMaterial);
    const linear = material.albedoColor.asArray();
    displayRGB.forEach((component, i) => assert.ok(Math.abs(linear[i] - Math.pow(component / 255, 2.2)) < 1e-7,
      `${role} channel ${i} must decode its display colour once, without passing encoded or twice-decoded values to PBR`));
  }
  details.dispose(); scene.dispose(); engine.dispose();
});

test('missing source buildings and empty plans allocate nothing', () => {
  const b = building();
  assert.equal(buildModernDetailGeometry(city([]), plan([face(b)])).facades, 0);
  const engine = new NullEngine(), scene = new Scene(engine), details = createModernBuildingDetails(scene, city(), plan([]));
  assert.deepEqual(details.meshes, []); assert.equal(scene.materials.length, 0); details.dispose(); scene.dispose(); engine.dispose();
});
