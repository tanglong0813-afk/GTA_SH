import {DirectionalLight} from '@babylonjs/core/Lights/directionalLight.js';
import {HemisphericLight} from '@babylonjs/core/Lights/hemisphericLight.js';
import {ShadowGenerator} from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';
import {ImageProcessingConfiguration} from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial.js';
import type {Material} from '@babylonjs/core/Materials/material.js';
import type {Camera} from '@babylonjs/core/Cameras/camera.js';
import type {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {Color3,Color4} from '@babylonjs/core/Maths/math.color.js';
import {Matrix,Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {Scene} from '@babylonjs/core/scene.js';
import type {GeometryKind} from './geometry.ts';
import type {BuildingStyle} from './building-detail-types.ts';
import {createUrbanFacadeMaterials,type FacadeFamily} from './urban-facades.ts';
import {createUrbanEnvironment,HDR_SOURCES,type EnvironmentMode} from './urban-environment.ts';

export type LightingMode=EnvironmentMode;
export interface CityLook {
  materials:Record<GeometryKind,PBRMaterial>;
  buildingMaterials:Record<BuildingStyle,PBRMaterial>;
  facadeMaterials:Record<FacadeFamily,PBRMaterial>;
  roofMaterial:PBRMaterial;
  readonly ready:Promise<void>;
  setMode(mode:LightingMode):void;
  getMode():LightingMode;
  applyImportedMaterial(material:Material):void;
  registerGlowMeshes(meshes:readonly Mesh[]):void;
  registerShadowMeshes(meshes:readonly Mesh[]):void;
  unregisterShadowMeshes(meshes:readonly Mesh[]):void;
  updateFocus(focus:{x:number;z:number}):void;
  attachCameras(cameras:readonly Camera[]):void;
  readonly stats:Readonly<{glowEnabled:boolean;glowMeshes:number;environmentReady:boolean;environmentMode:string;shadowCasters:number;shadowMapSize:number;registeredCasters:number}>;
  dispose():void;
}

const PRESETS={
  day:{sun:2.4,fill:.25,environment:.75,exposure:1,contrast:1.08,fog:.000045,sky:'#AEC7D9',key:[1,.93,.84],bounce:[.72,.80,.93],ground:[.25,.24,.22]},
  dusk:{sun:1.4,fill:.12,environment:.45,exposure:1,contrast:1.08,fog:.00007,sky:'#8B7D80',key:[1,.66,.42],bounce:[.55,.63,.86],ground:[.16,.14,.16]},
  night:{sun:.25,fill:.10,environment:.50,exposure:.95,contrast:1.08,fog:.00008,sky:'#111B2C',key:[.70,.80,1],bounce:[.39,.49,.72],ground:[.065,.078,.10]},
} as const;
const DIRECTIONS={
  day:Vector3.TransformNormal(new Vector3(.505,.474,.722),Matrix.RotationY(-HDR_SOURCES.day.rotation)).normalize().scale(-1),
  dusk:new Vector3(-.81,-.26,-.59).normalize(),
  night:new Vector3(-.3,-.66,.68).normalize(),
};
const SHADOW_SIZE=2048,SHADOW_RADIUS=240,MAX_CASTERS=120;
const groundRole=/(?:^|[-_:])(land|ground|water|green|road|bridge|paving|marking|waypoint)(?:[-_:]|$)/i;
type ImportedState={frozen:boolean;logDepth:boolean;environmentIntensity:number};

/** Original Shanghai look: dielectric PBR, shared verified HDR, a directional key and local shadows. */
export function createCityLook(scene:Scene):CityLook {
  let disposed=false,mode:LightingMode='day',ticks=0;
  const ip=scene.imageProcessingConfiguration;
  const previous={clear:scene.clearColor.clone(),ambient:scene.ambientColor.clone(),fogColor:scene.fogColor.clone(),fogDensity:scene.fogDensity,fogMode:scene.fogMode,
    environmentIntensity:scene.environmentIntensity,toneMapping:ip.toneMappingEnabled,toneType:ip.toneMappingType,exposure:ip.exposure,contrast:ip.contrast,postProcess:ip.applyByPostProcess};
  // Allocate the sky before city materials so it is first in the opaque material queue.
  const environment=createUrbanEnvironment(scene);
  const urban=createUrbanFacadeMaterials(scene);
  const groundMaterials:PBRMaterial[]=[];
  const materials={building:urban.families['slab-residential']} as Record<GeometryKind,PBRMaterial>;
  const groundStyles={land:['#858980',.94],road:['#42494D',.86],bridge:['#697279',.75],green:['#677D57',.97],water:['#345C6A',.23]} as const;
  for(const kind of Object.keys(groundStyles) as Array<keyof typeof groundStyles>){
    const [color,roughness]=groundStyles[kind];const material=new PBRMaterial(`city-${kind}`,scene);
    material.albedoColor=Color3.FromHexString(color).toLinearSpace();material.metallic=0;material.roughness=roughness;
    material.useLogarithmicDepth=true;material.backFaceCulling=false;material.enableSpecularAntiAliasing=true;
    material.maxSimultaneousLights=2;material.environmentIntensity=1;
    if(kind==='water')material.indexOfRefraction=1.333;
    materials[kind]=material;groundMaterials.push(material);
  }
  const sun=new DirectionalLight('city-sun',DIRECTIONS.day.clone(),scene);
  const fill=new HemisphericLight('city-sky-light',Vector3.Up(),scene);
  sun.autoUpdateExtends=false;sun.shadowMinZ=1;sun.shadowMaxZ=1500;
  sun.orthoLeft=sun.orthoBottom=-250;sun.orthoRight=sun.orthoTop=250;
  const shadows=new ShadowGenerator(SHADOW_SIZE,sun);shadows.usePercentageCloserFiltering=true;
  shadows.filteringQuality=ShadowGenerator.QUALITY_LOW;shadows.bias=.0002;shadows.normalBias=.06;
  const shadowMap=shadows.getShadowMap()!;shadowMap.renderList=[];shadowMap.refreshRate=1;
  const candidates=new Set<Mesh>(),receivers=new Map<Mesh,boolean>();
  let focus={x:0,z:0},shadowFocus={x:Infinity,z:Infinity};
  const distanceToBounds=(mesh:Mesh,point:{x:number;z:number})=>{
    mesh.computeWorldMatrix(true);const box=mesh.getBoundingInfo().boundingBox;
    return Math.hypot(Math.max(box.minimumWorld.x-point.x,0,point.x-box.maximumWorld.x),Math.max(box.minimumWorld.z-point.z,0,point.z-box.maximumWorld.z));
  };
  const refreshShadows=(moveLight:boolean)=>{
    if(disposed)return;
    if(moveLight){
      shadowFocus={x:focus.x,z:focus.z};sun.position.set(focus.x-sun.direction.x*700,36-sun.direction.y*700,focus.z-sun.direction.z*700);
    }
    const ranked:Array<{mesh:Mesh;distance:number;priority:number}>=[];
    for(const mesh of candidates){
      if(mesh.isDisposed()||!mesh.isEnabled()||!mesh.isVisible||!mesh.material||mesh.material.needAlphaBlendingForMesh(mesh))continue;
      const distance=distanceToBounds(mesh,focus);if(!Number.isFinite(distance)||distance>SHADOW_RADIUS)continue;
      const priority=/^(?:walker-|coupe-)/.test(mesh.name)?0:1;
      ranked.push({mesh,distance,priority});
    }
    ranked.sort((a,b)=>a.priority-b.priority||a.distance-b.distance||a.mesh.uniqueId-b.mesh.uniqueId);
    shadowMap.renderList=ranked.slice(0,MAX_CASTERS).map(item=>item.mesh);shadowMap.resetRefreshCounter();
  };
  const updateFocus=(next:{x:number;z:number})=>{
    if(disposed||!Number.isFinite(next.x)||!Number.isFinite(next.z))return;
    focus={x:next.x,z:next.z};const moved=Math.hypot(next.x-shadowFocus.x,next.z-shadowFocus.z)>=32;
    // The light projection is stable; a small periodic list refresh also catches moving actors.
    if(moved||++ticks%30===0)refreshShadows(moved);
  };
  const imported=new Map<StandardMaterial|PBRMaterial,ImportedState>();
  const setMode=(next:LightingMode)=>{
    if(disposed)return;mode=next;const preset=PRESETS[mode];
    environment.setMode(mode);urban.setMode(mode);
    scene.clearColor=Color4.FromHexString(`${preset.sky}FF`);scene.ambientColor.set(0,0,0);
    scene.fogMode=Scene.FOGMODE_EXP2;scene.fogDensity=preset.fog;scene.fogColor=Color3.FromHexString(preset.sky);
    scene.environmentIntensity=preset.environment;
    ip.toneMappingEnabled=true;ip.toneMappingType=ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure=preset.exposure;ip.contrast=preset.contrast;ip.applyByPostProcess=false;
    sun.direction.copyFrom(DIRECTIONS[mode]);sun.intensity=preset.sun;sun.diffuse.set(preset.key[0],preset.key[1],preset.key[2]);sun.specular.copyFrom(sun.diffuse);
    fill.intensity=preset.fill;fill.diffuse.set(preset.bounce[0],preset.bounce[1],preset.bounce[2]);fill.groundColor.set(preset.ground[0],preset.ground[1],preset.ground[2]);
    refreshShadows(true);
  };
  const stats=Object.freeze({glowEnabled:false,glowMeshes:0,get environmentReady(){return !disposed&&environment.readyForMode;},
    get environmentMode(){return environment.modeDescription;},get shadowCasters(){return disposed?0:shadowMap.renderList?.length??0;},shadowMapSize:SHADOW_SIZE,get registeredCasters(){return candidates.size;}});
  setMode('day');
  return {materials,facadeMaterials:urban.families,roofMaterial:urban.roof,
    buildingMaterials:{glass:urban.families.curtain,masonry:urban.families['stone-mixed'],concrete:urban.families['slab-residential']},
    ready:environment.ready,setMode,getMode:()=>mode,stats,updateFocus,
    // ACES is applied in each material, so all current/future cameras share it without a render pipeline.
    attachCameras(_cameras){},registerGlowMeshes(_meshes){},
    registerShadowMeshes(meshes){
      if(disposed)return;
      for(const mesh of meshes){
        if(mesh.isDisposed()||!mesh.getTotalVertices()||mesh.metadata?.environmentSky||/sky|waypoint/i.test(mesh.name))continue;
        if(!receivers.has(mesh)){receivers.set(mesh,mesh.receiveShadows);mesh.receiveShadows=!/water/i.test(mesh.name);}
        if(mesh.metadata?.shadowCaster===false||groundRole.test(mesh.name))continue;
        candidates.add(mesh);
      }
      refreshShadows(true);
    },
    unregisterShadowMeshes(meshes){
      if(disposed)return;
      for(const mesh of meshes){candidates.delete(mesh);const previous=receivers.get(mesh);if(previous!==undefined&&!mesh.isDisposed())mesh.receiveShadows=previous;receivers.delete(mesh);}
      refreshShadows(false);
    },
    applyImportedMaterial(material){
      if(disposed||!(material instanceof StandardMaterial||material instanceof PBRMaterial))return;
      if(!imported.has(material))imported.set(material,{frozen:material.isFrozen,logDepth:material.useLogarithmicDepth,environmentIntensity:material instanceof PBRMaterial?material.environmentIntensity:1});
      material.unfreeze();material.useLogarithmicDepth=true;
      // Leave self-owned reflections and original emission intact; null reflection uses scene IBL.
    },
    dispose(){
      if(disposed)return;disposed=true;
      shadows.dispose();candidates.clear();
      for(const [mesh,old]of receivers)if(!mesh.isDisposed())mesh.receiveShadows=old;receivers.clear();
      for(const [material,old]of imported){material.useLogarithmicDepth=old.logDepth;if(material instanceof PBRMaterial)material.environmentIntensity=old.environmentIntensity;if(old.frozen)material.freeze();}
      imported.clear();urban.dispose();for(const material of groundMaterials)material.dispose(false,false);
      environment.dispose();sun.dispose();fill.dispose();
      scene.clearColor=previous.clear;scene.ambientColor=previous.ambient;scene.fogColor=previous.fogColor;scene.fogDensity=previous.fogDensity;scene.fogMode=previous.fogMode;
      scene.environmentIntensity=previous.environmentIntensity;ip.toneMappingEnabled=previous.toneMapping;ip.toneMappingType=previous.toneType;ip.exposure=previous.exposure;ip.contrast=previous.contrast;ip.applyByPostProcess=previous.postProcess;
    }};
}
