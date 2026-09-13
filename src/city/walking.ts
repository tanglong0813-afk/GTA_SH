export type WalkerState = { x: number; z: number; yaw: number; speed: number; distance: number };
export type WalkingInput = { forward: number; right: number; run: boolean };
type Position = { x: number; z: number; yaw: number };
type Vehicle = Position & { speed: number };
type Blocked = (x: number, z: number) => boolean;

export function createWalker(position: Position): WalkerState { return { ...position, speed: 0, distance: 0 }; }

const RADIUS = 0.32;
const perimeter = Array.from({ length: 16 }, (_, i) => {
  const angle = i * Math.PI / 8;
  return [Math.sin(angle) * RADIUS, Math.cos(angle) * RADIUS] as const;
});
const axis = (value: number) => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;

/** The ground callback is a point predicate; expand it by the character radius. */
export function isWalkerPositionClear(x: number, z: number, blocked: Blocked): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z) || blocked(x, z)) return false;
  return perimeter.every(([dx, dz]) => !blocked(x + dx, z + dz));
}

function pathClear(x: number, z: number, dx: number, dz: number, blocked: Blocked): boolean {
  const probes = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.01));
  for (let i = 1; i <= probes; i++) {
    if (!isWalkerPositionClear(x + dx * i / probes, z + dz * i / probes, blocked)) return false;
  }
  return true;
}

/** Camera-relative kinematic walking on a planar map, with short swept moves. */
export function stepWalker(state: WalkerState, input: WalkingInput, dt: number, cameraYaw: number, blocked: Blocked): WalkerState {
  const next = { ...state, speed: 0 };
  const duration = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  let forward = axis(input.forward), right = axis(input.right);
  const length = Math.hypot(forward, right);
  if (!duration || !length || !isWalkerPositionClear(state.x, state.z, blocked)) return next;
  if (length > 1) { forward /= length; right /= length; }
  const yaw = Number.isFinite(cameraYaw) ? cameraYaw : 0;
  const distance = (input.run ? 4.5 : 2.2) * duration;
  const dx = (Math.sin(yaw) * forward + Math.cos(yaw) * right) * distance;
  const dz = (Math.cos(yaw) * forward - Math.sin(yaw) * right) * distance;
  next.yaw = Math.atan2(dx, dz);
  const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.04));
  const sx = dx / count, sz = dz / count;
  let travelled = 0;
  for (let i = 0; i < count; i++) {
    const x = next.x, z = next.z;
    if (pathClear(x, z, sx, sz, blocked)) {
      next.x += sx; next.z += sz;
    } else {
      // Preserve the tangential component when the full move hits a wall.
      if (sx && pathClear(next.x, next.z, sx, 0, blocked)) next.x += sx;
      if (sz && pathClear(next.x, next.z, 0, sz, blocked)) next.z += sz;
    }
    const moved = Math.hypot(next.x - x, next.z - z);
    travelled += moved;
    if (!moved) break;
  }
  next.distance += travelled;
  next.speed = travelled / duration;
  return next;
}

export function findVehicleExit(vehicle: Vehicle, blocked: Blocked): Position | null {
  if (![vehicle.x, vehicle.z, vehicle.yaw, vehicle.speed].every(Number.isFinite) || Math.abs(vehicle.speed) > 0.6) return null;
  const sin = Math.sin(vehicle.yaw), cos = Math.cos(vehicle.yaw);
  const occupied = (x: number, z: number) => blocked(x, z) || isParkedVehicleBlocking(x, z, vehicle);
  // Driver side, passenger side, rear, front. Offsets include radius and a gap.
  for (const [right, forward] of [[-1.5, 0], [1.5, 0], [0, -2.85], [0, 2.85]]) {
    const x = vehicle.x + cos * right + sin * forward;
    const z = vehicle.z - sin * right + cos * forward;
    if (isWalkerPositionClear(x, z, occupied)) return { x, z, yaw: vehicle.yaw };
  }
  return null;
}

export function canEnterVehicle(walker: WalkerState, vehicle: Vehicle): boolean {
  return Math.abs(vehicle.speed) <= 0.6 && Math.hypot(walker.x - vehicle.x, walker.z - vehicle.z) <= 3.4;
}

export function isParkedVehicleBlocking(x: number, z: number, vehicle: Vehicle): boolean {
  const dx = x - vehicle.x, dz = z - vehicle.z;
  const sin = Math.sin(vehicle.yaw), cos = Math.cos(vehicle.yaw);
  return Math.abs(dx * cos - dz * sin) <= 1 && Math.abs(dx * sin + dz * cos) <= 2.25;
}
