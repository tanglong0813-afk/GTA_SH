import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {Material} from '@babylonjs/core/Materials/material.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Texture} from '@babylonjs/core/Materials/Textures/texture.js';
import {Color3} from '@babylonjs/core/Maths/math.color.js';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture.js';
import type {Scene} from '@babylonjs/core/scene.js';
import type {CityData,Point2} from './types.ts';
import type {LightingMode} from './look.ts';
import {GROUND_ROAD_Y} from './elevation-types.ts';

export interface RainPool{id:string;roadId:string;source:'authored';x:number;z:number;dx:number;dz:number;length:number;width:number;seed:number}
export interface RainLayout{pools:RainPool[];stats:{eligibleSegments:number;rejectedSlope:number;rejectedObstacle:number;accepted:number;source:'authored'}}
type Box=[number,number,number,number];
const CELL=128,MAX_VISIBLE=160,STEPS=12;
const hash=(text:string)=>{let n=2166136261;for(let i=0;i<text.length;i++)n=Math.imul(n^text.charCodeAt(i),16777619);return n>>>0;};
const random=(seed:number)=>{const n=Math.sin(seed*.0137+17.19)*43758.5453;return n-Math.floor(n);};
function bounds(ring:Point2[]):Box{const b:Box=[Infinity,Infinity,-Infinity,-Infinity];for(const p of ring){b[0]=Math.min(b[0],p[0]);b[1]=Math.min(b[1],p[1]);b[2]=Math.max(b[2],p[0]);b[3]=Math.max(b[3],p[1]);}return b;}
const overlap=(a:Box,b:Box)=>a[0]<=b[2]&&b[0]<=a[2]&&a[1]<=b[3]&&b[1]<=a[3];
function inRing(p:Point2,r:Point2[]):boolean{let inside=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
function crosses(a:Point2,b:Point2,c:Point2,d:Point2){const cross=(p:Point2,q:Point2,r:Point2)=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);return cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0;}
function patchPoint(p:RainPool,t:number,side:number,apron=1):Point2{
 const taper=Math.pow(Math.max(0,Math.sin(Math.PI*t)),.48),phase=random(p.seed+53)*6.28;
 const width=p.width*apron*taper*(.74+.14*Math.sin(t*17+phase+side)+.1*Math.sin(t*31+phase));
 const bend=p.width*.13*Math.sin(t*9+phase)*taper,along=(t-.5)*p.length,lateral=bend+side*width;
 return[p.x+p.dx*along-p.dz*lateral,p.z+p.dz*along+p.dx*lateral];
}
export function puddleOutline(p:RainPool,apron=1):Point2[]{const ring:Point2[]=[];for(let i=0;i<=STEPS;i++)ring.push(patchPoint(p,i/STEPS,-1,apron));for(let i=STEPS;i>=0;i--)ring.push(patchPoint(p,i/STEPS,1,apron));return ring;}

/** Estimated residual rain, kept within actual ground roads and away from all source land-use obstacles. */
export function generateRainLayout(data:CityData,heightAt:(x:number,z:number)=>number):RainLayout{
 const pools:RainPool[]=[],stats:RainLayout['stats']={eligibleSegments:0,rejectedSlope:0,rejectedObstacle:0,accepted:0,source:'authored'};
 type Polygon={rings:Point2[][];box:Box};const cells=new Map<string,Polygon[]>();
 for(const area of [...data.water,...data.green,...data.buildings.filter(b=>b.minHeight<2)]){if(!area.rings[0]?.length)continue;const polygon={rings:area.rings,box:bounds(area.rings[0])},b=polygon.box;for(let x=Math.floor(b[0]/CELL);x<=Math.floor(b[2]/CELL);x++)for(let z=Math.floor(b[1]/CELL);z<=Math.floor(b[3]/CELL);z++){const key=x+','+z,row=cells.get(key)??[];row.push(polygon);cells.set(key,row);}}
 const clear=(ring:Point2[])=>{const box=bounds(ring),near=new Set<Polygon>();for(let x=Math.floor(box[0]/CELL);x<=Math.floor(box[2]/CELL);x++)for(let z=Math.floor(box[1]/CELL);z<=Math.floor(box[3]/CELL);z++)for(const p of cells.get(x+','+z)??[])near.add(p);
  for(const p of near){if(!overlap(box,p.box))continue;if(ring.some(q=>inRing(q,p.rings[0])&&!p.rings.slice(1).some(h=>inRing(q,h))))return false;for(const boundary of p.rings){if(boundary.some(q=>inRing(q,ring)))return false;for(let a=0;a<boundary.length;a++){const c=boundary[a],d=boundary[(a+1)%boundary.length];if(!overlap(box,bounds([c,d])))continue;for(let b=0;b<ring.length;b++)if(crosses(c,d,ring[b],ring[(b+1)%ring.length]))return false;}}}return true;};
 const occupied=new Map<string,RainPool[]>(),outlines=new Map<RainPool,Point2[]>();
 for(const road of data.roads){if(road.bridge||road.tunnel||road.layer!==0||road.kind.endsWith('_link')||road.width<4||['footway','path','steps','cycleway','pedestrian','construction'].includes(road.kind))continue;
  for(let i=1;i<road.points.length;i++){const a=road.points[i-1],b=road.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);if(length<16)continue;stats.eligibleSegments++;const dx=(b[0]-a[0])/length,dz=(b[1]-a[1])/length,slots=Math.max(1,Math.floor(length/70));
   for(let slot=0;slot<slots;slot++)for(const side of [-1,1]){const seed=hash(`${road.id}/${i}/${slot}/${side}`),centre=(slot+.35+random(seed)*.3)/slots,patchLength=Math.min(26,length/slots*.54)*(0.7+.3*random(seed+1)),width=Math.min(1.1,road.width*.075),offset=side*(road.width*.5-width*1.4-.25);
    const p:RainPool={id:`rain-${seed}`,roadId:road.id,source:'authored',x:a[0]+dx*length*centre-dz*offset,z:a[1]+dz*length*centre+dx*offset,dx,dz,length:patchLength,width,seed};const ring=puddleOutline(p,1.15),samples=[...ring,[p.x,p.z]as Point2];
    const heights=samples.map(q=>heightAt(q[0],q[1])),gradient=Math.hypot(heightAt(p.x+2,p.z)-heightAt(p.x-2,p.z),heightAt(p.x,p.z+2)-heightAt(p.x,p.z-2))/4;
    if(!heights.every(Number.isFinite)||Math.max(...heights.map(Math.abs))>.035||Math.max(...heights)-Math.min(...heights)>.025||!Number.isFinite(gradient)||gradient>.008){stats.rejectedSlope++;continue;}
    if(!clear(ring)){stats.rejectedObstacle++;continue;}let collides=false;const ix=Math.floor(p.x/CELL),iz=Math.floor(p.z/CELL),box=bounds(ring);for(let x=ix-1;x<=ix+1;x++)for(let z=iz-1;z<=iz+1;z++)for(const other of occupied.get(x+','+z)??[]){if(Math.hypot(other.x-p.x,other.z-p.z)>(p.length+other.length)*.5+p.width+other.width)continue;const old=outlines.get(other)!;if(!overlap(box,bounds(old)))continue;if(ring.some(point=>inRing(point,old))||old.some(point=>inRing(point,ring))||ring.some((a,i)=>old.some((b,j)=>crosses(a,ring[(i+1)%ring.length],b,old[(j+1)%old.length])))){collides=true;break;}}if(collides)continue;
    pools.push(p);outlines.set(p,ring);const key=ix+','+iz,row=occupied.get(key)??[];row.push(p);occupied.set(key,row);
   }
  }
 }
 stats.accepted=pools.length;return{pools,stats};
}

export function createRainPuddles(scene:Scene,data:CityData,heightAt:(x:number,z:number)=>number,mirror:BaseTexture|null){
 const start=performance.now(),layout=generateRainLayout(data,heightAt),normalPixels=new Uint8Array(64*64*3);for(let z=0;z<64;z++)for(let x=0;x<64;x++){const i=(z*64+x)*3;normalPixels[i]=Math.round(128+2*Math.sin(x*.6+z*.3));normalPixels[i+1]=Math.round(128+2*Math.sin(z*.7-x*.2));normalPixels[i+2]=255;}
 const normal=RawTexture.CreateRGBTexture(normalPixels,64,64,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE);normal.name='rain-fine-normal';normal.gammaSpace=false;normal.wrapU=normal.wrapV=Texture.WRAP_ADDRESSMODE;normal.level=.12;
 const wet=new PBRMaterial('rain-reflective-water',scene),film=new PBRMaterial('rain-darkened-asphalt',scene);
 for(const m of [wet,film]){m.useLogarithmicDepth=true;m.backFaceCulling=false;m.metallic=0;m.maxSimultaneousLights=2;m.transparencyMode=Material.MATERIAL_ALPHABLEND;m.enableSpecularAntiAliasing=true;}
 wet.albedoColor=new Color3(.025,.035,.04);wet.reflectionTexture=mirror;wet.roughness=.12;wet.indexOfRefraction=1.333;wet.bumpTexture=normal;film.albedoColor=new Color3(.012,.017,.021);film.roughness=.82;film.alpha=.25;
 const make=(name:string,m:PBRMaterial,order:number)=>{const mesh=new Mesh(name,scene);mesh.material=m;mesh.isPickable=false;mesh.hasVertexAlpha=true;mesh.alphaIndex=order;mesh.metadata={cityKind:'wet-road',shadowCaster:false,reflectionExcluded:true};mesh.setEnabled(false);return mesh;};
 const meshes=[make('rain-road-film',film,1),make('rain-road-pools',wet,2)]as const;
 let disposed=false,lastX=Infinity,lastZ=Infinity,lastHigh=false,shown=0,rebuilds=0,mode:LightingMode='day';
 const update=(focus:{x:number;z:number},height=4)=>{if(disposed||!Number.isFinite(focus.x)||!Number.isFinite(focus.z))return;const high=height>600;if(Math.hypot(focus.x-lastX,focus.z-lastZ)<45&&high===lastHigh)return;lastX=focus.x;lastZ=focus.z;lastHigh=high;const selected=high?[]:layout.pools.filter(p=>Math.hypot(p.x-focus.x,p.z-focus.z)<420).sort((a,b)=>Math.hypot(a.x-focus.x,a.z-focus.z)-Math.hypot(b.x-focus.x,b.z-focus.z)).slice(0,MAX_VISIBLE);shown=selected.length;
  for(const[mesh,apron]of[[meshes[0],true],[meshes[1],false]]as const){mesh.setEnabled(shown>0);if(!shown)continue;const v=new VertexData(),positions:number[]=[],normals:number[]=[],uvs:number[]=[],colors:number[]=[],indices:number[]=[];
   for(const p of selected){const offset=positions.length/3;for(let i=0;i<=STEPS;i++)for(let j=-1;j<=1;j++){const[x,z]=patchPoint(p,i/STEPS,j,apron?1.15:1);positions.push(Math.fround(x),GROUND_ROAD_Y+(apron?.005:.008),Math.fround(z));normals.push(0,1,0);uvs.push(x/2,z/2);colors.push(1,1,1,(j===0?1:.03)*(i===0||i===STEPS?0:1));}for(let i=0;i<STEPS;i++)for(let j=0;j<2;j++){const a=offset+i*3+j,b=a+3;for(const tri of[[a,a+1,b],[a+1,b+1,b]]){const[ia,ib,ic]=tri.map(index=>index*3),cross=(positions[ib+2]-positions[ia+2])*(positions[ic]-positions[ia])-(positions[ib]-positions[ia])*(positions[ic+2]-positions[ia+2]);if(cross>1e-8)indices.push(...tri);else if(cross< -1e-8)indices.push(tri[0],tri[2],tri[1]);}}}
   v.positions=positions;v.normals=normals;v.uvs=uvs;v.colors=colors;v.indices=indices;v.applyToMesh(mesh,true);mesh.refreshBoundingInfo();
  }rebuilds++;
 };
 const setMode=(next:LightingMode)=>{if(disposed||next===mode)return;mode=next;wet.alpha=mode==='day'?.72:.88;wet.roughness=mode==='day'?.14:.09;wet.environmentIntensity=mode==='night'?1.15:.85;};wet.alpha=.72;
 const initMs=performance.now()-start;
 return{meshes,update,setMode,get stats(){return{...layout.stats,shown,rebuilds,mode,activeTriangles:meshes.reduce((n,m)=>n+(m.isEnabled()?m.getTotalIndices()/3:0),0),extraLights:0,extraRenderTargets:0,initMs,disposed};},dispose(){if(disposed)return;disposed=true;for(const m of meshes)m.dispose(false,false);wet.dispose(false,false);film.dispose(false,false);normal.dispose();}};
}
