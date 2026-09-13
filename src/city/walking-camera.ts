export type CameraPosition = { x: number; y: number; z: number };
export type CameraAnchor = { x: number; z: number; y?: number };

const PROBE_DISTANCE = 0.05;
const WALL_GAP = 0.12;

/**
 * Shorten the anchor-to-eye ray before the first blocked ground footprint.
 * Apply again after camera smoothing: interpolation can cut across an obstacle.
 * Coordinates are in metres; an omitted anchor height uses the walker's 1.45m eye.
 */
export function clipCameraPosition(
  anchor: CameraAnchor,
  desired: CameraPosition,
  blocked: (x: number, z: number) => boolean,
): CameraPosition {
  const eyeHeight = anchor.y ?? 1.45;
  const dx = desired.x - anchor.x, dz = desired.z - anchor.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || !Number.isFinite(desired.y) || blocked(anchor.x, anchor.z)) {
    return { x: anchor.x, y: eyeHeight, z: anchor.z };
  }
  if (length === 0) return { x: desired.x, y: desired.y, z: desired.z };
  const directionX = dx / length, directionZ = dz / length;
  const probes = Math.ceil(length / PROBE_DISTANCE);
  let lastClear = 0;
  for (let probe = 1; probe <= probes; probe++) {
    const distance = Math.min(probe * PROBE_DISTANCE, length);
    if (!blocked(anchor.x + directionX * distance, anchor.z + directionZ * distance)) {
      lastClear = distance;
      continue;
    }
    // Refine the hit so the full gap lies before the wall, not before a sample inside it.
    let low = lastClear, high = distance;
    for (let iteration = 0; iteration < 12; iteration++) {
      const middle = (low + high) / 2;
      if (blocked(anchor.x + directionX * middle, anchor.z + directionZ * middle)) high = middle;
      else low = middle;
    }
    const fraction = Math.max(0, low - WALL_GAP) / length;
    return {
      x: anchor.x + dx * fraction,
      y: eyeHeight + (desired.y - eyeHeight) * fraction,
      z: anchor.z + dz * fraction,
    };
  }
  return { x: desired.x, y: desired.y, z: desired.z };
}
