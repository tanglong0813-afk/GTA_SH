import type { Point2 } from './types.ts';

export type ArchitectureRole = 'metal' | 'stone' | 'concrete' | 'frame' | 'glass' | 'roof';
export interface ArchitectureTileDescriptor {
  id: string; x: number; z: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  url: string; bytes: number; sha256: string;
  buildings: number; facades: number; triangles: number; sourceBuildingIds: string[];
}
export interface ArchitectureManifest {
  schemaVersion: 1; tileSize: 640;
  meta: { citySourceSha256: string; projection: 'EPSG:32651'; originWgs84: Point2; source: string; attribution: string; limitations: string[] };
  tiles: ArchitectureTileDescriptor[];
  totals: { tiles: number; buildings: number; facades: number; triangles: number; bytes: number };
}
export interface StreetSite {
  id: string; sourceId: string; kind: 'bench' | 'bus-stop'; name: string;
  x: number; z: number; yaw: number; shelter: boolean;
  sourceX:number;sourceZ:number;roadName:string;
  placementSource: 'osm-adapted'; modelSource: 'authored';
}
export interface StreetManifest {
  schemaVersion: 1;
  meta: ArchitectureManifest['meta'];
  sites: StreetSite[];
}
