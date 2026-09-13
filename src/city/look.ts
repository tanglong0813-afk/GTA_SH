import { Constants } from '@babylonjs/core/Engines/constants.js';
import { GlowLayer } from '@babylonjs/core/Layers/glowLayer.js';
import { Layer } from '@babylonjs/core/Layers/layer.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { SphericalPolynomial } from '@babylonjs/core/Maths/sphericalPolynomial.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Node } from '@babylonjs/core/node.js';
import type { Observer } from '@babylonjs/core/Misc/observable.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { GeometryKind } from './geometry.ts';
import type { BuildingStyle } from './building-detail-types.ts';
import { createFacadePixels } from './city-facade-textures.ts';

export type LightingMode = 'day' | 'dusk' | 'night';
export interface CityLook {
  materials: Record<GeometryKind, StandardMaterial>;
  buildingMaterials: Record<BuildingStyle, StandardMaterial>;
  setMode(mode: LightingMode): void;
  getMode(): LightingMode;
  applyImportedMaterial(material: Material): void;
  registerGlowMeshes(meshes: readonly Mesh[]): void;
  readonly stats: Readonly<{glowEnabled:boolean;glowMeshes:number}>;
  dispose(): void;
}
const rgb = (hex: string) => Color3.FromHexString(hex);
const palettes: Record<LightingMode, Record<GeometryKind, string>> = {
  day: { building: '#FFFFFF', land: '#8D9388', water: '#517F8B', green: '#768A66', road: '#454C50', bridge: '#69747A' },
  dusk: { building: '#FFFFFF', land: '#777F7B', water: '#375F72', green: '#596F60', road: '#414A53', bridge: '#646E7B' },
  night: { building: '#DCE7F6', land: '#3B4658', water: '#142C45', green: '#334B48', road: '#263548', bridge: '#52657C' },
};
const skies:Record<LightingMode,{horizon:string;zenith:string;floor:string}>={
  day:{horizon:'#DCE6E6',zenith:'#8AB8D2',floor:'#777F7D'},
  dusk:{horizon:'#A09A9A',zenith:'#3E5578',floor:'#505867'},
  night:{horizon:'#172238',zenith:'#040916',floor:'#101B2A'},
};
function skyPixels(mode: LightingMode): Uint8Array {
  const pixels = new Uint8Array(4 * 128 * 3);
  const horizon=rgb(skies[mode].horizon),zenith=rgb(skies[mode].zenith);
  for (let y = 0; y < 128; y++) {
    const shade=Color3.Lerp(horizon,zenith,Math.pow(y/127,.8));
    for(let x=0;x<4;x++)pixels.set([shade.r*255,shade.g*255,shade.b*255],(y*4+x)*3);
  }
  return pixels;
}
function environmentPixels(mode: LightingMode): Uint8Array[] {
  const sky=rgb(skies[mode].zenith),floor=rgb(skies[mode].floor),horizon=rgb(skies[mode].horizon);
  return Array.from({length:6},(_,face)=>{
    const data=new Uint8Array(16*16*4);
    for(let y=0;y<16;y++)for(let x=0;x<16;x++){
      const altitude=face===2?1:face===3?-1:1-y/7.5;
      const color=Color3.Lerp(horizon,altitude>=0?sky:floor,Math.abs(altitude));
      // Ambient colour bands, never a claim of mirrored city geometry.
      if(mode==='night'&&Math.abs(altitude)<.35){
        const band=1-Math.abs(altitude)/.35;
        color.r+=band*(face%2?.018:.004);color.g+=band*(face%2?.004:.021);color.b+=band*.025;
      }
      data.set([color.r*255,color.g*255,color.b*255,255],(y*16+x)*4);
    }
    return data;
  });
}
type ImportedState={emission:Color3;glass:boolean;metal:boolean;logDepth:boolean;frozen:boolean;
  reflection:BaseTexture|null;environmentIntensity:number};

export function createCityLook(scene: Scene): CityLook {
  let mode:LightingMode='night',disposed=false;
  const previous={environment:scene.environmentTexture,clear:scene.clearColor.clone(),ambient:scene.ambientColor.clone(),
    fogMode:scene.fogMode,fogDensity:scene.fogDensity,fogColor:scene.fogColor.clone()};
  const ambient=new HemisphericLight('city-sky-light',Vector3.Up(),scene);
  const sun=new DirectionalLight('city-sun',new Vector3(-.6,-.45,.35),scene);
  const skyData=Object.fromEntries((['day','dusk','night'] as const).map(m=>[m,skyPixels(m)])) as Record<LightingMode,Uint8Array>;
  const environmentData=Object.fromEntries((['day','dusk','night'] as const).map(m=>[m,environmentPixels(m)])) as Record<LightingMode,Uint8Array[]>;
  const irradiance=Object.fromEntries((['day','dusk','night'] as const).map(m=>{
    const polynomial=new SphericalPolynomial();
    polynomial.addAmbient(m==='night'?new Color3(.16,.2,.27):new Color3(.22,.24,.27));
    return [m,polynomial];
  })) as Record<LightingMode,SphericalPolynomial>;
  const environment=new RawCubeTexture(scene,environmentData[mode],16,Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,true,false,Texture.TRILINEAR_SAMPLINGMODE);
  environment.name='authored-sky-reflection';environment.gammaSpace=true;
  environment.sphericalPolynomial=irradiance[mode];scene.environmentTexture=environment;
  // Four RGB pixels per row keep uploads aligned to four bytes.
  const skyTexture=new RawTexture(skyData[mode],4,128,Constants.TEXTUREFORMAT_RGB,scene,false,false,
    Texture.BILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_UNSIGNED_BYTE);
  skyTexture.name='city-sky-gradient-texture';skyTexture.wrapU=skyTexture.wrapV=Texture.CLAMP_ADDRESSMODE;
  const sky=new Layer('city-sky-gradient',null,scene,true);sky.texture=skyTexture;sky.alphaBlendingMode=Constants.ALPHA_DISABLE;
  const ownedTextures:RawTexture[]=[];
  const facadeTexture=(pixels:Uint8Array,style:BuildingStyle,emission:boolean)=>{
    const texture=new RawTexture(pixels,512,512,Constants.TEXTUREFORMAT_RGB,scene,true,false,
      Texture.TRILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_UNSIGNED_BYTE);
    texture.name=`authored-${style}-${emission?'window-emission':'facade'}`;
    texture.wrapU=texture.wrapV=Texture.WRAP_ADDRESSMODE;texture.uScale=texture.vScale=1/8;
    texture.anisotropicFilteringLevel=4;texture.gammaSpace=!emission;ownedTextures.push(texture);return texture;
  };
  const buildingMaterials=Object.fromEntries((['glass','masonry','concrete'] as const).map(style=>{
    const atlas=createFacadePixels(style),material=new StandardMaterial(`city-building-${style}`,scene);
    material.diffuseTexture=facadeTexture(atlas.diffuse,style,false);material.emissiveTexture=facadeTexture(atlas.emission,style,true);
    material.specularColor=style==='glass'?new Color3(.25,.35,.43):new Color3(.035,.04,.05);
    material.specularPower=style==='glass'?80:24;material.backFaceCulling=false;material.useLogarithmicDepth=true;
    return [style,material];
  })) as Record<BuildingStyle,StandardMaterial>;
  const materials={building:buildingMaterials.concrete} as Record<GeometryKind,StandardMaterial>;
  for(const kind of ['land','water','green','road','bridge'] as const){
    const material=new StandardMaterial(`city-${kind}`,scene);
    material.backFaceCulling=false;material.useLogarithmicDepth=true;
    material.specularColor=kind==='water'?new Color3(.4,.52,.67):kind==='road'?new Color3(.2,.29,.39):new Color3(.04,.04,.04);
    material.specularPower=kind==='water'?96:kind==='road'?110:24;
    if(kind==='water'||kind==='road'){
      material.reflectionTexture=environment;
      material.reflectionFresnelParameters=new FresnelParameters({bias:0,power:kind==='water'?2:4,
        leftColor:kind==='water'?new Color3(.4,.5,.62):new Color3(.12,.17,.23),rightColor:Color3.Black()});
    }
    materials[kind]=material;
  }
  const glow=new GlowLayer('city-neon-glow',scene,{mainTextureFixedSize:512,blurKernelSize:24,mainTextureSamples:1,
    mainTextureType:Constants.TEXTURETYPE_UNSIGNED_BYTE,excludeByDefault:false,ldrMerge:true});
  const registered=new Set<Mesh>();
  const vertexTints=new Map<Mesh,Color3>();
  const disposalObservers=new Map<Mesh,Observer<Node>>();
  const syncGlow=()=>{glow.isEnabled=!disposed&&mode!=='day'&&registered.size>0;};
  // All opaque geometry enters the effect depth buffer. Restrict emitted colour,
  // rather than render inclusion, so unlit walls occlude the lights behind them.
  glow.customEmissiveTextureSelector=(mesh,_subMesh,material)=>{
    const texture=!registered.has(mesh)?null:material instanceof StandardMaterial?material.emissiveTexture??material.diffuseTexture:
      material instanceof PBRMaterial?material.emissiveTexture:null;
    // Babylon accepts null here but its public callback declaration omits nullability.
    return texture as Texture;
  };
  glow.customEmissiveColorSelector=(mesh,_subMesh,material,result)=>{
    if(!registered.has(mesh)||!(material instanceof StandardMaterial||material instanceof PBRMaterial)){
      result.set(0,0,0,1);return;
    }
    const tint=vertexTints.get(mesh)!;
    const level=(material.emissiveTexture??(material instanceof StandardMaterial?material.diffuseTexture:null))?.level??1;
    if(material instanceof StandardMaterial&&material.emissiveTexture){
      // StandardMaterial's sampled texture emission is independent of its constant
      // emissiveColor. A black roof texel must stay black even when windows are lit.
      result.set(level*tint.r,level*tint.g,level*tint.b,material.alpha);
    }else{
      const scale=level*(material instanceof PBRMaterial?material.emissiveIntensity:1);
      result.set(material.emissiveColor.r*scale*tint.r,material.emissiveColor.g*scale*tint.g,material.emissiveColor.b*scale*tint.b,material.alpha);
    }
  };
  const stats=Object.freeze({get glowEnabled(){return !disposed&&glow.isEnabled;},get glowMeshes(){
    if(disposed)return 0;let count=0;for(const mesh of registered)if(!mesh.isDisposed())count++;return count;
  }});
  const imported=new Map<StandardMaterial|PBRMaterial,ImportedState>();
  const applyImportedMode=(material:StandardMaterial|PBRMaterial)=>{
    const original=imported.get(material)!;
    material.unfreeze();material.emissiveColor.copyFrom(original.emission);
    if(original.glass&&mode!=='day')material.emissiveColor.addInPlace(mode==='night'?new Color3(.028,.072,.1):new Color3(.025,.023,.018));
    else if(original.metal&&mode==='night')material.emissiveColor.addInPlace(new Color3(.005,.009,.014));
    if(material instanceof PBRMaterial){
      material.reflectionTexture??=environment;
      material.environmentIntensity=original.environmentIntensity*(mode==='day'?.58:mode==='dusk'?.46:.42);
    }
    // These uniforms change with lighting. Re-freezing before the next GPU bind
    // can retain an already-synchronised UBO from the previous mode.
    material.useLogarithmicDepth=true;
  };
  const setMode=(next:LightingMode)=>{
    if(disposed)return;
    mode=next;const dusk=mode==='dusk',night=mode==='night';
    scene.clearColor=Color4.FromHexString(`${skies[mode].horizon}FF`);
    scene.ambientColor.set(night?.055:.12,night?.078:.12,.12);
    scene.fogMode=Scene.FOGMODE_EXP2;scene.fogDensity=night?.00009:dusk?.000045:.000027;scene.fogColor=rgb(skies[mode].horizon);
    ambient.intensity=night?.55:dusk?.66:.62;ambient.diffuse=rgb(night?'#A3C5E5':dusk?'#B1BFE2':'#E3EDF4');
    ambient.groundColor=rgb(night?'#344456':dusk?'#5E626F':'#969C98');
    sun.intensity=night?.32:dusk?.4:.48;sun.diffuse=rgb(night?'#C59ECB':dusk?'#FFC58C':'#FFF4DE');
    sun.direction.set(-.6,night?-.45:dusk?-.25:-.75,.35);
    skyTexture.update(skyData[mode]);environment.update(environmentData[mode],Constants.TEXTUREFORMAT_RGBA,Constants.TEXTURETYPE_UNSIGNED_BYTE,false);
    environment.sphericalPolynomial=irradiance[mode];
    for(const kind of ['land','water','green','road','bridge'] as const){
      const material=materials[kind];material.unfreeze();material.diffuseColor.copyFrom(rgb(palettes[mode][kind]));
    }
    for(const material of Object.values(buildingMaterials)){
      material.unfreeze();material.diffuseColor.copyFrom(rgb(palettes[mode].building));
      const emission=night?.65:dusk?.24:0;material.emissiveColor.set(0,0,0);material.emissiveTexture!.level=emission;
    }
    syncGlow();glow.intensity=night?.48:dusk?.16:0;
    for(const material of imported.keys())applyImportedMode(material);
  };
  setMode(mode);
  return {materials,buildingMaterials,setMode,getMode:()=>mode,stats,
    registerGlowMeshes(meshes){
      if(disposed)return;
      for(const mesh of meshes)if(!mesh.isDisposed()&&!registered.has(mesh)&&mesh.getScene()===scene){
        registered.add(mesh);
        const colors=mesh.useVertexColors?mesh.getVerticesData('color'):null;
        // Current architectural glow batches use one tint (usually white), with
        // detailed colour variation in the shared atlas. Preserve that vertex tint.
        const tint=Color3.White();
        if(colors&&colors.length>=4){
          let uniform=true;
          for(let i=4;i<colors.length&&uniform;i+=4)uniform=Math.abs(colors[i]-colors[0])<1e-6&&Math.abs(colors[i+1]-colors[1])<1e-6&&Math.abs(colors[i+2]-colors[2])<1e-6;
          if(uniform)tint.set(colors[0],colors[1],colors[2]);
        }
        vertexTints.set(mesh,tint);
        const observer=mesh.onDisposeObservable.addOnce(()=>{registered.delete(mesh);vertexTints.delete(mesh);disposalObservers.delete(mesh);syncGlow();});
        if(observer)disposalObservers.set(mesh,observer);
      }
      syncGlow();
    },
    applyImportedMaterial(material){
      if(disposed||!(material instanceof StandardMaterial||material instanceof PBRMaterial))return;
      if(!imported.has(material))imported.set(material,{emission:material.emissiveColor.clone(),
        glass:/glass|window|glazing|curtain/i.test(material.name),metal:/metal|steel|silver|frame/i.test(material.name),
        logDepth:material.useLogarithmicDepth,frozen:material.isFrozen,
        reflection:material instanceof PBRMaterial?material.reflectionTexture:null,
        environmentIntensity:material instanceof PBRMaterial?material.environmentIntensity:1});
      applyImportedMode(material);
    },
    dispose(){
      if(disposed)return;disposed=true;
      for(const [mesh,observer] of disposalObservers)mesh.onDisposeObservable.remove(observer);
      disposalObservers.clear();vertexTints.clear();registered.clear();glow.dispose();
      for(const [material,original] of imported){
        material.unfreeze();material.emissiveColor.copyFrom(original.emission);material.useLogarithmicDepth=original.logDepth;
        if(material instanceof PBRMaterial){
          if(material.reflectionTexture===environment)material.reflectionTexture=original.reflection;
          material.environmentIntensity=original.environmentIntensity;
        }
        if(original.frozen)material.freeze();
      }
      imported.clear();
      if(scene.environmentTexture===environment){
        scene.environmentTexture=previous.environment;scene.clearColor=previous.clear;scene.ambientColor=previous.ambient;
        scene.fogMode=previous.fogMode;scene.fogDensity=previous.fogDensity;scene.fogColor=previous.fogColor;
      }
      for(const material of new Set([...Object.values(materials),...Object.values(buildingMaterials)]))material.dispose();
      for(const texture of ownedTextures)texture.dispose();
      sky.dispose();environment.dispose();ambient.dispose();sun.dispose();
    },
  };
}
