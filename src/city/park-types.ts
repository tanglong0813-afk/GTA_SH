import type{CityArea,Point2}from'./types.ts';
import type{WalkwayData}from'./walkway-types.ts';
export interface ParkPoint{id:string;name:string;kind:'entrance'|'monument'|'view';x:number;z:number;source:'osm'|'authored';sourceId:string}
export interface ParkData{
 schemaVersion:1;
 meta:{id:'fuxing-park';name:'复兴公园';source:WalkwayData['meta']['source'];citySourceSha256:string;projection:'EPSG:32651';originWgs84:Point2;areaSquareMetres:number;limitations:string[]};
 boundary:CityArea;focus:{x:number;z:number;radius:number};
 arrival:{x:number;z:number;yaw:number;roadId:string;walkX:number;walkZ:number};
 replacedGreenIds:string[];replacedWaterIds:string[];
 /** Non-overlapping park grounds, split by source mapped landscape role. */
 grounds:Array<CityArea&{kind:'grass'|'garden'|'wood'|'land'}>;
 water:CityArea[];
 walkways:WalkwayData;
 points:ParkPoint[];
}
