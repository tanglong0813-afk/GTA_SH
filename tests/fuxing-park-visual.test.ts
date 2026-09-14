import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { createFuxingParkVisual } from '../src/city/fuxing-park-visual.ts';
import type { ParkData } from '../src/city/park-types.ts';
import type { Point2, CityArea } from '../src/city/types.ts';

const OX = -2446, OZ = -1190;
function rectangle(id: string, x: number, z: number, width: number, depth: number): CityArea {
  const a: Point2 = [OX + x, OZ + z], b: Point2 = [OX + x + width, OZ + z], c: Point2 = [OX + x + width, OZ + z + depth], d: Point2 = [OX + x, OZ + z + depth];
  return { id, name: '', rings: [[a, b, c, d, a]], triangles: [[a, b, c], [a, c, d]] };
}
function fixture(): ParkData {
  const source = { url: '', sha256: 'fixture', snapshot: '', attribution: 'OSM', license: 'ODbL' };
  const path = { id: 'way/2:0', sourceId: 'way/2', name: '', kind: 'footway', footway: '', surface: '', width: 2, widthSource: 'osm' as const,
    points: [[OX - 20, OZ], [OX + 20, OZ]] as Point2[] };
  return { schemaVersion: 1, meta: { id: 'fuxing-park', name: '复兴公园', source, citySourceSha256: 'fixture', projection: 'EPSG:32651', originWgs84: [121.49, 31.23], areaSquareMetres: 1600, limitations: [] },
    boundary: rectangle('way/39961770', -20, -20, 40, 40), focus: { x: OX, z: OZ, radius: 100 },
    arrival: { x: OX - 24, z: OZ, yaw: 0, roadId: 'way/3', walkX: OX - 19, walkZ: OZ }, replacedGreenIds: ['green/1'], replacedWaterIds: [],
    grounds: [{ ...rectangle('grass', -20, -20, 40, 19), kind: 'grass' }, { ...rectangle('garden', -20, 1, 40, 19), kind: 'garden' }],
    water: [rectangle('pond', -5, 5, 10, 8)],
    walkways: { schemaVersion: 1, meta: { citySourceSha256: 'fixture', projection: 'EPSG:32651', originWgs84: [121.49, 31.23], source, counts: { paths: 1, surfaces: 1, props: 2 }, limitations: [] },
      paths: [path], routes: [path], surfaces: [rectangle('paving', -20, -1, 40, 2)], props: [
        { id: 'tree', kind: 'tree', x: OX + 9, z: OZ - 9, yaw: .2, source: 'authored', sourceId: 'way/39961770' },
        { id: 'bench', kind: 'bench', x: OX + 13, z: OZ - 5, yaw: .3, source: 'osm', sourceId: 'node/2' }] },
    points: [{ id: 'entrance', name: '复兴公园入口', kind: 'entrance', x: OX - 20, z: OZ, source: 'osm', sourceId: 'node/3' },
      { id: 'monument', name: '马克思恩格斯像', kind: 'monument', x: OX + 10, z: OZ + 10, source: 'osm', sourceId: 'node/4' }] };
}
function setup() {
  const engine = new NullEngine(); engine.getCaps().fragmentDepthSupported = true; engine.getCaps().instancedArrays = true;
  const scene = new Scene(engine), external = new PBRMaterial('city-base', scene);
  const counts = () => ({ meshes: scene.meshes.length, materials: scene.materials.length, textures: scene.textures.length, geometries: scene.geometries.length });
  return { engine, scene, external, counts };
}

test('ground and pond triangles retain supplied coordinates and distinct elevations without rebuilding a park plane', () => {
  const { engine, scene } = setup(), data = fixture(), original = structuredClone(data), park = createFuxingParkVisual(scene, data);
  assert.equal(park.stats.groundTriangles, 4); assert.equal(park.stats.waterTriangles, 2);
  assert.equal(park.stats.paths, 1); assert.equal(park.stats.trees, 1); assert.equal(park.stats.benches, 1);
  for (const [prefix, sources, height] of [['park-ground:', data.grounds, .032], ['park-water:', data.water, .045]] as const) {
    const expected = new Set(sources.flatMap(area => area.triangles.flat().map(point => point.join(':'))));
    const meshes = park.meshes.filter(mesh => mesh.name.startsWith(prefix)); assert.ok(meshes.length > 0);
    for (const mesh of meshes) {
      const positions = mesh.getVerticesData('position')!;
      for (let i = 0; i < positions.length; i += 3) {
        assert.ok(expected.has(`${positions[i] + mesh.position.x}:${positions[i + 2] + mesh.position.z}`));
        assert.ok(Math.abs(positions[i + 1] - height) < 1e-6);
      }
    }
  }
  assert.deepEqual(data, original); park.dispose(); scene.dispose(); engine.dispose();
});

test('only supplied triangulation is rendered around a pond hole', () => {
  const { engine, scene } = setup(), data = fixture();
  data.grounds = [{ ...rectangle('west-bank', -20, -20, 15, 40), kind: 'grass' }, { ...rectangle('east-bank', 5, -20, 15, 40), kind: 'wood' }];
  data.points = [];
  const park = createFuxingParkVisual(scene, data);
  assert.equal(park.stats.groundTriangles, 4);
  for (const mesh of park.meshes.filter(mesh => mesh.name.startsWith('park-ground:'))) {
    const positions = mesh.getVerticesData('position')!, indices = mesh.getIndices()!;
    for (let i = 0; i < indices.length; i += 3) {
      const x = (positions[indices[i] * 3] + positions[indices[i + 1] * 3] + positions[indices[i + 2] * 3]) / 3 + mesh.position.x;
      assert.ok(x <= OX - 5 || x >= OX + 5, 'the source hole must stay empty');
    }
  }
  park.dispose(); scene.dispose(); engine.dispose();
});

test('entrance markers use at most four mapped entrance sites and never invent a monument model', () => {
  const { engine, scene } = setup(), data = fixture();
  data.points.push(...Array.from({ length: 6 }, (_, i) => ({ id: `entrance/${i}`, kind: 'entrance' as const, name: '', x: OX - 17 + i * 6, z: OZ - 20, source: 'osm' as const, sourceId: `node/${i + 30}` })));
  const park = createFuxingParkVisual(scene, data);
  assert.ok(park.stats.markers > 0 && park.stats.markers <= 4);
  assert.ok(!park.meshes.some(mesh => /monument|statue|marx|engels/i.test(mesh.name)));
  assert.equal(park.blocked(data.arrival.walkX, data.arrival.walkZ), false);
  const markerMeshes = park.meshes.filter(mesh => mesh.name.startsWith('park-marker:')); assert.ok(markerMeshes.length > 0);
  const withOnlyMonument = fixture(); withOnlyMonument.points = withOnlyMonument.points.filter(point => point.kind === 'monument');
  const noMarkers = createFuxingParkVisual(scene, withOnlyMonument); assert.equal(noMarkers.stats.markers, 0);
  noMarkers.dispose(); park.dispose(); scene.dispose(); engine.dispose();
});

test('all source props stay collidable outside render distance and the initial tree pool focuses on the park', () => {
  const { engine, scene } = setup(), data = fixture(), park = createFuxingParkVisual(scene, data);
  assert.equal(park.stats.visibleTrees, 1); assert.equal(park.stats.visibleBenches, 1);
  park.update({ x: 5000, z: 5000 }, 'night');
  assert.equal(park.stats.visibleTrees, 0); assert.equal(park.stats.visibleBenches, 0);
  assert.equal(park.blocked(OX + 9, OZ - 9), true); assert.equal(park.blocked(OX + 13, OZ - 5), true);
  park.update({ get x() { return OX; }, get z() { return OZ; } }, 'dusk'); assert.equal(park.stats.visibleTrees, 1);
  park.dispose(); assert.equal(park.blocked(OX + 9, OZ - 9), false); scene.dispose(); engine.dispose();
});

test('authored flower accents fit wholly inside mapped garden triangles and above the ground', () => {
  const { engine, scene } = setup(), data = fixture();
  data.grounds = [{ ...rectangle('garden-only', -12, 3, 12, 12), kind: 'garden' }];
  // The supplied garden centres are just outside this independent pond mask.
  data.water = [rectangle('pond-edge', -3.9, 6, 3.9, 7)]; data.points = [];
  const park = createFuxingParkVisual(scene, data);
  const accents = park.meshes.filter(mesh => mesh.name.startsWith('park-garden:')); assert.ok(accents.length > 0);
  for (const mesh of accents) {
    const positions = mesh.getVerticesData('position')!;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i] + mesh.position.x, z = positions[i + 2] + mesh.position.z;
      assert.ok(x >= OX - 12 && x <= OX && z >= OZ + 3 && z <= OZ + 15);
      assert.ok(!(x > OX - 3.9 && x < OX && z > OZ + 6 && z < OZ + 13));
      assert.ok(positions[i + 1] > .05 && positions[i + 1] < .3);
    }
  }
  park.dispose(); scene.dispose(); engine.dispose();
});

test('marker posts remain physical obstacles after their associated trees are culled', () => {
  const { engine, scene } = setup(), park = createFuxingParkVisual(scene, fixture());
  const structure = park.meshes.find(mesh => mesh.name === 'park-marker:structure'); assert.ok(structure);
  const positions = structure.getVerticesData('position')!;
  const postVertices = Array.from({ length: 24 }, (_, i) => [positions[i * 3] + structure.position.x, positions[i * 3 + 2] + structure.position.z]);
  const x = postVertices.reduce((sum, point) => sum + point[0], 0) / 24, z = postVertices.reduce((sum, point) => sum + point[1], 0) / 24;
  assert.equal(park.blocked(x, z), true); park.update({ x: 9000, z: 9000 }, 'night'); assert.equal(park.blocked(x, z), true);
  park.dispose(); scene.dispose(); engine.dispose();
});

test('elevated actors clear park benches and entrance boards without removing ground collision', () => {
  const {engine,scene}=setup(),park=createFuxingParkVisual(scene,fixture());
  assert.equal(park.blocked(OX+13,OZ-5,.075),true);
  assert.equal(park.blocked(OX+13,OZ-5,6.075),false);
  const structure=park.meshes.find(mesh=>mesh.name==='park-marker:structure');assert.ok(structure);
  const positions=structure.getVerticesData('position')!;
  let x=0,z=0;for(let i=0;i<24;i++){x+=positions[i*3]+structure.position.x;z+=positions[i*3+2]+structure.position.z;}x/=24;z/=24;
  assert.equal(park.blocked(x,z,.075),true);
  assert.equal(park.blocked(x,z,1.3),true);
  assert.equal(park.blocked(x,z,1.5),false);
  park.update({x:9000,z:9000},'night');assert.equal(park.blocked(x,z,.075),true);assert.equal(park.blocked(x,z,6.075),false);
  park.dispose();scene.dispose();engine.dispose();
});

test('entrance lettering reads left-to-right from either side of the mounted plate', () => {
  const { engine, scene } = setup(), park = createFuxingParkVisual(scene, fixture());
  const labels = park.meshes.find(mesh => mesh.name === 'park-marker:labels'); assert.ok(labels);
  const positions = labels.getVerticesData('position')!, normals = labels.getVerticesData('normal')!, uvs = labels.getVerticesData('uv')!;
  for (let i = 0; i < positions.length; i += 12) {
    const dx = positions[i + 3] - positions[i], dz = positions[i + 5] - positions[i + 2];
    const screenRight = -normals[i + 2] * dx + normals[i] * dz;
    const uv = i / 3 * 2;
    assert.ok(screenRight * (uvs[uv + 2] - uvs[uv]) > 0, 'the name must not be mirrored on either face');
  }
  park.dispose(); scene.dispose(); engine.dispose();
});

test('mode and culling updates keep fixed PBR resources and disposal preserves the city material', () => {
  const { engine, scene, external, counts } = setup(), baseline = counts(), data = fixture();
  const park = createFuxingParkVisual(scene, data), allocated = counts();
  assert.ok(park.meshes.length > 5); assert.ok(park.meshes.every(mesh => scene.meshes.includes(mesh)));
  assert.ok(scene.materials.filter(material => material !== external).every(material => material instanceof PBRMaterial && material.useLogarithmicDepth));
  assert.equal(scene.lights.length, 0);
  const accents = park.meshes.filter(mesh => mesh.name.startsWith('park-garden:')); assert.ok(accents.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0) <= 8000);
  for (let i = 0; i < 10000; i++) park.update({ x: i % 2 ? OX : 5000, z: OZ }, (['day', 'dusk', 'night'] as const)[i % 3]);
  assert.deepEqual(counts(), allocated);
  park.dispose(); park.dispose(); park.update({ x: OX, z: OZ }, 'day');
  assert.deepEqual(counts(), baseline); assert.ok(scene.materials.includes(external)); scene.dispose(); engine.dispose();
});
