export type Point2 = [number, number];
export interface CityRoad { id: string; name: string; kind: string; width: number; points: Point2[]; bridge: boolean; tunnel: boolean; layer: number; oneway: boolean }
export interface CityBuilding { id: string; name: string; kind: string; rings: Point2[][]; roof: Point2[][]; height: number; minHeight: number; heightSource: 'osm_height' | 'levels_estimate' | 'type_estimate' }
export interface CityArea { id: string; name: string; rings: Point2[][]; triangles: Point2[][] }
export interface CityData {
  schemaVersion: 1;
  meta: { id: string; name: string; bboxWgs84: [number,number,number,number]; originWgs84: Point2; projection: 'EPSG:32651'; units: 'metres'; bounds: {minX:number;maxX:number;minZ:number;maxZ:number}; source: {url:string;sha256:string;snapshot:string;attribution:string;license:string}; counts: {roads:number;buildings:number;water:number;green:number}; heightSources: Record<string,number>; limitations: string[] };
  roads: CityRoad[]; buildings: CityBuilding[]; water: CityArea[]; green: CityArea[];
  land?: CityArea[];
  landmarks: Array<{id:string;name:string;x:number;z:number}>;
  spawn: {x:number;z:number;yaw:number;roadId:string};
}
