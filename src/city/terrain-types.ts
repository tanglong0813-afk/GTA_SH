import type {Point2} from './types.ts';

export interface TerrainTile {
 id:string;
 /** Absolute local metres, y is the delta above the existing green surface. */
 positions:number[];
 indices:number[];
 bounds:[number,number,number,number];
}
export interface TerrainData {
 schemaVersion:1;
 meta:{
  id:'shanghai-terrain';citySourceSha256:string;projection:'EPSG:32651';originWgs84:Point2;
  source:{url:string;sha256:string;bytes:number;release:string;type:'DSM';verticalDatum:'EGM2008';attribution:string;licenseUrl:string};
  method:{nativeResolutionMetres:30;meshStepMetres:number;datumMetres:number;maxAddedHeight:number;filter:string;reserves:string[]};
  limitations:string[];
 };
 /** Exact source rings are retained so altered/unknown areas cannot authorize removal. */
 replacedGreen:Array<{id:string;rings:Point2[][]}>;
 tiles:TerrainTile[];
 stats:{tiles:number;triangles:number;vertices:number;maxDelta:number;areaSquareMetres:number;raisedAreaSquareMetres:number};
}
