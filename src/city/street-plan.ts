import type { CityData, CityRoad, Point2 } from './types.ts';
import type { CityCollision } from './driving.ts';

export type MarkingColor = 'white' | 'yellow';
export interface StreetMarking { roadId: string; a: Point2; b: Point2; width: number; color: MarkingColor; y: number }
export interface LampSite { id: string; roadId: string; x: number; z: number; yaw: number }
export interface StreetPlan { markings: StreetMarking[]; lamps: LampSite[] }

const CORRIDORS = ['中山东一路', '中山东二路', '滨江大道', '陆家嘴环路', '世纪大道'];
export const MAX_VISIBLE_LAMPS = 96;
export const LAMP_VIEW_RADIUS = 600;
const LAMP_EDGE_RADIUS = 0.45;
const LAMP_COLLISION_RADIUS = 0.65;
const LAMP_SPACING = 40;
const LAMP_DEDUP_DISTANCE = 8;
const GRID_SIZE = 64;
type Segment = { road: CityRoad; index: number; ax: number; az: number; ux: number; uz: number; length: number; start: number; half: number; startCorner: number; endCorner: number };

const validPoint = (point: Point2) => Number.isFinite(point[0]) && Number.isFinite(point[1]);
const key = (x: number, z: number) => `${Math.floor(x / GRID_SIZE)},${Math.floor(z / GRID_SIZE)}`;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function segmentsForRoad(road: CityRoad): Segment[] {
  const segments: Segment[] = [];
  let start = 0;
  for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i];
    if (!validPoint(a) || !validPoint(b)) { start = 0; continue; }
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (length < 1e-5) continue;
    segments.push({ road, index: i, ax: a[0], az: a[1], ux: dx / length, uz: dz / length, length, start, half: Math.max(0.75, road.width / 2), startCorner: 0, endCorner: 0 });
    start += length;
  }
  for (let i = 1; i < segments.length; i++) {
    const previous = segments[i - 1], current = segments[i];
    if (current.start === 0 || Math.hypot(previous.ax + previous.ux * previous.length - current.ax, previous.az + previous.uz * previous.length - current.az) > 1e-5) continue;
    const cosine = clamp(previous.ux * current.ux + previous.uz * current.uz, -1, 1);
    if (cosine > 0.999999) continue;
    // Match the base road renderer's maximum 2x-half-width miter. A conservative
    // corner disk prevents lamps occupying the extended ribbon at sharp bends.
    const radius = Math.min(current.half * 2, current.half / Math.max(0.25, Math.sqrt((1 + cosine) / 2)));
    previous.endCorner = radius;
    current.startCorner = radius;
  }
  return segments;
}

function distanceToSegment(segment: Segment, x: number, z: number): number {
  const along = clamp((x - segment.ax) * segment.ux + (z - segment.az) * segment.uz, 0, segment.length);
  return Math.hypot(x - segment.ax - along * segment.ux, z - segment.az - along * segment.uz);
}

/** Surface roads are indexed by their full width, not only their centreline. */
function roadIndex(segments: readonly Segment[]): (x: number, z: number) => readonly Segment[] {
  const cells = new Map<string, Segment[]>();
  for (const segment of segments) {
    const bx = segment.ax + segment.ux * segment.length, bz = segment.az + segment.uz * segment.length;
    const pad = Math.max(segment.half + 3, segment.startCorner + LAMP_EDGE_RADIUS, segment.endCorner + LAMP_EDGE_RADIUS);
    const minX = Math.floor((Math.min(segment.ax, bx) - pad) / GRID_SIZE), maxX = Math.floor((Math.max(segment.ax, bx) + pad) / GRID_SIZE);
    const minZ = Math.floor((Math.min(segment.az, bz) - pad) / GRID_SIZE), maxZ = Math.floor((Math.max(segment.az, bz) + pad) / GRID_SIZE);
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const id = `${x},${z}`;
      const bucket = cells.get(id);
      if (bucket) bucket.push(segment); else cells.set(id, [segment]);
    }
  }
  return (x, z) => cells.get(key(x, z)) ?? [];
}

/** Paint patterns and lamp locations are generic authored details guided by OSM roads. */
export function buildStreetPlan(data: CityData, collision: CityCollision): StreetPlan {
  const result: StreetPlan = { markings: [], lamps: [] };
  const roads = [...data.roads].filter(road => !road.tunnel && Number.isFinite(road.width) && road.width > 0)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const segments = roads.flatMap(segmentsForRoad);
  const nearbyRoads = roadIndex(segments);
  const lampBuckets = new Map<string, LampSite[]>();

  const blockedEdge = (x: number, z: number): boolean => {
    if (collision.blocked(x, z)) return true;
    // Probe both cardinal and diagonal base edges: a safe centre alone is insufficient.
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      if (collision.blocked(x + Math.cos(angle) * LAMP_EDGE_RADIUS, z + Math.sin(angle) * LAMP_EDGE_RADIUS)) return true;
    }
    return false;
  };
  const duplicateLamp = (x: number, z: number): boolean => {
    const cx = Math.floor(x / GRID_SIZE), cz = Math.floor(z / GRID_SIZE);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if ((lampBuckets.get(`${cx + dx},${cz + dz}`) ?? []).some(lamp => Math.hypot(lamp.x - x, lamp.z - z) < LAMP_DEDUP_DISTANCE)) return true;
    }
    return false;
  };

  for (const segment of segments) {
    const road = segment.road;
    if (!CORRIDORS.some(name => road.name.includes(name)) || road.width < 4) continue;
    const nx = -segment.uz, nz = segment.ux;
    const margin = Math.max(6, road.width * 0.65);
    const end = segment.length - margin;
    if (end - margin >= 4) {
      const lines: Array<{ offset: number; color: MarkingColor; dashed: boolean; width: number }> = [];
      if (!road.oneway) {
        for (const offset of road.width >= 10 ? [-0.18, 0.18] : [0]) lines.push({ offset, color: 'yellow', dashed: false, width: 0.14 });
      }
      // Edge lines retain the road width; lane counts are explicitly estimated artwork.
      for (const side of [-1, 1]) lines.push({ offset: side * (segment.half - 0.6), color: 'white', dashed: false, width: 0.12 });
      const lanes = clamp(Math.round(road.width / 3.5), 1, 6);
      for (let lane = 1; lane < lanes; lane++) {
        const offset = -segment.half + road.width * lane / lanes;
        if (!road.oneway && Math.abs(offset) < 1.3) continue;
        lines.push({ offset, color: 'white', dashed: true, width: 0.14 });
      }
      for (const line of lines) {
        // Short quads make masks and intersections local instead of bridging a forbidden gap.
        for (let from = margin; from + 0.5 < end; from += line.dashed ? 9 : 4) {
          const to = Math.min(from + 4, end);
          if (to - from < 0.5) continue;
          const a: Point2 = [segment.ax + segment.ux * from + nx * line.offset, segment.az + segment.uz * from + nz * line.offset];
          const b: Point2 = [segment.ax + segment.ux * to + nx * line.offset, segment.az + segment.uz * to + nz * line.offset];
          let forbidden = false;
          const probes = Math.ceil(to - from);
          for (let step = 0; step <= probes && !forbidden; step++) {
            const x = a[0] + (b[0] - a[0]) * step / probes, z = a[1] + (b[1] - a[1]) * step / probes;
            for (const edge of [-0.5, 0, 0.5]) {
              if (collision.blocked(x + nx * line.width * edge, z + nz * line.width * edge)) { forbidden = true; break; }
            }
            if (!forbidden) forbidden = nearbyRoads(x, z).some(other => other.road !== road
              && Math.abs(segment.ux * other.uz - segment.uz * other.ux) > 0.35
              && distanceToSegment(other, x, z) <= other.half + 2 + line.width / 2);
          }
          if (!forbidden) result.markings.push({ roadId: road.id, a, b, width: line.width, color: line.color, y: road.bridge ? 0.13 : 0.11 });
        }
      }
    }

    const lampMargin = 10;
    // Carry spacing along a polyline; invalid vertices reset its distance, never bridge a gap.
    const first = Math.max(20, 20 + Math.ceil((segment.start + lampMargin - 20) / LAMP_SPACING) * LAMP_SPACING);
    for (let along = first; along <= segment.start + segment.length - lampMargin; along += LAMP_SPACING) {
      const distance = along - segment.start;
      for (const side of [-1, 1]) {
        const offset = side * (road.width / 2 + 1.5);
        const x = segment.ax + segment.ux * distance + nx * offset, z = segment.az + segment.uz * distance + nz * offset;
        if (blockedEdge(x, z) || duplicateLamp(x, z)) continue;
        if (nearbyRoads(x, z).some(other => distanceToSegment(other, x, z) <= other.half + LAMP_EDGE_RADIUS
          || (other.startCorner > 0 && Math.hypot(x - other.ax, z - other.az) <= other.startCorner + LAMP_EDGE_RADIUS)
          || (other.endCorner > 0 && Math.hypot(x - other.ax - other.ux * other.length, z - other.az - other.uz * other.length) <= other.endCorner + LAMP_EDGE_RADIUS))) continue;
        const lamp: LampSite = { id: `${road.id}:${segment.index}:${along}:${side}`, roadId: road.id, x, z, yaw: Math.atan2(-nx * side, -nz * side) };
        result.lamps.push(lamp);
        const id = key(x, z), bucket = lampBuckets.get(id);
        if (bucket) bucket.push(lamp); else lampBuckets.set(id, [lamp]);
      }
    }
  }
  return result;
}

export function selectVisibleLamps(lamps: readonly LampSite[], focus: { x: number; z: number }): LampSite[] {
  if (!Number.isFinite(focus.x) || !Number.isFinite(focus.z)) return [];
  return lamps.map((lamp, order) => ({ lamp, order, distance: (lamp.x - focus.x) ** 2 + (lamp.z - focus.z) ** 2 }))
    .filter(item => item.distance <= LAMP_VIEW_RADIUS ** 2)
    .sort((a, b) => a.distance - b.distance || a.order - b.order)
    .slice(0, MAX_VISIBLE_LAMPS).map(item => item.lamp);
}

/** Physical sites remain collidable when their distant render instances are culled. */
export function createLampCollision(lamps: readonly LampSite[]): (x: number, z: number) => boolean {
  const cells = new Map<string, LampSite[]>();
  for (const lamp of lamps) {
    const id = key(lamp.x, lamp.z), bucket = cells.get(id);
    if (bucket) bucket.push(lamp); else cells.set(id, [lamp]);
  }
  return (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const cx = Math.floor(x / GRID_SIZE), cz = Math.floor(z / GRID_SIZE);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if ((cells.get(`${cx + dx},${cz + dz}`) ?? []).some(lamp => (lamp.x - x) ** 2 + (lamp.z - z) ** 2 <= LAMP_COLLISION_RADIUS ** 2)) return true;
    }
    return false;
  };
}
