import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { CityData } from './types.ts';
import type { ArchitectureRole, StreetManifest, StreetSite } from './architecture-types.ts';
import type { ArchitectureMaterialPool } from './architecture-tile.ts';

type HeightAt=(x:number,z:number)=>number;
export function validateStreetManifest(value:unknown,city:CityData):value is StreetManifest{
 const m=value as StreetManifest;
 if(!m||m.schemaVersion!==1||m.meta?.citySourceSha256!==city.meta.source.sha256||m.meta?.projection!==city.meta.projection||JSON.stringify(m.meta?.originWgs84)!==JSON.stringify(city.meta.originWgs84)||!Array.isArray(m.sites)||m.sites.length>1000)return false;
 const ids=new Set<string>();
 return m.sites.every(s=>{
  if(!s||typeof s.id!=='string'||ids.has(s.id)||!/^node\/\d+$/.test(s.sourceId)||!['bench','bus-stop'].includes(s.kind)||typeof s.name!=='string'||s.name.length>100||typeof s.roadName!=='string'||typeof s.shelter!=='boolean'||s.placementSource!=='osm-adapted'||s.modelSource!=='authored')return false;
  ids.add(s.id);
  return [s.x,s.z,s.sourceX,s.sourceZ,s.yaw].every(Number.isFinite)&&Math.hypot(s.x-s.sourceX,s.z-s.sourceZ)<=12.01&&Math.abs(s.yaw)<=Math.PI*2;
 });
}
export async function loadStreetManifest(city:CityData,signal?:AbortSignal):Promise<{data:StreetManifest|null;error:string|null}>{
 const request=new AbortController(),cancel=()=>request.abort(),timer=setTimeout(cancel,15000);
 signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)request.abort();
 try{
  const response=await fetch('/architecture/streets.json',{signal:request.signal});if(!response.ok)throw new Error(`street-manifest-http-${response.status}`);
  const value:unknown=await response.json();if(!validateStreetManifest(value,city))throw new Error('street-manifest-invalid');
  return {data:value,error:null};
 }catch(error){if(signal?.aborted)throw new DOMException('Aborted','AbortError');return {data:null,error:error instanceof Error?error.message:String(error)};}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
/** All source sites are indexed once; tile unload never removes a collider. */
export function createStreetCollision(sites:StreetSite[],heightAt:HeightAt=()=>0){
 const cells=new Map<string,StreetSite[]>();
 for(const site of sites){const key=`${Math.floor(site.x/32)}:${Math.floor(site.z/32)}`;const cell=cells.get(key)??[];cell.push(site);cells.set(key,cell);}
 return {blocked(x:number,z:number,y=0,radius=0){
  if(![x,z,y,radius].every(Number.isFinite))return true;
  for(let ix=-1;ix<=1;ix++)for(let iz=-1;iz<=1;iz++)for(const site of cells.get(`${Math.floor(x/32)+ix}:${Math.floor(z/32)+iz}`)??[]){
   const dy=y-heightAt(site.x,site.z);if(dy<-.2||dy>(site.kind==='bench'?1.2:3.3))continue;
   const dx=x-site.x,dz=z-site.z,c=Math.cos(site.yaw),s=Math.sin(site.yaw),u=dx*c-dz*s,v=dx*s+dz*c;
   if(site.kind==='bench'){if(Math.abs(u)<1.02+radius&&Math.abs(v)<.40+radius)return true;}
   else if(Math.abs(u)<.40+radius&&Math.abs(v)<.22+radius||site.shelter&&Math.abs(u)<1.76+radius&&v> -1.98-radius&&v<.14+radius)return true;
  }
  return false;
 },count:sites.length};
}
type Point=[number,number,number];
type Batch={positions:number[];normals:number[];colors:number[];indices:number[]};
export function createStreetTile(scene:Scene,sites:StreetSite[],pool:ArchitectureMaterialPool,heightAt:HeightAt=()=>0,options:{labels?:boolean}={}){
 const batches=new Map<ArchitectureRole,Batch>(),meshes:Mesh[]=[],ownMaterials:PBRMaterial[]=[],textures:DynamicTexture[]=[];
 const world=(site:StreetSite,p:Point):Point=>[site.x+p[0]*Math.cos(site.yaw)+p[2]*Math.sin(site.yaw),heightAt(site.x,site.z)+p[1],site.z-p[0]*Math.sin(site.yaw)+p[2]*Math.cos(site.yaw)];
 const quad=(site:StreetSite,role:ArchitectureRole,points:Point[],normal:Point,tint:Point=[1,1,1])=>{
  let batch=batches.get(role);if(!batch){batch={positions:[],normals:[],colors:[],indices:[]};batches.set(role,batch);}
  const n:Point=[normal[0]*Math.cos(site.yaw)+normal[2]*Math.sin(site.yaw),normal[1],-normal[0]*Math.sin(site.yaw)+normal[2]*Math.cos(site.yaw)];
  const vertex=points.map(p=>world(site,p)),offset=batch.positions.length/3;
  for(const p of vertex){batch.positions.push(...p);batch.normals.push(...n);batch.colors.push(...tint,1);}
  const [a,b,c]=vertex,ab=b.map((q,i)=>q-a[i]),ac=c.map((q,i)=>q-a[i]);
  const positive=(ab[1]*ac[2]-ab[2]*ac[1])*n[0]+(ab[2]*ac[0]-ab[0]*ac[2])*n[1]+(ab[0]*ac[1]-ab[1]*ac[0])*n[2]>=0;
  for(const i of positive?[0,1,2,0,2,3]:[0,2,1,0,3,2])batch.indices.push(offset+i);
 };
 const box=(site:StreetSite,role:ArchitectureRole,a:Point,b:Point,tint:Point=[1,1,1])=>{
  const [l,lo,back]=a,[r,hi,front]=b;
  quad(site,role,[[l,lo,front],[r,lo,front],[r,hi,front],[l,hi,front]],[0,0,1],tint);
  quad(site,role,[[r,lo,back],[l,lo,back],[l,hi,back],[r,hi,back]],[0,0,-1],tint);
  quad(site,role,[[l,lo,back],[l,lo,front],[l,hi,front],[l,hi,back]],[-1,0,0],tint);
  quad(site,role,[[r,lo,front],[r,lo,back],[r,hi,back],[r,hi,front]],[1,0,0],tint);
  quad(site,role,[[l,hi,front],[r,hi,front],[r,hi,back],[l,hi,back]],[0,1,0],tint);
  quad(site,role,[[l,lo,back],[r,lo,back],[r,lo,front],[l,lo,front]],[0,-1,0],tint);
 };
 const bench=(site:StreetSite,zOffset=0)=>{
  for(const x of [-.78,.78])box(site,'frame',[x-.045,.03,zOffset-.24],[x+.045,.46,zOffset+.25]);
  for(let i=0;i<5;i++)box(site,'stone',[-.94,.45,zOffset-.29+i*.115],[.94,.51,zOffset-.20+i*.115],[.60,.43,.29]);
  for(const x of [-.78,.78])box(site,'frame',[x-.04,.40,zOffset-.31],[x+.04,1.02,zOffset-.26]);
  for(let i=0;i<4;i++)box(site,'stone',[-.94,.62+i*.11,zOffset-.34],[.94,.70+i*.11,zOffset-.27],[.60,.43,.29]);
  for(const x of [-.95,.95])box(site,'metal',[x-.024,.65,zOffset-.25],[x+.024,.70,zOffset+.24]);
 };
 for(const site of sites){
  if(site.kind==='bench'){bench(site);continue;}
  box(site,'frame',[-.055,.02,-.055],[.055,3.02,.055]);
  box(site,'stone',[-.36,1.78,-.065],[.36,3.10,.065],[.72,.84,.76]);
  box(site,'frame',[-.375,3.08,-.075],[.375,3.14,.075]);
  if(site.shelter){
   for(const x of [-1.60,1.60])box(site,'frame',[x-.06,.02,-1.77],[x+.06,2.67,-1.65]);
   box(site,'roof',[-1.75,2.66,-1.95],[1.75,2.81,.10]);
   box(site,'metal',[-1.75,2.64,.02],[1.75,2.81,.12]);
   box(site,'glass',[-1.52,.55,-1.73],[1.52,2.53,-1.68]);
   bench(site,-1.30);
  }
 }
 for(const [role,batch] of batches){
  const mesh=new Mesh(`street-detail-${role}`,scene),vertex=new VertexData();Object.assign(vertex,batch);vertex.applyToMesh(mesh);
  mesh.material=pool.materials[role];mesh.isPickable=false;mesh.receiveShadows=true;mesh.metadata={streetDetail:true,role};mesh.freezeWorldMatrix();meshes.push(mesh);
 }
 const labels=sites.filter(s=>s.kind==='bus-stop').slice(0,32);
 if(options.labels!==false&&labels.length){
  const atlas=new DynamicTexture('street-source-labels',{width:1024,height:1024},scene,true,Texture.TRILINEAR_SAMPLINGMODE),ctx=atlas.getContext() as CanvasRenderingContext2D;
  atlas.gammaSpace=true;atlas.hasAlpha=false;ctx.fillStyle='#D6E0D5';ctx.fillRect(0,0,1024,1024);
  const positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[];
  labels.forEach((site,index)=>{
   const col=index%8,row=Math.floor(index/8),cx=col*128+64,cy=row*256;
   ctx.fillStyle='#275545';ctx.fillRect(col*128+5,cy+6,118,42);ctx.fillStyle='#FFFFFF';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 23px "Microsoft YaHei",sans-serif';ctx.fillText('公交',cx,cy+28);
   ctx.fillStyle='#26392F';let font=20;const chars=[...(site.name||'公交站')],chunks=[];for(let i=0;i<chars.length;i+=5)chunks.push(chars.slice(i,i+5).join(''));
   font=Math.min(font,Math.floor(130/Math.max(1,chunks.length)));ctx.font=`${font}px "Microsoft YaHei",sans-serif`;
   chunks.forEach((line,i)=>ctx.fillText(line,cx,cy+77+i*(font+6),116));
   ctx.font='13px "Microsoft YaHei",sans-serif';ctx.fillStyle='#587466';ctx.fillText(site.roadName.slice(0,9),cx,cy+223,116);
   const normal:Point=[Math.sin(site.yaw),0,Math.cos(site.yaw)],base=positions.length/3;
   for(const [u,y,tu,tv] of [[-.34,1.80,1,1],[.34,1.80,0,1],[.34,3.07,0,0],[-.34,3.07,1,0]]){
    positions.push(...world(site,[u,y,.067]));normals.push(...normal);uvs.push((col+tu)/8,(row+tv)/4);
   }
   indices.push(base,base+1,base+2,base,base+2,base+3);
  });
  atlas.update(false);textures.push(atlas);
  const material=new PBRMaterial('street-labels',scene);material.albedoTexture=atlas;material.albedoColor=Color3.White();material.metallic=0;material.roughness=.85;material.useLogarithmicDepth=true;material.backFaceCulling=false;ownMaterials.push(material);
  const mesh=new Mesh('street-source-labels',scene),vertex=new VertexData();Object.assign(vertex,{positions,normals,uvs,indices});vertex.applyToMesh(mesh);mesh.material=material;mesh.isPickable=false;mesh.receiveShadows=true;mesh.freezeWorldMatrix();meshes.push(mesh);
 }
 let disposed=false;
 return {meshes,stats:{sites:sites.length,busStops:sites.filter(s=>s.kind==='bus-stop').length,benches:sites.filter(s=>s.kind==='bench').length,shelters:sites.filter(s=>s.shelter).length,triangles:meshes.reduce((sum,m)=>sum+m.getTotalIndices()/3,0)},setEnabled(visible:boolean){if(!disposed)for(const mesh of meshes)mesh.setEnabled(visible);},dispose(){if(disposed)return;disposed=true;for(const mesh of meshes)mesh.dispose();for(const material of ownMaterials)material.dispose();for(const texture of textures)texture.dispose();}};
}
