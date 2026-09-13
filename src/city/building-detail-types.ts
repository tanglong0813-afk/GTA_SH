import type {Point2} from './types.ts';
export type BuildingStyle='masonry'|'glass'|'concrete';
export interface DetailFacade {
  id:string;buildingId:string;style:BuildingStyle;a:Point2;b:Point2;normal:Point2;
  minY:number;maxY:number;roofY:number;columns:number;rows:number;signIndex:number;
}
export interface BuildingDetailPlan {
  facades:DetailFacade[];
  buildingIds:string[];
  windowCount:number;
  /** Camera on public street side, targeting a source facade; no player movement. */
  focus:{x:number;z:number;targetX:number;targetZ:number;targetY:number}|null;
}
