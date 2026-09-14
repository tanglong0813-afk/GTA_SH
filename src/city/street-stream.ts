import type {Scene} from '@babylonjs/core/scene.js';
import type {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import type {StreetManifest,StreetSite} from './architecture-types.ts';
import {createArchitectureMaterials,type ArchitectureMaterialPool} from './architecture-tile.ts';
import {createStreetCollision,createStreetTile} from './street-sites.ts';
import {createSpatialStream} from './spatial-stream.ts';

export function createCityStreetStream(scene:Scene,data:StreetManifest,heightAt:(x:number,z:number)=>number,sharedPool?:ArchitectureMaterialPool,callbacks:{onAdded?:(meshes:Mesh[])=>void;onRemoved?:(meshes:Mesh[])=>void;onChanged?:()=>void}={}){
 const groups=new Map<string,{id:string;x:number;z:number;bytes:number;sites:StreetSite[]}>();
 for(const site of data.sites){const ix=Math.floor(site.x/640),iz=Math.floor(site.z/640),id=`${ix}_${iz}`,group=groups.get(id)??{id,x:ix*640+320,z:iz*640+320,bytes:0,sites:[]};group.sites.push(site);groups.set(id,group);}
 const pool=sharedPool??createArchitectureMaterials(scene),collision=createStreetCollision(data.sites,heightAt);
 const stream=createSpatialStream([...groups.values()],async(tile,signal)=>{if(signal.aborted)throw new DOMException('Aborted','AbortError');return createStreetTile(scene,tile.sites,pool,heightAt);},{maxResident:12,onAdded:(_tile,asset)=>callbacks.onAdded?.(asset.meshes),onRemoved:(_tile,asset)=>callbacks.onRemoved?.(asset.meshes),onVisibilityChanged:callbacks.onChanged});
 let disposed=false;
 return{update:stream.update,blocked:collision.blocked,setMode:pool.setMode,
  get meshes(){return[...stream.entries.values()].filter(row=>row.visible).flatMap(row=>row.asset.meshes);},
  get stats(){const rows=[...stream.entries.values()].filter(row=>row.visible);return{...stream.stats,totalSites:data.sites.length,visibleSites:rows.reduce((sum,row)=>sum+row.asset.stats.sites,0),visibleShelters:rows.reduce((sum,row)=>sum+row.asset.stats.shelters,0),triangles:rows.reduce((sum,row)=>sum+row.asset.stats.triangles,0)};},
  dispose(){if(disposed)return;disposed=true;stream.dispose();if(!sharedPool)pool.dispose();},
 };
}
