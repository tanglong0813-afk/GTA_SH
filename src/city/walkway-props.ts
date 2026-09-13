import type { WalkwayProp } from './walkway-types.ts';

export const MAX_VISIBLE_TREES = 64;
export const MAX_VISIBLE_BENCHES = 40;
const VISIBLE_DISTANCE = 250;
const COLLISION_CELL = 8;

function finiteSite(site: WalkwayProp): boolean {
  return Number.isFinite(site.x) && Number.isFinite(site.z) && Number.isFinite(site.yaw);
}

export function selectVisibleWalkwayProps(sites: readonly WalkwayProp[], focus: { x: number; z: number }, kind: 'tree' | 'bench'): WalkwayProp[] {
  if (!Number.isFinite(focus.x) || !Number.isFinite(focus.z)) return [];
  return sites.filter(site => site.kind === kind && finiteSite(site))
    .map(site => ({ site, distance: (site.x - focus.x) ** 2 + (site.z - focus.z) ** 2 }))
    .filter(candidate => candidate.distance <= VISIBLE_DISTANCE ** 2)
    .sort((a, b) => a.distance - b.distance || (a.site.id < b.site.id ? -1 : a.site.id > b.site.id ? 1 : 0))
    .slice(0, kind === 'tree' ? MAX_VISIBLE_TREES : MAX_VISIBLE_BENCHES)
    .map(candidate => candidate.site);
}

/** Index every site once; view culling must never change physical obstacles. */
export function createWalkwayPropCollision(sites: readonly WalkwayProp[]): (x: number, z: number) => boolean {
  type Footprint = { kind: 'tree' | 'bench'; x: number; z: number; cos: number; sin: number };
  const cells = new Map<string, Footprint[]>();
  for (const site of sites) {
    if (!finiteSite(site)) continue;
    const footprint = { kind: site.kind, x: site.x, z: site.z, cos: Math.cos(site.yaw), sin: Math.sin(site.yaw) };
    const radius = site.kind === 'tree' ? .5 : Math.hypot(1, .45);
    for (let ix = Math.floor((site.x - radius) / COLLISION_CELL); ix <= Math.floor((site.x + radius) / COLLISION_CELL); ix++) {
      for (let iz = Math.floor((site.z - radius) / COLLISION_CELL); iz <= Math.floor((site.z + radius) / COLLISION_CELL); iz++) {
        const key = `${ix}:${iz}`;
        const occupants = cells.get(key);
        if (occupants) occupants.push(footprint);
        else cells.set(key, [footprint]);
      }
    }
  }
  return (x, z) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const occupants = cells.get(`${Math.floor(x / COLLISION_CELL)}:${Math.floor(z / COLLISION_CELL)}`);
    if (!occupants) return false;
    for (const site of occupants) {
      const dx = x - site.x, dz = z - site.z;
      if (site.kind === 'tree') {
        if (dx * dx + dz * dz <= .25) return true;
      } else {
        const localX = site.cos * dx - site.sin * dz;
        const localZ = site.sin * dx + site.cos * dz;
        if (Math.abs(localX) <= 1 + 1e-10 && Math.abs(localZ) <= .45 + 1e-10) return true;
      }
    }
    return false;
  };
}
