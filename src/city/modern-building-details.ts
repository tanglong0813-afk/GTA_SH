import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { CityBuilding, CityData, Point2 } from './types.ts';
import type { BuildingDetailPlan, DetailFacade } from './building-detail-types.ts';
import { classifyFacade, FAMILY_METRICS } from './urban-facades.ts';
import { createCityCollision } from './driving.ts';

export type ModernDetailRole = 'metal' | 'stone' | 'concrete' | 'frame' | 'glass' | 'roof';
export interface ModernDetailBatch {
  key: string; role: ModernDetailRole; x: number; z: number;
  positions: number[]; normals: number[]; indices: number[]; colors: number[];
}
export interface ModernDetailGeometry { batches: ModernDetailBatch[]; buildings: number; facades: number; triangles: number;buildingIds:string[] }
export interface ModernBuildingDetails {
  setMode(mode: 'day' | 'dusk' | 'night'): void;
  dispose(): void;
  readonly stats: { buildings: number; facades: number; windows: number; signs: number; triangles: number; meshes: number };
  readonly meshes: Mesh[];
}
type Point3 = [number, number, number];
type Tint = [number, number, number];
const WHITE: Tint = [1, 1, 1], DARK: Tint = [.34, .38, .4];
const TILE = 512, EPS = 1e-7;
const samePoint = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
const finitePoint = (point: Point2) => point.length === 2 && point.every(Number.isFinite);

function insideRing(point: Point2, ring: readonly Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function insideTriangle(point: Point2, triangle: readonly Point2[]): boolean {
  if (triangle.length !== 3) return false;
  const cross = (a: Point2, b: Point2) => (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
  const values = [cross(triangle[0], triangle[1]), cross(triangle[1], triangle[2]), cross(triangle[2], triangle[0])];
  const area = (triangle[1][0] - triangle[0][0]) * (triangle[2][1] - triangle[0][1]) - (triangle[1][1] - triangle[0][1]) * (triangle[2][0] - triangle[0][0]);
  return Math.abs(area) > EPS && (values.every(value => value >= -EPS) || values.every(value => value <= EPS));
}

function clippedArea(triangle: Point2[], left: number, right: number, near: number, far: number): number {
  let polygon = triangle;
  for (const [axis, boundary, sign] of [[0, left, 1], [0, right, -1], [1, near, 1], [1, far, -1]]) {
    const clipped: Point2[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const aIn = sign * (a[axis] - boundary) >= 0, bIn = sign * (b[axis] - boundary) >= 0;
      if (aIn) clipped.push(a);
      if (aIn !== bIn) {
        const fraction = (boundary - a[axis]) / (b[axis] - a[axis]);
        clipped.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]);
      }
    }
    polygon = clipped;
    if (polygon.length < 3) return 0;
  }
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(area) / 2;
}

/** Confirm this is an actual outer-ring edge; the independent normal is never inferred from canonical a/b. */
function sourceMount(building: CityBuilding, face: DetailFacade): { forward: boolean; length: number } | null {
  const ring = building.rings[0];
  if (!ring || ring.length < 4 || !ring.every(finitePoint) || !samePoint(ring[0], ring.at(-1)!)) return null;
  let area = 0;
  for (let i = 1; i < ring.length; i++) area += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  if (Math.abs(area) < EPS) return null;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i], forward = samePoint(a, face.a) && samePoint(b, face.b);
    if (!forward && !(samePoint(a, face.b) && samePoint(b, face.a))) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / length * Math.sign(area), nz = (a[0] - b[0]) / length * Math.sign(area);
    return length >= 8 && nx * face.normal[0] + nz * face.normal[1] > .99999 ? { forward, length } : null;
  }
  return null;
}

function builder(face: DetailFacade, blocked: (x: number, z: number) => boolean, tileSize=TILE) {
  const length = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
  const tx = (face.b[0] - face.a[0]) / length, tz = (face.b[1] - face.a[1]) / length;
  const [nx, nz] = face.normal;
  const x = Math.floor((face.a[0] + face.b[0]) / 2 / tileSize) * tileSize, z = Math.floor((face.a[1] + face.b[1]) / 2 / tileSize) * tileSize;
  const batches = new Map<ModernDetailRole, ModernDetailBatch>(), clearance = new Map<string, boolean>();
  const world = (u: number, d: number): Point2 => [face.a[0] + tx * u + nx * d, face.a[1] + tz * u + nz * d];
  const quad = (role: ModernDetailRole, points: Point3[], normal: Point3, tint = WHITE) => {
    let batch = batches.get(role);
    if (!batch) { batch = { key: `${x}:${z}:${role}`, role, x, z, positions: [], normals: [], indices: [], colors: [] }; batches.set(role, batch); }
    const n: Point3 = [tx * normal[0] + nx * normal[2], normal[1], tz * normal[0] + nz * normal[2]];
    const vertices: Point3[] = points.map(([u, y, d]) => [face.a[0] + tx * u + nx * d - x, y, face.a[1] + tz * u + nz * d - z]);
    const offset = batch.positions.length / 3;
    for (const vertex of vertices) { batch.positions.push(...vertex); batch.normals.push(...n); batch.colors.push(...tint, 1); }
    const [a, b, c] = vertices, ab = b.map((v, i) => v - a[i]), ac = c.map((v, i) => v - a[i]);
    const outward = (ab[1] * ac[2] - ab[2] * ac[1]) * n[0] + (ab[2] * ac[0] - ab[0] * ac[2]) * n[1] + (ab[0] * ac[1] - ab[1] * ac[0]) * n[2] >= 0;
    for (const index of outward ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) batch.indices.push(offset + index);
  };
  const panel = (role: ModernDetailRole, left: number, bottom: number, right: number, top: number, depth: number, tint = WHITE) => {
    quad(role, [[left, bottom, depth], [right, bottom, depth], [right, top, depth], [left, top, depth]], [0, 0, 1], tint);
  };
  const box = (role: ModernDetailRole, left: number, bottom: number, right: number, top: number, back: number, front: number, tint = WHITE) => {
    if (!(right > left && top > bottom && front > back)) return;
    panel(role, left, bottom, right, top, front, tint);
    quad(role, [[right, bottom, back], [left, bottom, back], [left, top, back], [right, top, back]], [0, 0, -1], tint);
    quad(role, [[left, bottom, back], [left, bottom, front], [left, top, front], [left, top, back]], [-1, 0, 0], tint);
    quad(role, [[right, bottom, front], [right, bottom, back], [right, top, back], [right, top, front]], [1, 0, 0], tint);
    quad(role, [[left, top, front], [right, top, front], [right, top, back], [left, top, back]], [0, 1, 0], tint);
    quad(role, [[left, bottom, back], [right, bottom, back], [right, bottom, front], [left, bottom, front]], [0, -1, 0], tint);
  };
  const safe = (left: number, right: number, projection: number): boolean => {
    if (left < .10 || right > length - .10 || projection > .9) return false;
    const key = `${left}:${right}:${projection}`, previous = clearance.get(key);
    if (previous !== undefined) return previous;
    const steps = Math.ceil((right - left) / .35), bands = Math.ceil(projection / .18);
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= bands; j++) {
      const p = world(left + (right - left) * i / Math.max(1, steps), .025 + (projection - .025) * j / Math.max(1, bands));
      if (blocked(...p)) { clearance.set(key, false); return false; }
    }
    clearance.set(key, true); return true;
  };
  return { batches, length, world, box, panel, safe };
}

function buildFacade(source: CityBuilding, face: DetailFacade, forward: boolean, blocked: (x: number, z: number) => boolean, withRoof: boolean, tileSize=TILE, streetDetail=false) {
  const build = builder(face, blocked, tileSize), { length, box, panel, safe } = build;
  const family = classifyFacade(source), metric = FAMILY_METRICS[family], height = Math.min(face.maxY, source.height - .12);
  const bottom = Math.max(face.minY, source.minHeight + .12), floor = metric.floorHeight;
  const office = family === 'curtain' || family === 'ribbon', residential = family.includes('residential');
  const sourceU = (u: number) => forward ? u : length - u;
  const bayCount = Math.floor(length / metric.bayWidth), floorCount = Math.min(10, Math.floor(height / floor));
  let facadeGeometry = false;
  const mounted = (role: ModernDetailRole, l: number, y: number, r: number, top: number, depth: number) => {
    if (y < bottom || top > height || !safe(l, r, depth)) return;
    box(role, l, y, r, top, .035, depth); facadeGeometry = true;
  };
  if (family === 'curtain') {
    const stride = Math.max(1, Math.ceil(bayCount / 28));
    for (let i = 1; i < bayCount; i += stride) {
      const u = sourceU(i * metric.bayWidth);
      mounted('metal', u - .036, floor, u + .036, height, .22);
    }
  } else if (family === 'ribbon') {
    // Keep both fins on the original facade's bay grid, including a partial end bay.
    const lastBay = Math.max(1, Math.floor((length - .15) / metric.bayWidth));
    for (const sourceEdge of new Set([metric.bayWidth, lastBay * metric.bayWidth])) {
      const u = sourceU(sourceEdge); mounted('metal', u - .046, floor, u + .046, height, .19);
    }
  }
  for (let i = 1; i <= floorCount; i++) {
    const offset = family === 'ribbon' ? .16 : family === 'slab-residential' ? .18 : family === 'balcony-residential' ? .17 : 0;
    const y = (i + offset) * floor;
    if (family === 'warm-residential' && i % 2 === 1 || family === 'industrial' && i !== 1 && i !== floorCount) continue;
    const thickness = family === 'curtain' ? .045 : family === 'stone-mixed' ? .15 : .10;
    const depth = family === 'curtain' ? .12 : family === 'stone-mixed' ? .24 : .20;
    const role: ModernDetailRole = family === 'curtain' ? 'metal' : family === 'stone-mixed' || family === 'brick-lowrise' ? 'stone' : 'concrete';
    mounted(role, .24, y - thickness / 2, length - .24, y + thickness / 2, depth);
  }
  if (family === 'stone-mixed') {
    for (const u of [.32, length - .32]) mounted('stone', u - .09, bottom, u + .09, height, .16);
    mounted('stone', .24, height - .13, length - .24, height, .23);
  } else if (family === 'brick-lowrise' || family === 'industrial') mounted('concrete', .24, height - .12, length - .24, height, .20);

  // A local entrance, never a skin over the source wall or an invented row of glowing shops.
  const entryWidth = Math.min(residential ? 2.8 : office ? 8 : 5.2, length * .28), centre = length / 2;
  const left = centre - entryWidth / 2, right = centre + entryWidth / 2;
  const entryBottom = Math.max(.16, bottom + .04), entryTop = Math.min(3.25, floor - .15, height - .4);
  if (entryTop > entryBottom + 1.4 && safe(left - .08, right + .08, .23)) {
    panel('glass', left, entryBottom, right, entryTop, .065);
    for (const u of [left, centre, right]) box('frame', u - .025, entryBottom, u + .025, entryTop, .066, .145);
    box('frame', left - .025, entryTop - .035, right + .025, entryTop + .025, .066, .145);
    box('frame', left, entryTop - .52, right, entryTop - .478, .066, .14);
    for (const u of [centre - .14, centre + .14]) box('metal', u - .012, entryBottom + .82, u + .012, entryBottom + 1.18, .145, .22);
    facadeGeometry = true;
    const canopyBottom = Math.max(3.45, entryTop + .18);
    if (canopyBottom + .12 <= height && safe(left - .22, right + .22, .85)) {
      box('metal', left - .22, canopyBottom, right + .22, canopyBottom + .10, .04, .85);
      box('frame', left - .22, canopyBottom - .018, right + .22, canopyBottom + .005, .77, .85);
    }
  }

  if (residential && bayCount >= 2 && floorCount >= 2) {
    const levels = family === 'balcony-residential' ? [2, Math.min(5, floorCount - 1)] : [Math.min(3, floorCount - 1)];
    let placed = 0;
    for (const level of [...new Set(levels)]) {
      const u = sourceU((Math.min(bayCount - 1, 1 + placed * 2) + .5) * metric.bayWidth);
      const y = (level + .17) * floor, l = u - .88, r = u + .88;
      if (y < 4 || y + 1.02 > height || !safe(l - .04, r + .04, .68)) continue;
      box('concrete', l - .04, y, r + .04, y + .12, .04, .68);
      box('concrete', l, y + .12, r, y + .44, .59, .65);
      box('frame', l, y + .96, r, y + 1.0, .612, .652);
      for (let i = 0; i <= 4; i++) {
        const post = l + (r - l) * i / 4;
        box('frame', post - .014, y + .40, post + .014, y + .96, .615, .643);
      }
      for (const side of [l, r]) box('frame', side - .017, y + .96, side + .017, y + 1.0, .055, .645);
      facadeGeometry = true; placed++;
    }
  }

  // Streamed street layer adds individually mounted reveals on the same bay
  // grid as the base PBR maps. Shallow components never cover the whole wall.
  if(streetDetail){
    const openings:Record<string,[number,number,number,number]>={
      'warm-residential':[.20,.80,.25,.83],'slab-residential':[.14,.86,.28,.89],
      'balcony-residential':[.13,.87,.34,.90],'stone-mixed':[.25,.75,.20,.81],
      'brick-lowrise':[.18,.73,.30,.82],industrial:[.07,.93,.28,.71],
    };
    const opening=openings[family];
    if(opening)for(let level=1;level<Math.min(5,floorCount);level++)for(let column=0;column<Math.min(bayCount,18);column++){
      const ua=sourceU((column+opening[0])*metric.bayWidth),ub=sourceU((column+opening[1])*metric.bayWidth);
      const l=Math.min(ua,ub),r=Math.max(ua,ub),y=(level+opening[2])*floor,top=(level+opening[3])*floor;
      mounted('stone',l-.07,y-.09,r+.07,y+.01,.16);
      if(family==='stone-mixed'||family==='brick-lowrise'){
        mounted('stone',l-.06,y,l+.01,top+.06,.10);mounted('stone',r-.01,y,r+.06,top+.06,.10);
        mounted('stone',l-.06,top-.01,r+.06,top+.07,.17);
      }
    }
    const commercial=['commercial','retail','hotel','office'].includes(source.kind);
    if(commercial&&source.minHeight<.2&&height>5){
      for(let u=3;u+2.4<length;u+=6){
        const l=u-1.8,r=u+1.8;
        if(l<right+.4&&r>left-.4||!safe(l-.10,r+.10,.20))continue;
        panel('glass',l,.28,r,2.85,.07);
        for(const edge of [l,r])box('frame',edge-.035,.28,edge+.035,2.95,.065,.15);
        box('stone',l-.1,2.95,r+.1,3.34,.035,.20);
        facadeGeometry=true;
      }
    }
  }

  let roofPlaced = false;
  if (withRoof && source.roof.length && source.height >= 8 && source.height <= 150) {
    const roofTriangles = source.roof.filter(triangle => triangle.length === 3 && triangle.every(finitePoint));
    const tx = (face.b[0] - face.a[0]) / length, tz = (face.b[1] - face.a[1]) / length;
    const localRoof = roofTriangles.map(triangle => triangle.map(([x, z]): Point2 => {
      const dx = x - face.a[0], dz = z - face.a[1];
      return [dx * tx + dz * tz, -dx * face.normal[0] - dz * face.normal[1]];
    }));
    const onRoof = (u: number, inward: number): boolean => {
      const p = build.world(u, -inward);
      return insideRing(p, source.rings[0]) && !source.rings.slice(1).some(ring => insideRing(p, ring)) && roofTriangles.some(triangle => insideTriangle(p, triangle));
    };
    // Whole-support sampling catches holes/notches even when all four corners look safe.
    for (const [fraction, inward] of [[.5, 2.3], [.3, 2.3], [.7, 2.3], [.5, 4.5]]) {
      const u = sourceU(length * fraction), halfWidth = .96, halfDepth = .69;
      let clear = true;
      for (let ix = 0; ix <= 10 && clear; ix++) for (let iz = 0; iz <= 8 && clear; iz++) {
        if (!onRoof(u - halfWidth + halfWidth * 2 * ix / 10, inward - halfDepth + halfDepth * 2 * iz / 8)) clear = false;
      }
      if (!clear) continue;
      // Source roof triangles are constrained/non-overlapping. Exact clipped area
      // also rejects a slit smaller than the coarse support sampling interval.
      const covered = localRoof.reduce((sum, triangle) => sum + clippedArea(triangle, u - halfWidth, u + halfWidth, inward - halfDepth, inward + halfDepth), 0);
      if (covered < halfWidth * halfDepth * 4 - 1e-6) continue;
      const roof = source.height, back = -inward - .62, front = -inward + .62;
      box('roof', u - .9, roof + .025, u + .9, roof + .14, back, front);
      box('roof', u - .79, roof + .14, u + .79, roof + .71, back + .08, front - .08);
      box('roof', u - .43, roof + .71, u + .43, roof + .84, back + .26, front - .26, [.64, .69, .7]);
      for (let i = 0; i < 5; i++) box('roof', u - .65, roof + .24 + i * .065, u + .65, roof + .265 + i * .065, front - .079, front - .066, DARK);
      roofPlaced = true; break;
    }
  }
  return { batches: [...build.batches.values()], facadeGeometry, roofPlaced };
}

export interface ModernDetailBudget { tileSize?:number;maxBuildings?:number;maxFacades?:number;maxTriangles?:number;maxMeshes?:number;streetDetail?:boolean }
export function buildModernDetailGeometry(data: CityData, plan: BuildingDetailPlan, budget:ModernDetailBudget={}): ModernDetailGeometry {
  const batches = new Map<string, ModernDetailBatch>(), decorated = new Set<string>(), roofDone = new Set<string>(), facesDone = new Set<string>();
  const sources = new Map(data.buildings.map(building => [building.id, building]));
  const collision = createCityCollision({ ...data, roads: [], buildings: data.buildings.filter(building => building.minHeight < 2) });
  let facades = 0, triangles = 0;
  for (const face of plan.facades) {
    const source = sources.get(face.buildingId);
    if (!source || facesDone.has(face.id) || facades >= (budget.maxFacades??80) || ![...face.a, ...face.b, ...face.normal, face.minY, face.maxY, source.height, source.minHeight].every(Number.isFinite) ||
      source.minHeight >= 2 || source.height < 8 || face.maxY <= face.minY || Math.abs(Math.hypot(...face.normal) - 1) > 1e-6) continue;
    const mount = sourceMount(source, face);
    if (!mount) continue;
    const next = buildFacade(source, face, mount.forward, collision.blocked, !roofDone.has(source.id),budget.tileSize??TILE,budget.streetDetail??false);
    const count = next.batches.reduce((sum, batch) => sum + batch.indices.length / 3, 0);
    const additional = next.batches.filter(batch => !batches.has(batch.key)).length;
    if (!count || triangles + count >= (budget.maxTriangles??160000) || batches.size + additional >= (budget.maxMeshes??100) || !decorated.has(source.id) && decorated.size >= (budget.maxBuildings??48)) continue;
    for (const batch of next.batches) {
      const target = batches.get(batch.key);
      if (!target) { batches.set(batch.key, batch); continue; }
      const offset = target.positions.length / 3;
      for (const value of batch.positions) target.positions.push(value);
      for (const value of batch.normals) target.normals.push(value);
      for (const value of batch.colors) target.colors.push(value);
      for (const value of batch.indices) target.indices.push(value + offset);
    }
    if (next.facadeGeometry) { facades++; facesDone.add(face.id); }
    if (next.roofPlaced) roofDone.add(source.id);
    decorated.add(source.id); triangles += count;
  }
  return { batches: [...batches.values()], buildings: decorated.size, facades, triangles,buildingIds:[...decorated] };
}

export function createModernBuildingDetails(scene: Scene, data: CityData, plan: BuildingDetailPlan): ModernBuildingDetails {
  const geometry = buildModernDetailGeometry(data, plan), meshes: Mesh[] = [];
  const stats = Object.freeze({ buildings: geometry.buildings, facades: geometry.facades, windows: 0, signs: 0, triangles: geometry.triangles, meshes: geometry.batches.length });
  if (!geometry.batches.length) return { setMode() {}, dispose() {}, meshes, stats };
  const material = (role: ModernDetailRole, color: string, metallic: number, roughness: number) => {
    const result = new PBRMaterial(`modern-detail-${role}`, scene);
    // Palette hex values are display colours; PBR albedo uniforms are linear.
    result.albedoColor = Color3.FromHexString(color).toLinearSpace(); result.metallic = metallic; result.roughness = roughness;
    result.useLogarithmicDepth = true; result.backFaceCulling = false;
    return result;
  };
  const materials: Record<ModernDetailRole, PBRMaterial> = {
    metal: material('metal', '#BEC7C8', .64, .3), stone: material('stone', '#D1CCBF', 0, .79),
    concrete: material('concrete', '#D2D7D1', 0, .78), frame: material('frame', '#52646B', .4, .34),
    glass: material('glass', '#577A84', 0, .22), roof: material('roof', '#8B9494', .26, .64),
  };
  for (const batch of geometry.batches) {
    const mesh = new Mesh(`modern-building:${batch.role}:${batch.x}:${batch.z}`, scene), vertex = new VertexData();
    vertex.positions = batch.positions; vertex.normals = batch.normals; vertex.indices = batch.indices; vertex.colors = batch.colors;
    vertex.applyToMesh(mesh, false); mesh.position.set(batch.x, 0, batch.z); mesh.material = materials[batch.role];
    mesh.isPickable = false; mesh.receiveShadows = true; mesh.freezeWorldMatrix();
    mesh.metadata = { modernBuildingDetail: true, role: batch.role };
    meshes.push(mesh);
  }
  let disposed = false, mode: 'day' | 'dusk' | 'night' | null = null;
  const setMode: ModernBuildingDetails['setMode'] = next => {
    if (disposed || mode === next) return;
    mode = next;
    // Existing shared HDRs provide all highlights; accessories never emit their own light.
    materials.glass.environmentIntensity = next === 'day' ? 1 : next === 'dusk' ? .94 : .88;
    materials.metal.environmentIntensity = next === 'night' ? .84 : 1;
  };
  setMode('day');
  return { setMode, stats, meshes, dispose() {
    if (disposed) return; disposed = true;
    for (const mesh of meshes) mesh.dispose();
    for (const owned of Object.values(materials)) owned.dispose();
  } };
}
