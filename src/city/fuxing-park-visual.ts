import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { ParkData } from './park-types.ts';
import type { CityArea, Point2 } from './types.ts';
import { createWalkwayVisual } from './walkway-visual.ts';

export interface FuxingParkVisual {
  update(focus: { x: number; z: number }, mode: 'day' | 'dusk' | 'night'): void;
  blocked(x: number, z: number, y?:number): boolean;
  dispose(): void;
  readonly stats: { groundTriangles: number; waterTriangles: number; paths: number; trees: number; benches: number; visibleTrees: number; visibleBenches: number; markers: number };
  readonly meshes: Mesh[];
}
type Point3 = [number, number, number];
type Geometry = { positions: number[]; normals: number[]; colors: number[]; uvs: number[]; indices: number[] };
type Tile = Geometry & { x: number; z: number };
type Marker = { x: number; z: number; yaw: number; posts: Point2[]; sourceId: string };
const TILE = 512;
const WHITE: Point3 = [1, 1, 1];
const empty = (): Geometry => ({ positions: [], normals: [], colors: [], uvs: [], indices: [] });
const linear = (hex: string): Point3 => Color3.FromHexString(hex).toLinearSpace().asArray() as Point3;
const GROUND_COLORS = { land: linear('#9A9E81'), grass: linear('#859769'), wood: linear('#6E805B'), garden: linear('#7F8D66') };

function triangleContains(point: Point2, triangle: readonly Point2[]): boolean {
  if (triangle.length !== 3) return false;
  const signs = triangle.map((a, i) => { const b = triangle[(i + 1) % 3]; return (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]); });
  return signs.every(value => value >= -1e-8) || signs.every(value => value <= 1e-8);
}
const inAreas = (x: number, z: number, areas: readonly CityArea[]) => areas.some(area => area.triangles.some(triangle => triangleContains([x, z], triangle)));
function segmentDistance(x: number, z: number, a: Point2, b: Point2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], length = dx * dx + dz * dz;
  const t = length > 1e-12 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / length)) : 0;
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}

function addFace(geometry: Geometry, points: Point3[], normal: Point3, color = WHITE, textured = false): void {
  const offset = geometry.positions.length / 3;
  for (const point of points) { geometry.positions.push(...point); geometry.normals.push(...normal); geometry.colors.push(...color, 1); }
  if (textured) geometry.uvs.push(0, 1, 1, 1, 1, 0, 0, 0);
  else for (let i = 0; i < points.length; i++) geometry.uvs.push(0, 0);
  const [a, b, c] = points, ab = b.map((value, i) => value - a[i]), ac = c.map((value, i) => value - a[i]);
  const cross: Point3 = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
  const reverse = cross.reduce((sum, value, i) => sum + value * normal[i], 0) < 0;
  for (let i = 1; i + 1 < points.length; i++) geometry.indices.push(offset, offset + (reverse ? i + 1 : i), offset + (reverse ? i : i + 1));
}
function addBox(geometry: Geometry, x: number, y: number, z: number, width: number, height: number, depth: number, yaw = 0, color = WHITE): void {
  const w = width / 2, h = height / 2, d = depth / 2, c = Math.cos(yaw), s = Math.sin(yaw);
  const point = ([px, py, pz]: Point3): Point3 => [x + c * px + s * pz, y + py, z - s * px + c * pz];
  const faces: Array<{ p: Point3[]; n: Point3 }> = [
    { p: [[-w, -h, d], [w, -h, d], [w, h, d], [-w, h, d]], n: [0, 0, 1] },
    { p: [[w, -h, -d], [-w, -h, -d], [-w, h, -d], [w, h, -d]], n: [0, 0, -1] },
    { p: [[w, -h, d], [w, -h, -d], [w, h, -d], [w, h, d]], n: [1, 0, 0] },
    { p: [[-w, -h, -d], [-w, -h, d], [-w, h, d], [-w, h, -d]], n: [-1, 0, 0] },
    { p: [[-w, h, d], [w, h, d], [w, h, -d], [-w, h, -d]], n: [0, 1, 0] },
    { p: [[-w, -h, -d], [w, -h, -d], [w, -h, d], [-w, -h, d]], n: [0, -1, 0] },
  ];
  for (const face of faces) addFace(geometry, face.p.map(point), [c * face.n[0] + s * face.n[2], face.n[1], -s * face.n[0] + c * face.n[2]], color);
}

function surfaceTiles(areas: readonly CityArea[], y: number, color: (area: CityArea) => Point3): Map<string, Tile> {
  const tiles = new Map<string, Tile>();
  for (const area of areas) for (const triangle of area.triangles) {
    if (triangle.length !== 3 || triangle.some(point => !point.every(Number.isFinite))) continue;
    const [a, b, c] = triangle, cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(cross) < 1e-10) continue;
    const x = Math.floor((a[0] + b[0] + c[0]) / 3 / TILE) * TILE, z = Math.floor((a[1] + b[1] + c[1]) / 3 / TILE) * TILE, key = `${x}:${z}`;
    let tile = tiles.get(key); if (!tile) { tile = { ...empty(), x, z }; tiles.set(key, tile); }
    addFace(tile, triangle.map(point => [point[0] - x, y, point[1] - z]), [0, 1, 0], color(area));
  }
  return tiles;
}

function markerAtlas(scene: Scene): RawTexture {
  const width = 1024, height = 256;
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (canvas) { canvas.width = width; canvas.height = height; }
  const context = canvas?.getContext('2d');
  let pixels: Uint8Array | Uint8ClampedArray;
  if (context) {
    context.fillStyle = '#314846'; context.fillRect(0, 0, width, height);
    context.strokeStyle = '#A6B4A0'; context.lineWidth = 3; context.strokeRect(20, 20, width - 40, height - 40);
    context.fillStyle = '#F1EDD9'; context.textAlign = 'center'; context.textBaseline = 'middle';
    context.font = '500 96px "Microsoft YaHei", "PingFang SC", sans-serif'; context.fillText('复兴公园', width / 2, 104);
    context.font = '500 40px "Segoe UI", sans-serif'; context.fillText('FUXING PARK', width / 2, 193);
    pixels = context.getImageData(0, 0, width, height).data;
  } else {
    // Headless geometry/resource checks have a blank plate, never fabricated glyphs.
    pixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([49, 72, 70, 255], i);
  }
  const texture = new RawTexture(pixels, width, height, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  texture.name = 'fuxing-park-entrance-label'; texture.gammaSpace = true; texture.hasAlpha = false;
  texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE; texture.anisotropicFilteringLevel = 4;
  return texture;
}

export function createFuxingParkVisual(scene: Scene, data: ParkData): FuxingParkVisual {
  const meshes: Mesh[] = [], ownMeshes: Mesh[] = [], materials: PBRMaterial[] = [];
  const material = (name: string, hex: string, roughness: number) => {
    const result = new PBRMaterial(name, scene); result.albedoColor = Color3.FromHexString(hex).toLinearSpace();
    result.metallic = 0; result.roughness = roughness; result.useLogarithmicDepth = true; result.backFaceCulling = false;
    materials.push(result); return result;
  };
  const makeMesh = (name: string, geometry: Geometry, material: PBRMaterial, x = 0, z = 0) => {
    const mesh = new Mesh(name, scene), vertex = new VertexData();
    vertex.positions = geometry.positions; vertex.normals = geometry.normals; vertex.indices = geometry.indices; vertex.colors = geometry.colors; vertex.uvs = geometry.uvs;
    vertex.applyToMesh(mesh, false); mesh.position.set(x, 0, z); mesh.material = material;
    mesh.isPickable = false; mesh.receiveShadows = true; mesh.freezeWorldMatrix(); mesh.metadata = { fuxingPark: true, authored: /marker|garden/.test(name) };
    meshes.push(mesh); ownMeshes.push(mesh); return mesh;
  };
  const groundMaterial = material('fuxing-park-ground', '#FFFFFF', .94), pondMaterial = material('fuxing-park-water', '#527C78', .18);
  pondMaterial.indexOfRefraction = 1.33;
  let groundTriangles = 0, waterTriangles = 0;
  for (const [key, tile] of surfaceTiles(data.grounds, .032, area => GROUND_COLORS[(area as ParkData['grounds'][number]).kind])) {
    makeMesh(`park-ground:${key}`, tile, groundMaterial, tile.x, tile.z); groundTriangles += tile.indices.length / 3;
  }
  for (const [key, tile] of surfaceTiles(data.water, .045, () => WHITE)) {
    makeMesh(`park-water:${key}`, tile, pondMaterial, tile.x, tile.z); waterTriangles += tile.indices.length / 3;
  }
  const previousMeshes = new Set(scene.meshes);
  const walkway = createWalkwayVisual(scene, data.walkways);
  for (const mesh of scene.meshes) if (mesh instanceof Mesh && !previousMeshes.has(mesh)) { mesh.metadata = { ...mesh.metadata, fuxingPark: true }; mesh.receiveShadows = true; meshes.push(mesh); }
  const dry = (x: number, z: number) => inAreas(x, z, data.grounds) && !inAreas(x, z, data.water) && !inAreas(x, z, data.walkways.surfaces);
  const safeMarkerPoint = (x: number, z: number) => dry(x, z) && !walkway.blocked(x, z) && Math.hypot(x - data.arrival.walkX, z - data.arrival.walkZ) > 1.3 &&
    data.walkways.paths.every(path => path.points.slice(1).every((b, i) => segmentDistance(x, z, path.points[i], b) > path.width / 2 + .7));
  const markers: Marker[] = [];
  for (const point of data.points.filter(point => point.kind === 'entrance' && point.source === 'osm')) {
    if (markers.length >= 4) break;
    let placed = false;
    for (const distance of [2.3, 3.3, 4.2]) {
      for (let i = 0; i < 16 && !placed; i++) {
        const x = point.x + Math.cos(i * Math.PI / 8) * distance, z = point.z + Math.sin(i * Math.PI / 8) * distance;
        if (!safeMarkerPoint(x, z) || markers.some(marker => Math.hypot(x - marker.x, z - marker.z) < 4)) continue;
        const yaw = Math.atan2(point.x - x, point.z - z), c = Math.cos(yaw), s = Math.sin(yaw);
        let clear = true;
        for (const u of [-1, -.5, 0, .5, 1]) for (const d of [-.28, 0, .28]) if (!safeMarkerPoint(x + c * u + s * d, z - s * u + c * d)) clear = false;
        if (!clear) continue;
        const posts: Point2[] = [-.72, .72].map(u => [x + c * u, z - s * u]);
        markers.push({ x, z, yaw, posts, sourceId: point.sourceId }); placed = true;
      }
      if (placed) break;
    }
  }
  let atlas: RawTexture | null = null;
  if (markers.length) {
    const structure = empty(), labels = empty(), x = Math.floor(data.focus.x / TILE) * TILE, z = Math.floor(data.focus.z / TILE) * TILE;
    const frameMaterial = material('fuxing-park-marker-frame', '#54605B', .72), labelMaterial = material('fuxing-park-marker-label', '#FFFFFF', .83);
    atlas = markerAtlas(scene); labelMaterial.albedoTexture = atlas;
    for (const marker of markers) {
      const mx = marker.x - x, mz = marker.z - z, c = Math.cos(marker.yaw), s = Math.sin(marker.yaw);
      for (const post of marker.posts) addBox(structure, post[0] - x, .032 + .53, post[1] - z, .09, 1.06, .09, marker.yaw);
      addBox(structure, mx, 1.13, mz, 1.92, .66, .095, marker.yaw);
      const p = (u: number, y: number, d: number): Point3 => [mx + c * u + s * d, y, mz - s * u + c * d];
      addFace(labels, [p(.91, .83, .051), p(-.91, .83, .051), p(-.91, 1.43, .051), p(.91, 1.43, .051)], [s, 0, c], WHITE, true);
      addFace(labels, [p(-.91, .83, -.051), p(.91, .83, -.051), p(.91, 1.43, -.051), p(-.91, 1.43, -.051)], [-s, 0, -c], WHITE, true);
    }
    makeMesh('park-marker:structure', structure, frameMaterial, x, z); makeMesh('park-marker:labels', labels, labelMaterial, x, z);
  }

  // Restrained authored planting accents stay inside a single supplied garden triangle.
  const accents = empty(), centres: Point2[] = [], gx = Math.floor(data.focus.x / TILE) * TILE, gz = Math.floor(data.focus.z / TILE) * TILE;
  const leaf = linear('#708653'), flowerColors = [linear('#D2B9AA'), linear('#DFD4AD'), linear('#A78994')];
  for (const garden of data.grounds.filter(area => area.kind === 'garden')) for (const triangle of garden.triangles) {
    if (centres.length >= 48 || triangle.length !== 3) continue;
    const x = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3, z = (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3;
    if (!dry(x, z) || walkway.blocked(x, z) || centres.some(point => Math.hypot(x - point[0], z - point[1]) < 3)) continue;
    if (Math.min(...triangle.map((a, i) => segmentDistance(x, z, a, triangle[(i + 1) % 3]))) < .52) continue;
    let perimeterClear = true;
    for (let i = 0; i < 16; i++) {
      const px = x + Math.cos(i * Math.PI / 8) * .5, pz = z + Math.sin(i * Math.PI / 8) * .5;
      if (!dry(px, pz) || walkway.blocked(px, pz)) perimeterClear = false;
    }
    if (!perimeterClear) continue;
    if (markers.some(marker => Math.hypot(x - marker.x, z - marker.z) < 2)) continue;
    centres.push([x, z]);
    for (let cluster = 0; cluster < 7; cluster++) {
      const angle = cluster * Math.PI * 2 / 7, cx = x - gx + Math.cos(angle) * .31, cz = z - gz + Math.sin(angle) * .31;
      for (let side = 0; side < 6; side++) {
        const a = side * Math.PI / 3, b = (side + 1) * Math.PI / 3;
        const normal: Point3 = [Math.cos((a + b) / 2) * .7, .71414284, Math.sin((a + b) / 2) * .7];
        addFace(accents, [[cx, .23, cz], [cx + Math.cos(a) * .16, .058, cz + Math.sin(a) * .16], [cx + Math.cos(b) * .16, .058, cz + Math.sin(b) * .16]], normal, leaf);
        addFace(accents, [[cx, .234, cz], [cx + Math.cos(a) * .06, .234, cz + Math.sin(a) * .06], [cx + Math.cos(b) * .06, .234, cz + Math.sin(b) * .06]], [0, 1, 0], flowerColors[centres.length % 3]);
      }
    }
  }
  if (accents.indices.length) makeMesh('park-garden:authored-planting', accents, groundMaterial, gx, gz);
  let disposed = false;
  const visual: FuxingParkVisual = {
    update(focus, mode) { if (!disposed) walkway.update({ x: focus.x, z: focus.z }, mode === 'night' ? 'dusk' : mode); },
    blocked(x, z, y=0) { return !disposed && Number.isFinite(y) && (walkway.blocked(x, z, y) || (y<=1.46&&markers.some(marker => marker.posts.some(post => Math.hypot(post[0] - x, post[1] - z) <= .16)))); },
    dispose() { if (disposed) return; disposed = true; walkway.dispose(); for (const mesh of ownMeshes) mesh.dispose(); for (const owned of materials) owned.dispose(); atlas?.dispose(); },
    get stats() { const stats = walkway.stats; return { groundTriangles, waterTriangles, paths: stats.paths, trees: stats.treeSites, benches: stats.benchSites,
      visibleTrees: stats.visibleTrees, visibleBenches: stats.visibleBenches, markers: markers.length }; },
    meshes,
  };
  visual.update(data.focus, 'day'); return visual;
}
