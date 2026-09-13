import {BackgroundMaterial} from '@babylonjs/core/Materials/Background/backgroundMaterial.js';
import {HDRCubeTexture} from '@babylonjs/core/Materials/Textures/hdrCubeTexture.js';
import {HDRFiltering} from '@babylonjs/core/Materials/Textures/Filtering/hdrFiltering.js';
import {RawCubeTexture} from '@babylonjs/core/Materials/Textures/rawCubeTexture.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Texture} from '@babylonjs/core/Materials/Textures/texture.js';
import {Layer} from '@babylonjs/core/Layers/layer.js';
import {Constants} from '@babylonjs/core/Engines/constants.js';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder.js';
import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {Color3} from '@babylonjs/core/Maths/math.color.js';
import {SphericalPolynomial} from '@babylonjs/core/Maths/sphericalPolynomial.js';
import type {Scene} from '@babylonjs/core/scene.js';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial.js';

export type EnvironmentMode='day'|'dusk'|'night';
export type EnvironmentState='loading'|'ready'|'failed';
export interface EnvironmentSource {url:string;bytes:number;sha256:string;rotation:number;cubeSize:number}
export const HDR_SOURCES:Record<EnvironmentMode,EnvironmentSource>={
  day:{url:'/environment/rustig_koppie_puresky_2k.hdr',bytes:4047254,sha256:'e70bf97a44982db07fb952b1f74c07e818649c2bbdfeb6ad4f98af7b4431a38f',rotation:-.5,cubeSize:256},
  dusk:{url:'/environment/belfast_sunset_puresky_2k.hdr',bytes:4563204,sha256:'273003109ca1cfb798ce6b96e09ac8440f763d0ef0c376bbe77492613540b4a3',rotation:-.3,cubeSize:256},
  night:{url:'/environment/rooftop_night_1k.hdr',bytes:1624479,sha256:'ae4b5c0ce8ad9e69be22ab485197bec8e90a40205e76ea1a1f491c74fb554500',rotation:.65,cubeSize:128},
};
interface Disposable {dispose():void}
/** Loading has an independent deadline even when a decoder ignores cancellation. */
export function createEnvironmentLoadSet<T extends Disposable>(load:(mode:EnvironmentMode,signal:AbortSignal)=>Promise<T>,options:{timeoutMs?:number;onChange?:()=>void}={}){
  const modes:EnvironmentMode[]=['day','dusk','night'];
  const entries=new Map(modes.map(mode=>[mode,{state:'loading' as EnvironmentState,value:null as T|null,controller:new AbortController()}]));
  let disposed=false,resolveReady!:()=>void;
  const ready=new Promise<void>(resolve=>{resolveReady=resolve;});
  const finish=()=>{if([...entries.values()].every(entry=>entry.state!=='loading')){clearTimeout(timer);resolveReady();}};
  const timer=setTimeout(()=>{
    for(const entry of entries.values())if(entry.state==='loading'){entry.state='failed';entry.controller.abort();}
    options.onChange?.();finish();
  },Math.max(1,Math.min(20000,options.timeoutMs??20000)));
  for(const mode of modes){
    const entry=entries.get(mode)!;
    let task:Promise<T>;
    try{task=load(mode,entry.controller.signal);}catch(error){task=Promise.reject(error);}
    void task.then(value=>{
      if(disposed||entry.state!=='loading'){value.dispose();return;}
      entry.value=value;entry.state='ready';options.onChange?.();finish();
    },()=>{if(entry.state==='loading'){entry.state='failed';options.onChange?.();finish();}});
  }
  return {ready,get(mode:EnvironmentMode){return disposed?null:entries.get(mode)!.value;},state(mode:EnvironmentMode){return entries.get(mode)!.state;},dispose(){
    if(disposed)return;disposed=true;clearTimeout(timer);
    for(const entry of entries.values()){
      entry.controller.abort();entry.value?.dispose();entry.value=null;entry.state='failed';
    }
    resolveReady();
  }};
}
export async function fetchEnvironmentBytes(source:EnvironmentSource,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<Uint8Array<ArrayBuffer>>{
  const response=await fetcher(source.url,{signal,cache:'force-cache'});
  if(!response.ok)throw new Error(`HDR HTTP ${response.status}`);
  if(!response.body)throw new Error('HDR response has no body');
  const declared=response.headers.get('content-length');
  if(declared&&Number(declared)>source.bytes)throw new Error('HDR body size is too large');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let count=0;
  const abort=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
  try{
    while(true){
      signal.throwIfAborted();const result=await reader.read();if(result.done)break;
      count+=result.value.byteLength;
      if(count>source.bytes){await reader.cancel();throw new Error('HDR body size is too large');}
      chunks.push(result.value);
    }
  }finally{signal.removeEventListener('abort',abort);reader.releaseLock();}
  signal.throwIfAborted();if(count!==source.bytes)throw new Error('HDR source size mismatch');
  const bytes=new Uint8Array(count);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  if(!/^#\?(RADIANCE|RGBE)/.test(new TextDecoder().decode(bytes.subarray(0,16))))throw new Error('Invalid Radiance HDR header');
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const actual=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,'0')).join('');
  signal.throwIfAborted();if(actual!==source.sha256)throw new Error('HDR source digest mismatch');
  return bytes;
}

type EnvironmentPair={environment:HDRCubeTexture|RawCubeTexture;sky:HDRCubeTexture|RawCubeTexture;dispose():void};

async function loadHDR(scene:Scene,mode:EnvironmentMode,signal:AbortSignal):Promise<EnvironmentPair>{
  const source=HDR_SOURCES[mode],bytes=await fetchEnvironmentBytes(source,signal);
  signal.throwIfAborted();
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
  return new Promise<EnvironmentPair>((resolve,reject)=>{
    let texture:HDRCubeTexture|null=null,finished=false,filtering=false,aborted=false;
    const cleanup=()=>{signal.removeEventListener('abort',abort);URL.revokeObjectURL(url);};
    const fail=(error:unknown)=>{if(finished)return;finished=true;cleanup();texture?.dispose();reject(error);};
    const abort=()=>{
      aborted=true;
      if(!filtering)fail(new DOMException('HDR load aborted','AbortError'));
      // An in-flight GPU filter is allowed to settle, then its result is discarded.
      // The independent load-set deadline already settles public ready immediately.
    };
    signal.addEventListener('abort',abort,{once:true});
    const loaded=async()=>{
      if(finished||!texture)return;
      try{
        if(aborted||signal.aborted||scene.isDisposed)throw new DOMException('HDR load aborted','AbortError');
        filtering=true;await new HDRFiltering(scene.getEngine(),{quality:64}).prefilter(texture);filtering=false;
        if(aborted||signal.aborted||scene.isDisposed)throw new DOMException('HDR load aborted','AbortError');
        const environment=texture,sky=texture.clone();
        environment.name=`urban-${mode}-hdr`;environment.rotationY=source.rotation;
        sky.name=`urban-${mode}-visible-hdr`;sky.coordinatesMode=Texture.SKYBOX_MODE;sky.rotationY=source.rotation;
        let disposed=false;finished=true;cleanup();
        resolve({environment,sky,dispose(){if(disposed)return;disposed=true;sky.dispose();environment.dispose();}});
      }catch(error){filtering=false;fail(error);}
    };
    try{
      // Preserve source HDR radiance. Display exposure and ACES own highlight handling.
      texture=new HDRCubeTexture(url,scene,source.cubeSize,false,true,false,false,()=>{void loaded();},message=>fail(new Error(message??'HDR decode failed')));
      if(signal.aborted)abort();
    }catch(error){fail(error);}
  });
}

const FALLBACKS:Record<EnvironmentMode,{sky:Color3;horizon:Color3;ground:Color3}>={
  day:{sky:new Color3(.3,.52,.73),horizon:new Color3(.70,.78,.83),ground:new Color3(.19,.20,.18)},
  dusk:{sky:new Color3(.18,.24,.37),horizon:new Color3(.54,.40,.34),ground:new Color3(.10,.11,.13)},
  night:{sky:new Color3(.016,.027,.052),horizon:new Color3(.044,.061,.094),ground:new Color3(.018,.024,.035)},
};
function fallbackPair(scene:Scene,mode:EnvironmentMode):EnvironmentPair{
  const palette=FALLBACKS[mode],size=16;
  const faces=Array.from({length:6},(_,face)=>{
    const pixels=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const altitude=face===2?1:face===3?-1:1-y/(size-1)*2;
      const color=Color3.Lerp(palette.horizon,altitude>=0?palette.sky:palette.ground,Math.abs(altitude));
      pixels.set([color.r*255,color.g*255,color.b*255,255],(y*size+x)*4);
    }
    return pixels;
  });
  const make=()=>new RawCubeTexture(scene,faces,size,Constants.TEXTUREFORMAT_RGBA,Constants.TEXTURETYPE_UNSIGNED_BYTE,true,false,Texture.TRILINEAR_SAMPLINGMODE);
  const environment=make(),sky=make();environment.name=`urban-${mode}-fallback-ibl`;sky.name=`urban-${mode}-fallback-sky`;
  environment.gammaSpace=true;sky.gammaSpace=true;sky.coordinatesMode=Texture.SKYBOX_MODE;
  const polynomial=new SphericalPolynomial();polynomial.addAmbient(palette.horizon.toLinearSpace().scale(.45));environment.sphericalPolynomial=polynomial;
  let disposed=false;return {environment,sky,dispose(){if(disposed)return;disposed=true;sky.dispose();environment.dispose();}};
}

export function createUrbanEnvironment(scene:Scene){
  let mode:EnvironmentMode='day',disposed=false;
  const previous=scene.environmentTexture;
  // Created before city materials, so the default opaque material sort draws sky first.
  const skyMaterial=new BackgroundMaterial('urban-sky-material',scene);
  skyMaterial.transparencyMode=BackgroundMaterial.MATERIAL_OPAQUE;skyMaterial.backFaceCulling=false;
  skyMaterial.disableDepthWrite=true;skyMaterial.maxSimultaneousLights=0;skyMaterial.useRGBColor=false;skyMaterial.reflectionBlur=0;
  const sky=MeshBuilder.CreateBox('urban-environment-sky',{size:40000,sideOrientation:Mesh.BACKSIDE},scene);
  sky.material=skyMaterial;sky.isPickable=false;sky.infiniteDistance=true;sky.applyFog=false;sky.receiveShadows=false;
  sky.metadata={shadowCaster:false,environmentSky:true};
  const nightPixels=new Uint8Array(4*128*3);
  for(let y=0;y<128;y++)for(let x=0;x<4;x++){
    const t=y/127;nightPixels.set([Math.round(27-17*t),Math.round(44-25*t),Math.round(69-34*t)],(y*4+x)*3);
  }
  const nightTexture=new RawTexture(nightPixels,4,128,Constants.TEXTUREFORMAT_RGB,scene,false,false,Texture.BILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_UNSIGNED_BYTE);
  nightTexture.name='urban-night-gradient-display';nightTexture.wrapU=nightTexture.wrapV=Texture.CLAMP_ADDRESSMODE;
  const nightSky=new Layer('urban-night-sky-gradient',null,scene,true);nightSky.texture=nightTexture;nightSky.alphaBlendingMode=Constants.ALPHA_DISABLE;nightSky.isEnabled=false;
  const fallback=Object.fromEntries((['day','dusk','night'] as const).map(m=>[m,fallbackPair(scene,m)])) as Record<EnvironmentMode,EnvironmentPair>;
  const apply=()=>{
    if(disposed)return;
    const pair=loads.get(mode)??fallback[mode];scene.environmentTexture=pair.environment;
    sky.setEnabled(mode!=='night');nightSky.isEnabled=mode==='night';
    skyMaterial.reflectionTexture=pair.sky;
    skyMaterial.primaryColor.set(mode==='day'?.78:mode==='dusk'?.48:1,mode==='day'?.88:mode==='dusk'?.48:1,mode==='day'?1:mode==='dusk'?.50:1);
  };
  const loads=createEnvironmentLoadSet((m,signal)=>loadHDR(scene,m,signal),{onChange:apply});
  apply();
  return {ready:loads.ready,setMode(next:EnvironmentMode){mode=next;apply();},get readyForMode(){return !disposed&&loads.state(mode)==='ready';},
    get modeDescription(){return disposed?'disposed':`${mode}:${loads.state(mode)==='ready'?'hdr':'fallback'}`;},dispose(){
      if(disposed)return;disposed=true;
      const owned=[...Object.values(fallback).map(p=>p.environment),...(['day','dusk','night'] as const).map(m=>loads.get(m)?.environment)];
      if(owned.some(texture=>texture===scene.environmentTexture))scene.environmentTexture=previous;
      nightSky.dispose();sky.dispose();skyMaterial.dispose(false,false);loads.dispose();for(const pair of Object.values(fallback))pair.dispose();
    }};
}
