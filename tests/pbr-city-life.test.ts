import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { createCharacterMaterialPool, createCharacterVisual } from '../src/city/character-visual.ts';
import { createWalkwayVisual } from '../src/city/walkway-visual.ts';
import type { WalkwayData } from '../src/city/walkway-types.ts';

function setup() {
  const engine = new NullEngine(); engine.getCaps().fragmentDepthSupported = true; engine.getCaps().instancedArrays = true;
  const scene = new Scene(engine), external = new PBRMaterial('existing-city-pbr', scene);
  const counts = () => ({ meshes: scene.meshes.length, materials: scene.materials.length, textures: scene.textures.length,
    geometries: scene.geometries.length, transforms: scene.transformNodes.length });
  return { engine, scene, external, counts };
}

test('characters use dielectric PBR colours without changing geometry or shared-palette ownership', () => {
  const { engine, scene, external, counts } = setup(), baseline = counts();
  const player = createCharacterVisual(scene);
  assert.deepEqual(player.stats, { meshes: 30, triangles: 1368, height: 1.75 });
  assert.equal(scene.materials.length - baseline.materials, 8);
  for (const material of scene.materials.filter(material => material !== external)) {
    assert.ok(material instanceof PBRMaterial, 'the character must receive the current HDR environment');
    assert.equal(material.metallic, 0); assert.ok(material.roughness! >= .7 && material.roughness! <= .9);
    assert.ok(material.useLogarithmicDepth); assert.equal(material.isFrozen, false);
  }
  const skin = scene.getMaterialByName('walker-warm-skin'); assert.ok(skin instanceof PBRMaterial);
  assert.ok(Math.abs(skin.albedoColor.r - Math.pow(200 / 255, 2.2)) < 1e-7);
  const pool = createCharacterMaterialPool(scene); assert.equal(pool.materials.length, 12);
  assert.ok(pool.materials.every(material => material instanceof PBRMaterial));
  const borrower = createCharacterVisual(scene, { id: 'borrower', materials: pool.palettes[1] });
  borrower.dispose(); assert.ok(pool.materials.every(material => scene.materials.includes(material)));
  pool.dispose(); player.dispose(); player.dispose();
  assert.deepEqual(counts(), baseline); assert.ok(scene.materials.includes(external)); scene.dispose(); engine.dispose();
});

test('paving trees and benches use the same pooled geometry and owned albedo texture with PBR', () => {
  const { engine, scene, counts } = setup(), baseline = counts();
  const data: WalkwayData = { schemaVersion: 1,
    meta: { citySourceSha256: '', projection: 'EPSG:32651', originWgs84: [121.49, 31.23], source: { url: '', sha256: '', snapshot: '', attribution: '', license: '' }, counts: { paths: 0, surfaces: 1, props: 2 }, limitations: [] },
    paths: [], routes: [], surfaces: [{ id: 'paving', name: '', rings: [], triangles: [[[-302, 728], [-298, 728], [-302, 732]]] }],
    props: [{ id: 'tree', kind: 'tree', x: -305, z: 728, yaw: 0, source: 'authored', sourceId: 'way/1' },
      { id: 'bench', kind: 'bench', x: -298, z: 730, yaw: .2, source: 'authored', sourceId: 'way/1' }] };
  const visual = createWalkwayVisual(scene, data);
  assert.equal(visual.stats.pavingTriangles, 1); assert.equal(visual.stats.visibleTrees, 1); assert.equal(visual.stats.visibleBenches, 1);
  assert.equal(scene.materials.length - baseline.materials, 6); assert.equal(scene.textures.length - baseline.textures, 1);
  const materials = scene.materials.filter(material => material.name.startsWith('walkway-'));
  assert.ok(materials.every(material => material instanceof PBRMaterial && material.useLogarithmicDepth && !material.isFrozen));
  const stone = scene.getMaterialByName('walkway-stone'), steel = scene.getMaterialByName('walkway-bench-steel');
  assert.ok(stone instanceof PBRMaterial && steel instanceof PBRMaterial);
  assert.equal(stone.roughness, .85); assert.equal(stone.metallic, 0);
  assert.equal(stone.albedoTexture?.name, 'walkway-stone-pattern'); assert.equal(stone.albedoTexture?.gammaSpace, true);
  assert.equal(steel.metallic, .5); assert.equal(steel.roughness, .5);
  const allocated = counts();
  for (let i = 0; i < 1000; i++) visual.update({ x: i % 2 ? -301 : 3000, z: 728 }, i % 3 ? 'day' : 'dusk');
  assert.deepEqual(counts(), allocated); assert.equal(visual.blocked(-305, 728), true);
  visual.dispose(); visual.dispose(); assert.deepEqual(counts(), baseline); scene.dispose(); engine.dispose();
});
