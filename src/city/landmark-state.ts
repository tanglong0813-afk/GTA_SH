import type {CityData} from './types.ts';

export interface LandmarkModel {
  id: string; name: string; osmId: string; file: string;
  anchor: {x: number; z: number}; rotationY: number;
  heightMetres: number; width: number; depth: number;
  bytes: number; sha256: string; triangles: number; meshes: number;
  baseBuildingIds: string[]; view: {radius: number; targetHeight: number; alpha?:number};
  references: string[]; limitations: string[]; features?: string[];
}
export interface LandmarkManifest {
  schemaVersion: 1; citySourceSha256: string;
  originWgs84: [number,number]; bboxWgs84: [number,number,number,number]; projection: string;
  assetBase?: string; models: LandmarkModel[];
}
export function validateLandmarkManifest(input: unknown, data: CityData): LandmarkManifest {
  const manifest=input as LandmarkManifest;
  if(!manifest||manifest.schemaVersion!==1||!Array.isArray(manifest.models)||manifest.models.length>16)throw new Error('Invalid landmark manifest');
  if(manifest.citySourceSha256!==data.meta.source.sha256)throw new Error('Landmark source snapshot mismatch');
  if(manifest.projection!==data.meta.projection||JSON.stringify(manifest.originWgs84)!==JSON.stringify(data.meta.originWgs84)||JSON.stringify(manifest.bboxWgs84)!==JSON.stringify(data.meta.bboxWgs84))throw new Error('Landmark coordinate origin or extent mismatch');
  if(manifest.assetBase!==undefined&&!/^\/landmarks\/(?:releases\/[a-z0-9-]+\/)?$/.test(manifest.assetBase))throw new Error('Invalid landmark base path');
  const knownBuildings=new Set(data.buildings.map(b=>b.id));const claimed=new Set<string>();const names=new Set<string>();
  for(const model of manifest.models){
    if(!model||typeof model.id!=='string'||!(/^[a-z0-9-]+$/).test(model.id)||names.has(model.id))throw new Error('Duplicate or invalid landmark id');
    names.add(model.id);
    if(model.file!==model.id+'.glb')throw new Error('Invalid landmark file path');
    if(!/^[a-f0-9]{64}$/i.test(model.sha256)||!Number.isInteger(model.bytes)||model.bytes<20||model.bytes>8*1024*1024)throw new Error('Invalid landmark integrity hash or byte count');
    if(!model.anchor||![model.anchor.x,model.anchor.z,model.rotationY,model.heightMetres,model.width,model.depth].every(Number.isFinite)||model.heightMetres<=0||model.heightMetres>1000||model.width<=0||model.depth<=0||model.width>300||model.depth>300)throw new Error('Invalid landmark bounds');
    const bounds=data.meta.bounds;
    if(model.anchor.x<bounds.minX||model.anchor.x>bounds.maxX||model.anchor.z<bounds.minZ||model.anchor.z>bounds.maxZ)throw new Error('Landmark position is outside the city');
    const reference=data.landmarks.find(point=>point.id===model.osmId);
    if(!reference||Math.hypot(reference.x-model.anchor.x,reference.z-model.anchor.z)>150)throw new Error('Landmark position disagrees with its source');
    if(!Array.isArray(model.baseBuildingIds)||!model.baseBuildingIds.length)throw new Error('Missing landmark building exclusions');
    for(const id of model.baseBuildingIds){if(!knownBuildings.has(id))throw new Error('Unknown building exclusion');if(claimed.has(id))throw new Error('Duplicate or overlapping building exclusion');claimed.add(id);}
    if(!model.view||![model.view.radius,model.view.targetHeight].every(Number.isFinite)||!Array.isArray(model.references)||!Array.isArray(model.limitations))throw new Error('Missing landmark reference metadata');
    if(model.view.alpha!==undefined&&!Number.isFinite(model.view.alpha))throw new Error('Invalid landmark view angle');
  }
  return manifest;
}
export function selectLandmarkReplacements(data: CityData, manifest: LandmarkManifest, loadedIds: ReadonlySet<string>): {renderData: CityData; excludedIds: Set<string>} {
  const excludedIds=new Set(manifest.models.filter(model=>loadedIds.has(model.id)).flatMap(model=>model.baseBuildingIds));
  return {renderData:excludedIds.size?{...data,buildings:data.buildings.filter(b=>!excludedIds.has(b.id))}:data,excludedIds};
}
