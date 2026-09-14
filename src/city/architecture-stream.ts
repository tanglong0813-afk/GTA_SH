import type {Scene} from '@babylonjs/core/scene.js';
import type {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import type {CityData} from './types.ts';
import type {ArchitectureManifest} from './architecture-types.ts';
import {createArchitectureMaterials,loadArchitectureTile,validateArchitectureManifest} from './architecture-tile.ts';
import {createSpatialStream} from './spatial-stream.ts';

/** Optional detail failure leaves the original city's complete geometry and collision intact. */
export async function loadArchitectureManifest(city:CityData,signal?:AbortSignal):Promise<{data:ArchitectureManifest|null;error:string|null}>{
 const abort=new AbortController(),cancel=()=>abort.abort(),timer=setTimeout(cancel,15000);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)abort.abort();
 try{
  const response=await fetch('/architecture/manifest.json',{signal:abort.signal});if(!response.ok)throw Error(`街区细节清单 HTTP ${response.status}`);
  const value:unknown=await response.json();if(!validateArchitectureManifest(value,city))throw Error('街区细节清单与城市来源或预算不匹配');
  return{data:value,error:null};
 }catch(error){if(signal?.aborted)throw new DOMException('Aborted','AbortError');return{data:null,error:error instanceof Error?error.message:String(error)};}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}

export function createArchitectureStream(scene:Scene,manifest:ArchitectureManifest,callbacks:{onAdded?:(meshes:Mesh[])=>void;onRemoved?:(meshes:Mesh[])=>void;onChanged?:()=>void}={}){
 const pool=createArchitectureMaterials(scene);
 const stream=createSpatialStream(manifest.tiles,(tile,signal)=>loadArchitectureTile(scene,tile,pool,signal),{
  showRadius:700,prefetchRadius:1050,unloadRadius:1500,maxResident:12,
  onAdded:(_tile,asset)=>callbacks.onAdded?.(asset.meshes),onRemoved:(_tile,asset)=>callbacks.onRemoved?.(asset.meshes),onVisibilityChanged:callbacks.onChanged,
 });
 let disposed=false;
 return{
  materialPool:pool,
  update(focus:{x:number;z:number},enabled=true){stream.update(focus,enabled);},
  setMode:pool.setMode,retry:stream.retryFailures,whenIdle:stream.whenIdle,
  get meshes(){return[...stream.entries.values()].filter(row=>row.visible).flatMap(row=>row.asset.meshes);},
  get stats(){const visible=[...stream.entries.values()].filter(row=>row.visible);return{...stream.stats,totalBuildings:manifest.totals.buildings,buildings:visible.reduce((sum,row)=>sum+row.asset.stats.buildings,0),facades:visible.reduce((sum,row)=>sum+row.asset.stats.facades,0),triangles:visible.reduce((sum,row)=>sum+row.asset.stats.triangles,0),meshes:visible.reduce((sum,row)=>sum+row.asset.meshes.length,0),windows:0,signs:0};},
  dispose(){if(disposed)return;disposed=true;stream.dispose();pool.dispose();},
 };
}
