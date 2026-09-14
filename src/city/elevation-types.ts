import type {Point2} from './types.ts';

/** Metres in the existing city coordinate system; heights are authored estimates. */
export interface RoadProfilePoint {x:number;y:number;z:number;s:number;nodeKey?:string}
export interface RoadProfile {roadId:string;name:string;width:number;sourceWidth?:number;widthSource?:'source'|'separation_estimate';points:RoadProfilePoint[];layer:number;bridge:boolean;estimated:true}
/** Connections are sourced shared vertices, never proximity joins or projected crossings. */
export interface RoadJunction {key:string;x:number;z:number;ground:boolean;roadIds:string[]}
export interface ElevationDemo {
  name:string;start:{x:number;z:number;yaw:number;roadId:string};route:Point2[];roadIds:string[];
  focus:{x:number;y:number;z:number;radius:number};
}
export interface ElevationPlan {
  profiles:RoadProfile[];byRoadId:Map<string,RoadProfile>;junctions:RoadJunction[];
  stats:{roads:number;ramps:number;maxHeight:number;maxGrade:number;estimated:true};
  demo:ElevationDemo|null;
}
export const GROUND_ROAD_Y=.075;
export const ROAD_GRADE_LIMIT=.08;
