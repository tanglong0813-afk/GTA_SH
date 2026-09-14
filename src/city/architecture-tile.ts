import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import '@babylonjs/loaders/glTF/index.js';
import type { ArchitectureManifest, ArchitectureRole, ArchitectureTileDescriptor } from './architecture-types.ts';
import type { CityData } from './types.ts';

const ROLES:ArchitectureRole[]=['metal','stone','concrete','frame','glass','roof'];
export const ARCHITECTURE_PALETTE:Record<ArchitectureRole,[string,number,number]>={
  metal:['#BEC7C8',.64,.3],stone:['#D1CCBF',0,.79],concrete:['#D2D7D1',0,.78],
  frame:['#52646B',.4,.34],glass:['#577A84',0,.22],roof:['#8B9494',.26,.64],
};
export function validateArchitectureManifest(value:unknown,data:CityData):value is ArchitectureManifest{
  const m=value as ArchitectureManifest;
  if(!m||m.schemaVersion!==1||m.tileSize!==640||m.meta?.citySourceSha256!==data.meta.source.sha256||m.meta?.projection!==data.meta.projection||JSON.stringify(m.meta?.originWgs84)!==JSON.stringify(data.meta.originWgs84)||!Array.isArray(m.tiles)||m.tiles.length>256)return false;
  const ids=new Set<string>(),buildings=new Set(data.buildings.map(b=>b.id));
  let totalBytes=0,totalTriangles=0,totalBuildings=0,totalFacades=0;
  for(const tile of m.tiles){
    if(!tile||!/^[-]?\d+_[-]?\d+$/.test(tile.id)||ids.has(tile.id)||!Number.isFinite(tile.x)||!Number.isFinite(tile.z)||!tile.bounds)return false;
    ids.add(tile.id);
    const [ix,iz]=tile.id.split('_').map(Number);
    if(tile.x!==ix*640+320||tile.z!==iz*640+320||![tile.bounds.minX,tile.bounds.maxX,tile.bounds.minZ,tile.bounds.maxZ].every(Number.isFinite)||tile.bounds.minX>tile.bounds.maxX||tile.bounds.minZ>tile.bounds.maxZ)return false;
    if(!/^\/architecture\/releases\/[a-z0-9-]+\/-?\d+_-?\d+\.glb$/.test(tile.url)||!tile.url.endsWith(`/${tile.id}.glb`)||!/^[a-f0-9]{64}$/.test(tile.sha256))return false;
    if(!Number.isSafeInteger(tile.bytes)||tile.bytes<20||tile.bytes>32*1024*1024||!Number.isSafeInteger(tile.triangles)||tile.triangles<1||tile.triangles>120000||!Number.isInteger(tile.buildings)||tile.buildings<1||tile.buildings>120||!Number.isInteger(tile.facades)||tile.facades<1||tile.facades>180)return false;
    if(!Array.isArray(tile.sourceBuildingIds)||tile.sourceBuildingIds.length!==tile.buildings||new Set(tile.sourceBuildingIds).size!==tile.buildings||tile.sourceBuildingIds.some(id=>!buildings.has(id)))return false;
    totalBytes+=tile.bytes;totalTriangles+=tile.triangles;totalBuildings+=tile.buildings;totalFacades+=tile.facades;
  }
  return !!m.totals&&m.totals.tiles===m.tiles.length&&m.totals.bytes===totalBytes&&m.totals.triangles===totalTriangles&&m.totals.buildings===totalBuildings&&m.totals.facades===totalFacades;
}

export function createArchitectureMaterials(scene:Scene){
  const materials={} as Record<ArchitectureRole,PBRMaterial>;
  for(const role of ROLES){
    const [color,metallic,roughness]=ARCHITECTURE_PALETTE[role],material=new PBRMaterial(`architecture-shared-${role}`,scene);
    material.albedoColor=Color3.FromHexString(color).toLinearSpace();material.metallic=metallic;material.roughness=roughness;
    material.useLogarithmicDepth=true;material.backFaceCulling=true;material.maxSimultaneousLights=2;materials[role]=material;
  }
  let disposed=false;
  return {materials,setMode(mode:'day'|'dusk'|'night'){
    if(disposed)return;materials.glass.environmentIntensity=mode==='day'?1:mode==='dusk'?.94:.88;materials.metal.environmentIntensity=mode==='night'?.84:1;
  },dispose(){if(disposed)return;disposed=true;for(const material of Object.values(materials))material.dispose();}};
}
export type ArchitectureMaterialPool=ReturnType<typeof createArchitectureMaterials>;
export interface ArchitectureTile {
  meshes:Mesh[]; stats:{id:string;buildings:number;facades:number;triangles:number;bytes:number};
  setEnabled(visible:boolean):void;dispose():void;
}
/** Fetch and hash before decoding. A failed/late tile never removes base city
 * buildings, and each resident owns its container but shares the material kit. */
export async function loadArchitectureTile(scene:Scene,tile:ArchitectureTileDescriptor,pool:ArchitectureMaterialPool,signal?:AbortSignal):Promise<ArchitectureTile>{
  const abort=new AbortController(),cancel=()=>abort.abort(),timer=setTimeout(cancel,20000);
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)abort.abort();
  let container:AssetContainer|null=null;
  try{
    const response=await fetch(tile.url,{signal:abort.signal});if(!response.ok)throw new Error(`architecture-http-${response.status}`);
    const bytes=await response.arrayBuffer();if(bytes.byteLength!==tile.bytes)throw new Error('architecture-byte-count');
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(digest!==tile.sha256)throw new Error('architecture-sha256');
    if(abort.signal.aborted||scene.isDisposed)throw new DOMException('Aborted','AbortError');
    container=await LoadAssetContainerAsync(new Uint8Array(bytes),scene,{pluginExtension:'.glb'});
    if(abort.signal.aborted||scene.isDisposed)throw new DOMException('Aborted','AbortError');
    // The exporter negates Z explicitly. Babylon's default LH glTF root also
    // rotates Y by pi, which would mirror these city coordinates to the other
    // side of the river. Retain its Z scale, removing only that extra half-turn.
    for(const root of container.meshes.filter(mesh=>!mesh.parent&&mesh.name==='__root__'))root.rotationQuaternion=Quaternion.Identity();
    const meshes=container.meshes.filter((mesh):mesh is Mesh=>mesh instanceof Mesh&&mesh.getTotalVertices()>0);
    const triangles=meshes.reduce((sum,mesh)=>sum+mesh.getTotalIndices()/3,0);
    if(!meshes.length||meshes.length>6||triangles!==tile.triangles)throw new Error('architecture-geometry-budget');
    for(const mesh of meshes){
      const role=mesh.material?.name as ArchitectureRole;
      if(!ROLES.includes(role))throw new Error('architecture-material-role');
      mesh.material=pool.materials[role];mesh.isPickable=false;mesh.receiveShadows=true;
      mesh.metadata={architectureDetail:true,architectureTile:tile.id,role};
    }
    for(const material of container.materials)material.dispose();container.materials=[];
    container.addAllToScene();for(const mesh of container.meshes)mesh.freezeWorldMatrix();
    const bounds={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
    for(const mesh of meshes){mesh.computeWorldMatrix(true);const box=mesh.getBoundingInfo().boundingBox;
      bounds.minX=Math.min(bounds.minX,box.minimumWorld.x);bounds.maxX=Math.max(bounds.maxX,box.maximumWorld.x);bounds.minZ=Math.min(bounds.minZ,box.minimumWorld.z);bounds.maxZ=Math.max(bounds.maxZ,box.maximumWorld.z);
    }
    if((Object.keys(bounds) as Array<keyof typeof bounds>).some(key=>Math.abs(bounds[key]-tile.bounds[key])>.05))throw new Error('architecture-world-bounds');
    const owned=container;let disposed=false;
    return {meshes,stats:{id:tile.id,buildings:tile.buildings,facades:tile.facades,triangles,bytes:tile.bytes},setEnabled(visible){if(!disposed)for(const mesh of meshes)mesh.setEnabled(visible);},dispose(){if(disposed)return;disposed=true;owned.dispose();}};
  }catch(error){container?.dispose();throw error;}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
