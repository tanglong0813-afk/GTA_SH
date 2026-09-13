import type { CityData, Point2 } from './types.ts';
import type {BuildingStyle} from './building-detail-types.ts';
import {classifyBuilding} from './building-style.ts';
import {classifyFacade,buildingTint,type FacadeFamily} from './urban-facades.ts';

export type GeometryKind = 'building' | 'land' | 'water' | 'green' | 'road' | 'bridge';
export interface GeometryTile {
  key: string; kind: GeometryKind; x: number; z: number;style?:BuildingStyle;family?:FacadeFamily;surface?:'wall'|'roof';
  positions: number[]; normals: number[]; indices: number[]; uvs: number[];colors:number[];
}
const TILE_SIZE = 512;

/** Keep the supplied constrained triangulation, including courtyard/river holes. */
export function buildCityGeometry(data: CityData): GeometryTile[] {
  const tiles = new Map<string, GeometryTile>();
  const getTile = (kind: GeometryKind, x: number, z: number,style?:BuildingStyle,family?:FacadeFamily,surface?:'wall'|'roof') => {
    const ix = Math.floor(x / TILE_SIZE), iz = Math.floor(z / TILE_SIZE);
    const key = `${kind}_${ix}_${iz}${surface?'_'+surface:''}${family?'_'+family:''}`;
    let tile = tiles.get(key);
    if (!tile) {
      tile = { key, kind,...(style?{style}:{}),...(family?{family}:{}),...(surface?{surface}:{}), x: ix * TILE_SIZE, z: iz * TILE_SIZE, positions: [], normals: [], indices: [], uvs: [],colors:[] };
      tiles.set(key, tile);
    }
    return tile;
  };
  const top = (tile: GeometryTile, triangle: Point2[], y: number) => {
    if (triangle.length !== 3) return;
    const [a, b, c] = triangle;
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(cross) < 1e-8) return;
    const offset = tile.positions.length / 3;
    for (const p of cross > 0 ? [a, c, b] : [a, b, c]) {
      tile.positions.push(p[0] - tile.x, y, p[1] - tile.z);
      tile.normals.push(0, 1, 0);
      tile.uvs.push(0,0);
      tile.colors.push(1,1,1,1);
    }
    tile.indices.push(offset, offset + 1, offset + 2);
  };
  for (const building of data.buildings) {
    const outer = building.rings[0];
    if (!outer?.length || building.height <= building.minHeight) continue;
    let x = 0, z = 0;
    for (const p of outer) { x += p[0]; z += p[1]; }
    const style=classifyBuilding(building),family=classifyFacade(building),tint=buildingTint(building);
    const tile = getTile('building', x / outer.length, z / outer.length,style,family,'wall');
    const roof=getTile('building',x/outer.length,z/outer.length,undefined,undefined,'roof');
    for (const triangle of building.roof) top(roof, triangle, building.height);
    building.rings.forEach((ring, ringIndex) => {
      let area = 0;
      for (let i = 0; i + 1 < ring.length; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      const outwardRight = ringIndex === 0 ? area >= 0 : area < 0;
      for (let i = 0; i + 1 < ring.length; i++) {
        const a = ring[i], b = ring[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
        if (length < 1e-5) continue;
        const offset = tile.positions.length / 3;
        const nx = (outwardRight ? dz : -dz) / length, nz = (outwardRight ? -dx : dx) / length;
        tile.positions.push(a[0] - tile.x, building.minHeight, a[1] - tile.z,
          b[0] - tile.x, building.minHeight, b[1] - tile.z,
          b[0] - tile.x, building.height, b[1] - tile.z,
          a[0] - tile.x, building.height, a[1] - tile.z);
        for (let n = 0; n < 4; n++){tile.normals.push(nx, 0, nz);tile.colors.push(...tint,1);}
        tile.uvs.push(0,building.minHeight,length,building.minHeight,length,building.height,0,building.height);
        const order = outwardRight ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        for (const index of order) tile.indices.push(offset + index);
      }
    });
  }
  for (const kind of ['land', 'water', 'green'] as const) {
    for (const area of data[kind] ?? []) for (const triangle of area.triangles) {
      if (triangle.length !== 3) continue;
      const x = (triangle[0][0] + triangle[1][0] + triangle[2][0]) / 3;
      const z = (triangle[0][1] + triangle[1][1] + triangle[2][1]) / 3;
      top(getTile(kind, x, z), triangle, kind === 'land' ? -0.04 : kind === 'water' ? 0.015 : 0.03);
    }
  }
  for (const road of data.roads) {
    if (road.tunnel || road.points.length < 2) continue;
    const points = road.points.filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 1e-5);
    if (points.length < 2) continue;
    const half = Math.max(0.75, road.width / 2);
    const edges = points.map((p, i) => {
      const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i + 1)];
      const tangent = (a: Point2, b: Point2): Point2 => {
        const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz) || 1;
        return [-dz / length, dx / length];
      };
      const n1 = tangent(i === 0 ? p : before, i === 0 ? after : p);
      const n2 = tangent(i === points.length - 1 ? before : p, i === points.length - 1 ? p : after);
      let nx = n1[0] + n2[0], nz = n1[1] + n2[1];
      const length = Math.hypot(nx, nz);
      if (length < 1e-5) { nx = n1[0]; nz = n1[1]; } else { nx /= length; nz /= length; }
      const scale = Math.min(half * 2, half / Math.max(0.25, nx * n2[0] + nz * n2[1]));
      return [[p[0] + nx * scale, p[1] + nz * scale], [p[0] - nx * scale, p[1] - nz * scale]] as [Point2, Point2];
    });
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1];
      const tile = getTile(road.bridge ? 'bridge' : 'road', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      // Grade tags are retained, but this foundation deliberately stays planar.
      const y = road.bridge ? 0.095 : 0.075;
      top(tile, [edges[i][0], edges[i][1], edges[i + 1][1]], y);
      top(tile, [edges[i][0], edges[i + 1][1], edges[i + 1][0]], y);
    }
  }
  return [...tiles.values()].filter(tile => tile.indices.length > 0);
}
