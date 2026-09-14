import { Constants } from '@babylonjs/core/Engines/constants.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Point2 } from './types.ts';
import type { WalkwayData, WalkwayProp } from './walkway-types.ts';
import { createWalkwayPropCollision, MAX_VISIBLE_BENCHES, MAX_VISIBLE_TREES, selectVisibleWalkwayProps } from './walkway-props.ts';

export interface WalkwayVisual {
  update(focus: { x: number; z: number }, mode: 'day' | 'dusk'): void;
  blocked(x: number, z: number, y?:number): boolean;
  dispose(): void;
  readonly stats: { paths: number; pavingTriangles: number; treeSites: number; benchSites: number; visibleTrees: number; visibleBenches: number };
  readonly focus: { x: number; z: number } | null;
}

type Geometry = { positions: number[]; normals: number[]; indices: number[]; uvs: number[] };
type PavingTile = Geometry & { x: number; z: number };
const TILE_SIZE = 512;
const GROUND_Y = .085;
const SPAWN = { x: -301.106, z: 728.178 };
const emptyGeometry = (): Geometry => ({ positions: [], normals: [], indices: [], uvs: [] });

function meshFromGeometry(name: string, geometry: Geometry, material: PBRMaterial, scene: Scene): Mesh {
  const mesh = new Mesh(name, scene);
  const vertices = new VertexData();
  vertices.positions = geometry.positions;
  vertices.normals = geometry.normals;
  vertices.indices = geometry.indices;
  if (geometry.uvs.length) vertices.uvs = geometry.uvs;
  vertices.applyToMesh(mesh, false);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  return mesh;
}

/** A one-metre repeating field of staggered 50 cm stone slabs, with 8 mm joints. */
function stoneTexture(scene: Scene): RawTexture {
  const size = 256, pixels = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const row = Math.floor(y / 128), staggered = (x + row * 64) % size;
    const u = staggered % 128, v = y % 128;
    const seam = u < 2 || v < 2;
    const bevel = u < 4 || v < 4 ? 4 : u > 125 || v > 125 ? -3 : 0;
    const slab = (Math.floor(staggered / 128) + row * 3) % 4;
    const grain = (((x * 1973 + y * 9277) ^ (x * y * 17)) & 7) - 3;
    const level = seam ? -37 : slab * 2 + grain + bevel;
    const index = (y * size + x) * 3;
    pixels[index] = 203 + level;
    pixels[index + 1] = 196 + level;
    pixels[index + 2] = 181 + level;
  }
  // RGB unsigned bytes: 256 * 3 = 768 bytes per row, aligned to the default four.
  const texture = new RawTexture(pixels, size, size, Constants.TEXTUREFORMAT_RGB, scene, true, false,
    Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  texture.name = 'walkway-stone-pattern';
  texture.gammaSpace = true;
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

function pavingGeometry(data: WalkwayData): Map<string, PavingTile> {
  const tiles = new Map<string, PavingTile>();
  for (const surface of data.surfaces) for (const triangle of surface.triangles) {
    if (triangle.length !== 3 || triangle.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) continue;
    const [a, b, c] = triangle;
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(cross) < 1e-8) continue;
    const x = Math.floor((a[0] + b[0] + c[0]) / 3 / TILE_SIZE) * TILE_SIZE;
    const z = Math.floor((a[1] + b[1] + c[1]) / 3 / TILE_SIZE) * TILE_SIZE;
    const key = `${x}:${z}`;
    let tile = tiles.get(key);
    if (!tile) { tile = { ...emptyGeometry(), x, z }; tiles.set(key, tile); }
    const offset = tile.positions.length / 3;
    for (const point of cross > 0 ? [a, c, b] : [a, b, c]) {
      tile.positions.push(point[0] - x, GROUND_Y, point[1] - z);
      tile.normals.push(0, 1, 0);
      // World coordinates in metres keep seams continuous across all tile origins.
      tile.uvs.push(point[0], point[1]);
    }
    tile.indices.push(offset, offset + 1, offset + 2);
  }
  return tiles;
}

function addFace(geometry: Geometry, points: Vector3[]): void {
  const offset = geometry.positions.length / 3;
  const normal = Vector3.Cross(points[1].subtract(points[0]), points[2].subtract(points[0])).normalize();
  for (const point of points) {
    geometry.positions.push(point.x, point.y, point.z);
    geometry.normals.push(normal.x, normal.y, normal.z);
  }
  for (let i = 1; i + 1 < points.length; i++) geometry.indices.push(offset, offset + i, offset + i + 1);
}

function addBox(geometry: Geometry, width: number, height: number, depth: number, centre: Vector3, tilt = 0): void {
  const x = width / 2, y = height / 2, z = depth / 2;
  const faces = [
    [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]],
    [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]],
    [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]],
    [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]],
    [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]],
    [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]],
  ];
  const rotation = Matrix.RotationX(tilt);
  for (const face of faces) addFace(geometry, face.map(point => Vector3.TransformCoordinates(Vector3.FromArray(point), rotation).add(centre)));
}

function addBranch(geometry: Geometry, start: Vector3, end: Vector3, bottom: number, top: number): void {
  const axis = end.subtract(start).normalize();
  const across = Vector3.Cross(axis, Math.abs(axis.y) > .9 ? Vector3.Right() : Vector3.Up()).normalize();
  const other = Vector3.Cross(axis, across).normalize();
  const sides = 8;
  const point = (angle: number, radius: number, origin: Vector3) => origin.add(across.scale(Math.cos(angle) * radius)).add(other.scale(Math.sin(angle) * radius));
  for (let i = 0; i < sides; i++) {
    const a = i * Math.PI * 2 / sides, b = (i + 1) * Math.PI * 2 / sides;
    addFace(geometry, [point(a, bottom, start), point(b, bottom, start), point(b, top, end), point(a, top, end)]);
  }
}

/** Overlapping asymmetric leaf masses make an open, branching street-tree crown. */
function addCanopy(geometry: Geometry, centre: Vector3, radius: Vector3, phase: number): void {
  const sides = 10, bands = 6;
  const point = (band: number, side: number): Vector3 => {
    const phi = band * Math.PI / bands, theta = side * Math.PI * 2 / sides + phase;
    const irregular = 1 + .065 * Math.cos(theta * 3 + phi * 2 + phase);
    return new Vector3(centre.x + Math.sin(phi) * Math.cos(theta) * radius.x * irregular,
      centre.y + Math.cos(phi) * radius.y, centre.z + Math.sin(phi) * Math.sin(theta) * radius.z * irregular);
  };
  for (let band = 0; band < bands; band++) for (let side = 0; side < sides; side++) {
    const a = point(band, side), b = point(band, side + 1), c = point(band + 1, side + 1), d = point(band + 1, side);
    if (band > 0) addFace(geometry, [a, b, c]);
    if (band + 1 < bands) addFace(geometry, [a, c, d]);
  }
}

function treeGeometry(): { bark: Geometry; leaves: Geometry; tips: Geometry } {
  const bark = emptyGeometry(), leaves = emptyGeometry(), tips = emptyGeometry();
  addBranch(bark, new Vector3(0, 0, 0), new Vector3(.04, 2.55, -.03), .22, .145);
  addBranch(bark, new Vector3(.04, 2.4, -.03), new Vector3(-.13, 4.45, .1), .15, .065);
  addBranch(bark, new Vector3(.02, 2.35, -.02), new Vector3(-1.05, 4.15, .27), .12, .045);
  addBranch(bark, new Vector3(.02, 2.85, .02), new Vector3(.97, 4.35, .12), .105, .04);
  addBranch(bark, new Vector3(-.02, 3.15, .02), new Vector3(.15, 4.65, -.94), .09, .035);
  addBranch(bark, new Vector3(0, 3.05, 0), new Vector3(.16, 4.36, .93), .09, .035);
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2 + .3;
    addBranch(bark, new Vector3(Math.cos(angle) * .34, .035, Math.sin(angle) * .34), new Vector3(0, .45, 0), .055, .12);
  }
  addCanopy(leaves, new Vector3(-.82, 4.38, .26), new Vector3(1.12, 1.25, 1.05), .2);
  addCanopy(leaves, new Vector3(.85, 4.55, .15), new Vector3(1.1, 1.2, 1.0), .65);
  addCanopy(leaves, new Vector3(.12, 4.59, -.86), new Vector3(1.18, 1.15, 1.01), .95);
  addCanopy(tips, new Vector3(.16, 4.56, .93), new Vector3(1.1, 1.09, .98), .5);
  addCanopy(tips, new Vector3(-.08, 5.1, .03), new Vector3(1.4, 1.23, 1.32), .8);
  return { bark, leaves, tips };
}

function benchGeometry(): { wood: Geometry; steel: Geometry } {
  const wood = emptyGeometry(), steel = emptyGeometry();
  // The slat tops are .46 m above the feet; the back leans away from the seat.
  for (let i = 0; i < 5; i++) addBox(wood, 1.8, .045, .092, new Vector3(0, .4375, -.2 + i * .112));
  for (let i = 0; i < 3; i++) addBox(wood, 1.8, .104, .042, new Vector3(0, .657 + i * .124, -.272 - i * .018), -.14);
  for (const x of [-.64, .64]) {
    addBox(steel, .055, .39, .055, new Vector3(x, .205, .185), -.05);
    addBox(steel, .055, .86, .055, new Vector3(x, .445, -.25), -.1);
    addBox(steel, .065, .045, .57, new Vector3(x, .385, -.02));
    for (const z of [-.207, .195]) addBox(steel, .15, .02, .12, new Vector3(x, .01, z));
    addBox(steel, .045, .2, .045, new Vector3(x, .54, .16));
    addBox(wood, .073, .041, .44, new Vector3(x, .655, -.02));
  }
  addBox(steel, 1.35, .045, .045, new Vector3(0, .23, -.23));
  return { wood, steel };
}

function nearestPathPoint(data: WalkwayData): { x: number; z: number } | null {
  let nearest: { x: number; z: number } | null = null, minimum = Infinity;
  for (const path of data.paths) for (let i = 1; i < path.points.length; i++) {
    const a: Point2 = path.points[i - 1], b: Point2 = path.points[i];
    const dx = b[0] - a[0], dz = b[1] - a[1], lengthSquared = dx * dx + dz * dz;
    if (!Number.isFinite(lengthSquared) || lengthSquared < 1e-12) continue;
    const along = Math.max(0, Math.min(1, ((SPAWN.x - a[0]) * dx + (SPAWN.z - a[1]) * dz) / lengthSquared));
    const x = a[0] + dx * along, z = a[1] + dz * along;
    const distance = (x - SPAWN.x) ** 2 + (z - SPAWN.z) ** 2;
    if (distance < minimum) { minimum = distance; nearest = { x, z }; }
  }
  return nearest;
}

export function createWalkwayVisual(scene: Scene, data: WalkwayData): WalkwayVisual {
  const ownedMeshes: Mesh[] = [], ownedMaterials: PBRMaterial[] = [];
  const material = (name: string, color: string, roughness = .85, metallic = 0) => {
    const result = new PBRMaterial(name, scene);
    result.albedoColor = Color3.FromHexString(color).toLinearSpace();
    result.metallic = metallic; result.roughness = roughness;
    result.backFaceCulling = false;
    result.useLogarithmicDepth = true;
    ownedMaterials.push(result);
    return result;
  };
  const stone = material('walkway-stone', '#FFFFFF');
  const texture = stoneTexture(scene);
  stone.albedoTexture = texture;
  const bark = material('walkway-tree-bark', '#736454', .88);
  const leaves = material('walkway-tree-leaves', '#536F43');
  const tips = material('walkway-tree-tips', '#6B844E');
  const wood = material('walkway-bench-wood', '#A18058', .78);
  const steel = material('walkway-bench-steel', '#3D4946', .5, .5);
  let pavingTriangles = 0;
  for (const [key, tile] of pavingGeometry(data)) {
    const mesh = meshFromGeometry(`walkway-paving:${key}`, tile, stone, scene);
    mesh.position.set(tile.x, 0, tile.z);
    mesh.freezeWorldMatrix();
    ownedMeshes.push(mesh);
    pavingTriangles += tile.indices.length / 3;
  }
  const trees = treeGeometry(), benches = benchGeometry();
  const treeMeshes = [meshFromGeometry('walkway-tree:bark', trees.bark, bark, scene),
    meshFromGeometry('walkway-tree:leaves', trees.leaves, leaves, scene), meshFromGeometry('walkway-tree:tips', trees.tips, tips, scene)];
  const benchMeshes = [meshFromGeometry('walkway-bench:wood', benches.wood, wood, scene), meshFromGeometry('walkway-bench:steel', benches.steel, steel, scene)];
  const treeMatrices = new Float32Array(MAX_VISIBLE_TREES * 16), benchMatrices = new Float32Array(MAX_VISIBLE_BENCHES * 16);
  for (const [meshes, matrices] of [[treeMeshes, treeMatrices], [benchMeshes, benchMatrices]] as const) {
    for (const mesh of meshes) {
      mesh.setEnabled(false);
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
      mesh.thinInstanceCount = 0;
      mesh.freezeWorldMatrix();
      ownedMeshes.push(mesh);
    }
  }
  const blocked = createWalkwayPropCollision(data.props);
  const focus = nearestPathPoint(data);
  const paths = data.paths.length, treeSites = data.props.filter(site => site.kind === 'tree').length;
  const benchSites = data.props.filter(site => site.kind === 'bench').length;
  let visibleTrees: WalkwayProp[] = [], visibleBenches: WalkwayProp[] = [];
  let lastFocus = { x: Infinity, z: Infinity }, disposed = false;

  const updatePool = (sites: WalkwayProp[], previous: WalkwayProp[], meshes: Mesh[], matrices: Float32Array) => {
    if (sites.length === previous.length && sites.every((site, index) => site.id === previous[index].id)) return previous;
    for (let i = 0; i < sites.length; i++) {
      const site = sites[i];
      Matrix.Compose(Vector3.OneReadOnly, Quaternion.RotationYawPitchRoll(site.yaw, 0, 0), new Vector3(site.x, GROUND_Y, site.z)).copyToArray(matrices, i * 16);
    }
    for (const mesh of meshes) {
      mesh.thinInstanceCount = sites.length;
      mesh.setEnabled(sites.length > 0);
      if (sites.length) {
        mesh.thinInstanceBufferUpdated('matrix');
        mesh.thinInstanceRefreshBoundingInfo();
      }
    }
    return sites;
  };
  const visual: WalkwayVisual = {
    update(position, _mode) {
      if (disposed) return;
      // Existing city lights provide day/dusk shading; there are no per-mode resources.
      const x = position.x, z = position.z;
      if (x === lastFocus.x && z === lastFocus.z) return;
      lastFocus = { x, z };
      visibleTrees = updatePool(selectVisibleWalkwayProps(data.props, lastFocus, 'tree'), visibleTrees, treeMeshes, treeMatrices);
      visibleBenches = updatePool(selectVisibleWalkwayProps(data.props, lastFocus, 'bench'), visibleBenches, benchMeshes, benchMatrices);
    },
    blocked: (x, z, y) => !disposed && blocked(x, z, y),
    dispose() {
      if (disposed) return;
      disposed = true;
      visibleTrees = []; visibleBenches = [];
      for (const mesh of ownedMeshes) mesh.dispose();
      for (const owned of ownedMaterials) owned.dispose();
      texture.dispose();
    },
    get stats() { return { paths, pavingTriangles, treeSites, benchSites, visibleTrees: visibleTrees.length, visibleBenches: visibleBenches.length }; },
    focus,
  };
  visual.update(SPAWN, 'day');
  return visual;
}
