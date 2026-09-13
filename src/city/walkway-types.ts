import type {CityArea,Point2} from './types.ts';

export interface WalkwayPath {
  id:string;sourceId:string;name:string;kind:string;footway:string;surface:string;
  width:number;widthSource:'osm'|'estimate';points:Point2[];
}
export interface WalkwayProp {
  id:string;kind:'tree'|'bench';x:number;z:number;yaw:number;source:'osm'|'authored';sourceId:string;
}
export interface WalkwayData {
  schemaVersion:1;
  meta:{citySourceSha256:string;projection:'EPSG:32651';originWgs84:Point2;source:{url:string;sha256:string;snapshot:string;attribution:string;license:string};counts:{paths:number;surfaces:number;props:number};limitations:string[]};
  paths:WalkwayPath[];
  /** Collision-cleared centreline fragments; no fabricated joins across roads or gaps. */
  routes:WalkwayPath[];
  surfaces:CityArea[];
  props:WalkwayProp[];
}
