import type { CityData, CityRoad, Point2 } from './types.ts';

export type VehicleState = { x: number; z: number; yaw: number; speed: number; distance: number };
export type DrivingInput = { throttle: number; steer: number; brake: boolean };
export type NearestRoad = { road: CityRoad; x: number; z: number; distance: number; yaw: number };
export type CityCollision = { blocked(x: number, z: number): boolean; nearestRoad(x: number, z: number): NearestRoad | null };

export function createVehicle(spawn: { x: number; z: number; yaw: number }): VehicleState {
  return { x: spawn.x, z: spawn.z, yaw: spawn.yaw, speed: 0, distance: 0 };
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const approachZero = (value: number, amount: number) => Math.abs(value) <= amount ? 0 : Math.sign(value) * (Math.abs(value) - amount);

/** A small kinematic car: metres, seconds, and yaw measured from north toward east. */
export function stepVehicle(state: VehicleState, input: DrivingInput, dt: number, blocked: (x: number, z: number) => boolean): VehicleState {
  const next = { ...state };
  const duration = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
  if (!duration) return next;
  const throttle = Number.isFinite(input.throttle) ? clamp(input.throttle, -1, 1) : 0;
  const steer = Number.isFinite(input.steer) ? clamp(input.steer, -1, 1) : 0;
  const count = Math.ceil(duration / 0.02);
  const h = duration / count;
  for (let i = 0; i < count; i++) {
    let speed = next.speed;
    if (input.brake) {
      speed = approachZero(speed, 18 * h);
    } else if (throttle !== 0) {
      if (speed * throttle < 0) speed = approachZero(speed, 12 * Math.abs(throttle) * h);
      else speed += throttle * (throttle > 0 ? 8 : 5) * h;
      speed = approachZero(speed, (0.15 + speed * speed * 0.008) * h);
    } else {
      speed = approachZero(speed, (0.5 + speed * speed * 0.007) * h);
    }
    speed = clamp(speed, -8, 30);
    // Bicycle steering also works at parking speed, but cannot pivot at rest.
    const yaw = next.yaw + speed / 2.65 * Math.tan(steer * 0.52) / (1 + Math.abs(speed) * 0.04) * h;
    const travel = speed * h;
    const dx = Math.sin(yaw) * travel;
    const dz = Math.cos(yaw) * travel;
    // Check the swept centre path at <=10 cm intervals, including the endpoint.
    // The callback is a point predicate; this is intentionally not a rigid-body solver.
    const probes = Math.max(1, Math.ceil(Math.abs(travel) / 0.1));
    let hit = false;
    for (let j = 1; j <= probes; j++) {
      if (blocked(next.x + dx * j / probes, next.z + dz * j / probes)) { hit = true; break; }
    }
    if (hit) {
      next.speed = 0;
      break; // Roll back this entire substep; do not reaccelerate into the obstacle.
    }
    next.x += dx;
    next.z += dz;
    next.yaw = yaw;
    next.speed = speed;
    next.distance += Math.abs(travel);
  }
  return next;
}

const CELL = 128;
const EPSILON = 1e-7;
type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number };
type Polygon = { rings: Point2[][]; bounds: Bounds };
type Segment = { road: CityRoad; ax: number; az: number; dx: number; dz: number; lengthSquared: number; order: number };

/** Objects are inserted once; frame queries touch only nearby cells. */
class Buckets<T> {
  private cells = new Map<string, T[]>();
  minX = Infinity;
  maxX = -Infinity;
  minZ = Infinity;
  maxZ = -Infinity;

  insert(item: T, bounds: Bounds): void {
    const minX = Math.floor(bounds.minX / CELL), maxX = Math.floor(bounds.maxX / CELL);
    const minZ = Math.floor(bounds.minZ / CELL), maxZ = Math.floor(bounds.maxZ / CELL);
    this.minX = Math.min(this.minX, minX); this.maxX = Math.max(this.maxX, maxX);
    this.minZ = Math.min(this.minZ, minZ); this.maxZ = Math.max(this.maxZ, maxZ);
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const key = `${x},${z}`;
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(item);
      else this.cells.set(key, [item]);
    }
  }

  atCell(x: number, z: number): readonly T[] { return this.cells.get(`${x},${z}`) ?? []; }
  atPoint(x: number, z: number): readonly T[] { return this.atCell(Math.floor(x / CELL), Math.floor(z / CELL)); }
}

function ringBounds(ring: Point2[]): Bounds {
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const [x, z] of ring) {
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
  }
  return bounds;
}

// 0 outside, 1 inside, 2 on an edge. A repeated closing vertex is safe.
function ringContains(ring: Point2[], x: number, z: number): 0 | 1 | 2 {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i];
    const dx = bx - ax, dz = bz - az;
    const lengthSquared = dx * dx + dz * dz;
    const t = lengthSquared > 0 ? clamp(((x - ax) * dx + (z - az) * dz) / lengthSquared, 0, 1) : 0;
    if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= EPSILON) return 2;
    if ((az > z) !== (bz > z) && x < ax + (z - az) * dx / dz) inside = !inside;
  }
  return inside ? 1 : 0;
}

function polygonContains(polygon: Polygon, x: number, z: number): boolean {
  const b = polygon.bounds;
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  const outer = ringContains(polygon.rings[0], x, z);
  if (outer !== 1) return outer === 2;
  for (let i = 1; i < polygon.rings.length; i++) {
    const hole = ringContains(polygon.rings[i], x, z);
    if (hole === 2) return true; // Courtyard and island boundaries belong to the solid.
    if (hole === 1) return false;
  }
  return true;
}

function project(segment: Segment, x: number, z: number): { x: number; z: number; distance: number } {
  const t = clamp(((x - segment.ax) * segment.dx + (z - segment.az) * segment.dz) / segment.lengthSquared, 0, 1);
  const px = segment.ax + t * segment.dx, pz = segment.az + t * segment.dz;
  return { x: px, z: pz, distance: Math.hypot(x - px, z - pz) };
}

export function createCityCollision(data: CityData): CityCollision {
  const buildings = new Buckets<Polygon>();
  const water = new Buckets<Polygon>();
  const roads = new Buckets<Segment>();
  const bridges = new Buckets<Segment>();
  for (const [source, index] of [[data.buildings, buildings], [data.water, water]] as const) {
    for (const item of source) {
      if (!item.rings[0]?.length) continue;
      const polygon = { rings: item.rings, bounds: ringBounds(item.rings[0]) };
      index.insert(polygon, polygon.bounds);
    }
  }
  let order = 0;
  for (const road of data.roads) {
    if (road.tunnel) continue;
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = road.points[i - 1], [bx, bz] = road.points[i];
      const dx = bx - ax, dz = bz - az, lengthSquared = dx * dx + dz * dz;
      if (!(lengthSquared > EPSILON)) continue;
      const segment = { road, ax, az, dx, dz, lengthSquared, order: order++ };
      const bounds = { minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) };
      roads.insert(segment, bounds);
      if (road.bridge) {
        const r = Math.max(0, road.width) / 2;
        bridges.insert(segment, { minX: bounds.minX - r, maxX: bounds.maxX + r, minZ: bounds.minZ - r, maxZ: bounds.maxZ + r });
      }
    }
  }

  const blocked = (x: number, z: number): boolean => {
    const b = data.meta.bounds;
    if (!Number.isFinite(x) || !Number.isFinite(z) || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return true;
    if (buildings.atPoint(x, z).some(polygon => polygonContains(polygon, x, z))) return true;
    if (!water.atPoint(x, z).some(polygon => polygonContains(polygon, x, z))) return false;
    return !bridges.atPoint(x, z).some(segment => project(segment, x, z).distance <= Math.max(0, segment.road.width) / 2 + EPSILON);
  };

  const nearestRoad = (x: number, z: number): NearestRoad | null => {
    if (!Number.isFinite(x) || !Number.isFinite(z) || roads.minX === Infinity) return null;
    const cx = clamp(Math.floor(x / CELL), roads.minX, roads.maxX);
    const cz = clamp(Math.floor(z / CELL), roads.minZ, roads.maxZ);
    const visited = new Set<Segment>();
    let best: NearestRoad | null = null;
    let bestOrder = Infinity;
    const visit = (bx: number, bz: number) => {
      for (const segment of roads.atCell(bx, bz)) {
        if (visited.has(segment)) continue;
        visited.add(segment);
        const point = project(segment, x, z);
        if (!best || point.distance < best.distance || (point.distance === best.distance && segment.order < bestOrder)) {
          best = { road: segment.road, ...point, yaw: Math.atan2(segment.dx, segment.dz) };
          bestOrder = segment.order;
        }
      }
    };
    const limit = Math.max(cx - roads.minX, roads.maxX - cx, cz - roads.minZ, roads.maxZ - cz);
    for (let radius = 0; radius <= limit; radius++) {
      const left = Math.max(roads.minX, cx - radius), right = Math.min(roads.maxX, cx + radius);
      const bottom = Math.max(roads.minZ, cz - radius), top = Math.min(roads.maxZ, cz + radius);
      if (radius === 0) visit(cx, cz);
      else {
        if (cz - radius >= roads.minZ) for (let bx = left; bx <= right; bx++) visit(bx, cz - radius);
        if (cz + radius <= roads.maxZ) for (let bx = left; bx <= right; bx++) visit(bx, cz + radius);
        for (let bz = Math.max(bottom, cz - radius + 1); bz <= Math.min(top, cz + radius - 1); bz++) {
          if (cx - radius >= roads.minX) visit(cx - radius, bz);
          if (cx + radius <= roads.maxX) visit(cx + radius, bz);
        }
      }
      // Every unseen segment lies beyond one of these unsearched half-planes.
      const remainingDistance = Math.min(
        left > roads.minX ? Math.max(0, x - left * CELL) : Infinity,
        right < roads.maxX ? Math.max(0, (right + 1) * CELL - x) : Infinity,
        bottom > roads.minZ ? Math.max(0, z - bottom * CELL) : Infinity,
        top < roads.maxZ ? Math.max(0, (top + 1) * CELL - z) : Infinity,
      );
      const candidate = best as NearestRoad | null;
      if (candidate && candidate.distance < remainingDistance) break;
    }
    return best;
  };
  return { blocked, nearestRoad };
}
