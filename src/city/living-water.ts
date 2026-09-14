import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase.js';
import {ShaderLanguage} from '@babylonjs/core/Materials/shaderLanguage.js';
import {MirrorTexture} from '@babylonjs/core/Materials/Textures/mirrorTexture.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Texture} from '@babylonjs/core/Materials/Textures/texture.js';
import {BackgroundMaterial} from '@babylonjs/core/Materials/Background/backgroundMaterial.js';
import {Color3} from '@babylonjs/core/Maths/math.color.js';
import {Matrix,Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {Plane} from '@babylonjs/core/Maths/math.plane.js';
import {Frustum} from '@babylonjs/core/Maths/math.frustum.js';
import {RenderingGroup} from '@babylonjs/core/Rendering/renderingGroup.js';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture.js';
import type {MaterialDefines} from '@babylonjs/core/Materials/materialDefines.js';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer.js';
import type {AbstractMesh} from '@babylonjs/core/Meshes/abstractMesh.js';
import type {SubMesh} from '@babylonjs/core/Meshes/subMesh.js';
import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine.js';
import type {Scene} from '@babylonjs/core/scene.js';
import type {CityArea} from './types.ts';
import type {LightingMode} from './look.ts';
import {createShoreDistanceField,type ShoreDistanceField} from './water-shore.ts';
import {GROUND_ROAD_Y} from './elevation-types.ts';

type WaterState={time:number;shore:RawTexture;field:ShoreDistanceField;sky:BaseTexture|null;skyColor:Color3;skyEnabled:boolean};
/** Extend the already bundled PBR shader, preserving its fog, clipping and logarithmic depth. */
class RiverSurface extends MaterialPluginBase{
 private state:WaterState;
 constructor(material:PBRMaterial,state:WaterState){super(material,'ShanghaiRiverSurface',180,{SHANGHAI_RIVER_SURFACE:true,SHANGHAI_RIVER_DERIVATIVES:!!material.getScene().getEngine().getCaps().standardDerivatives},true,true,true);this.state=state;}
 override isCompatible(language:ShaderLanguage){return language===ShaderLanguage.GLSL;}
 override prepareDefines(defines:MaterialDefines){(defines as MaterialDefines&{SHANGHAI_RIVER_SURFACE:boolean}).SHANGHAI_RIVER_SURFACE=true;}
 override getSamplers(samplers:string[]){samplers.push('shRiverShore','shRiverSky');}
 override getUniforms(){return{ubo:[{name:'shRiverClock',size:4,type:'vec4'},{name:'shRiverExtent',size:4,type:'vec4'},{name:'shRiverSkyInfo',size:4,type:'vec4'},{name:'shRiverSkyColor',size:3,type:'vec3'},{name:'shRiverSkyMatrix',size:16,type:'mat4'}],fragment:'uniform vec4 shRiverClock;uniform vec4 shRiverExtent;uniform vec4 shRiverSkyInfo;uniform vec3 shRiverSkyColor;uniform mat4 shRiverSkyMatrix;'};}
 override bindForSubMesh(buffer:UniformBuffer,scene:Scene,_engine:AbstractEngine,_subMesh:SubMesh){const s=this.state,e=s.field.extent,sky=s.sky;buffer.updateFloat4('shRiverClock',s.time,s.field.ready?1:0,s.field.maxDistance,0);buffer.updateFloat4('shRiverExtent',e[0],e[1],e[2]-e[0],e[3]-e[1]);buffer.setTexture('shRiverShore',s.shore);buffer.updateFloat4('shRiverSkyInfo',s.skyEnabled&&sky?.isReady()?1:0,sky?.gammaSpace?1:0,sky?.level??1,(scene.useRightHandedSystem?!sky?.invertZ:sky?.invertZ)?-1:1);buffer.updateColor3('shRiverSkyColor',s.skyColor);buffer.updateMatrix('shRiverSkyMatrix',sky?.getReflectionTextureMatrix()??Matrix.IdentityReadOnly);buffer.setTexture('shRiverSky',sky);}
 override getActiveTextures(textures:BaseTexture[]){textures.push(this.state.shore);if(this.state.sky)textures.push(this.state.sky);}
 override hasTexture(texture:BaseTexture){return texture===this.state.shore||texture===this.state.sky;}
 override getCustomCode(type:string){if(type!=='fragment')return null;return{
  CUSTOM_FRAGMENT_DEFINITIONS:'uniform sampler2D shRiverShore;uniform samplerCube shRiverSky;',
  CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
   vec2 riverUV=(vPositionW.xz-shRiverExtent.xy)/shRiverExtent.zw;
   float riverInside=step(0.,riverUV.x)*step(riverUV.x,1.)*step(0.,riverUV.y)*step(riverUV.y,1.);
   float riverShore=mix(shRiverClock.z,texture2D(shRiverShore,riverUV).r*shRiverClock.z,shRiverClock.y*riverInside);
   vec2 riverPosition=vPositionW.xz;float riverTime=shRiverClock.x;
   vec2 riverDrift=vec2(sin(dot(riverPosition,vec2(.014,.023))-riverTime*.06),cos(dot(riverPosition,vec2(-.019,.012))+riverTime*.043))*11.;
   vec2 riverWarp=riverPosition+riverDrift;
   vec4 riverPhase=vec4(dot(riverWarp,vec2(.11,.18))-riverTime*.65,dot(riverWarp,vec2(-.23,.10))-riverTime*.41,dot(riverWarp,vec2(1.51,.91))-riverTime*1.21,dot(riverWarp,vec2(-.83,2.09))+riverTime*.83);
   vec4 riverWeights=vec4(.70,.65,0.,0.);
   #ifdef SHANGHAI_RIVER_DERIVATIVES
    riverWeights=1.-smoothstep(vec4(.35),vec4(1.8),fwidth(riverPhase));
   #endif
   riverWeights*=mix(1.,.10,smoothstep(100.,1200.,length(vPositionW-vEyePosition.xyz)));
   vec4 riverSlopes=cos(riverPhase)*riverWeights;
   vec2 riverTilt=vec2(.023,.037)*riverSlopes.x+vec2(-.013,.007)*riverSlopes.y+vec2(.009,.006)*riverSlopes.z+vec2(-.005,.011)*riverSlopes.w;
   normalW=normalize(vec3(riverTilt.x,1.,riverTilt.y));
   float riverUnresolved=dot(vec4(.00095,.00011,.00006,.00007),1.-riverWeights*riverWeights);
   float riverShallow=1.-smoothstep(2.,58.,riverShore);
   surfaceAlbedo=mix(vec3(.022,.062,.066),vec3(.061,.099,.084),riverShallow*.8);
   float riverFoam=(1.-smoothstep(1.,5.,riverShore))*smoothstep(.70,.95,.5+.5*sin(riverPhase.x+sin(riverPhase.y)))*.06*min(riverWeights.x,riverWeights.y);
   surfaceAlbedo=mix(surfaceAlbedo,vec3(.26,.28,.25),riverFoam);
  `,
  '!float roughness=reflectivityOut\\.roughness;':`$0\nroughness=sqrt(sqrt(pow(roughness,4.)+riverUnresolved));microSurface=1.-roughness;`,
  '!reflectionCoords.y=1\\.0-reflectionCoords.y;':`$0\nreflectionCoords+=normalW.xz*vec2(.021,.036)*mix(1.,.3,smoothstep(100.,900.,length(vPositionW-vEyePosition.xyz)));`,
  '!reflectionLOD=reflectionLOD\\*vReflectionMicrosurfaceInfos.y\\+vReflectionMicrosurfaceInfos.z;':`$0
   #if !defined(REFLECTIONMAP_3D) && defined(SHANGHAI_RIVER_DERIVATIVES)
    vec2 riverDx=dFdx(reflectionCoords)*vReflectionMicrosurfaceInfos.x;
    vec2 riverDy=dFdy(reflectionCoords)*vReflectionMicrosurfaceInfos.x;
    reflectionLOD=max(reflectionLOD,.5*log2(max(1.,max(dot(riverDx,riverDx),dot(riverDy,riverDy)))));
   #endif
  `,
  CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:`
   if(shRiverSkyInfo.x>.5){vec3 riverRay=normalize(vPositionW-vEyePosition.xyz);float riverAerial=smoothstep(1600.,9000.,length(vPositionW.xz-vEyePosition.xz))*(1.-smoothstep(.07,.22,abs(riverRay.y)));
    vec3 riverSkyDirection=(shRiverSkyMatrix*vec4(normalize(vec3(riverRay.x,.009,riverRay.z)),0.)).xyz;riverSkyDirection.z*=shRiverSkyInfo.w;
    vec3 riverSkyColor=textureCube(shRiverSky,riverSkyDirection).rgb;if(shRiverSkyInfo.y>.5)riverSkyColor=toLinearSpace(riverSkyColor);riverSkyColor*=shRiverSkyInfo.z*shRiverSkyColor;
    #if !defined(IMAGEPROCESSINGPOSTPROCESS) && !defined(SS_SCATTERING)
     riverSkyColor=applyImageProcessing(vec4(riverSkyColor,1.)).rgb;
    #endif
    finalColor.rgb=mix(finalColor.rgb,riverSkyColor,riverAerial);
   }
  `,
 };}
}

export interface LivingWaterOptions{waterHeight?:number;wetHeight?:number;shoreResolution?:number}
const MAX_REFLECTION_MESHES=1200;
export function createLivingWater(scene:Scene,areas:readonly CityArea[],waterMeshes:readonly AbstractMesh[],options:LivingWaterOptions={}){
 const start=performance.now(),height=options.waterHeight??.015,wetHeight=options.wetHeight??GROUND_ROAD_Y+.008;
 const field=createShoreDistanceField(areas,options.shoreResolution??512),shore=RawTexture.CreateRGBATexture(field.pixels,field.resolution,field.resolution,scene,false,false,Texture.BILINEAR_SAMPLINGMODE);shore.name='shanghai-shore-distance';shore.gammaSpace=false;shore.wrapU=shore.wrapV=Texture.CLAMP_ADDRESSMODE;
 const waterMirror=new MirrorTexture('shanghai-river-reflection',512,scene,true),roadMirror=new MirrorTexture('shanghai-wet-road-reflection',512,scene,true);
 waterMirror.mirrorPlane=new Plane(0,-1,0,height);roadMirror.mirrorPlane=new Plane(0,-1,0,wetHeight);waterMirror.refreshRate=3;roadMirror.refreshRate=2;waterMirror.blurKernel=1;roadMirror.blurKernel=7;waterMirror.level=.86;roadMirror.level=.65;
 for(const mirror of [waterMirror,roadMirror]){mirror.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);mirror.renderParticles=false;mirror.renderSprites=false;}
 const material=new PBRMaterial('shanghai-living-water',scene);material.albedoColor=new Color3(.025,.075,.08);material.metallic=0;material.roughness=.13;material.indexOfRefraction=1.333;material.reflectionTexture=waterMirror;material.backFaceCulling=false;material.useLogarithmicDepth=true;material.maxSimultaneousLights=2;material.enableSpecularAntiAliasing=true;
 const state:WaterState={time:0,shore,field,sky:scene.environmentTexture,skyColor:Color3.White(),skyEnabled:false};new RiverSurface(material,state);
 const originals=new Map(waterMeshes.map(mesh=>[mesh,{material:mesh.material,receiveShadows:mesh.receiveShadows}]));for(const mesh of waterMeshes){mesh.material=material;mesh.receiveShadows=false;}
 const waters=new Set(waterMeshes),savedSkyPositions=new Map<AbstractMesh,Vector3>();let disposed=false,dirty=true,previousMeshCount=-1,mode:LightingMode='day',refreshes=0,time=0,movingUntil=.22,frames={water:0,road:0},focus={x:0,z:0},lastEye=new Vector3(Infinity,Infinity,Infinity),lastForward=new Vector3();
 const isSky=(mesh:AbstractMesh)=>!!mesh.metadata?.environmentSky;
 const eligible=(mesh:AbstractMesh)=>!mesh.isDisposed()&&mesh.isEnabled()&&mesh.isVisible&&mesh.getTotalVertices()>0&&!waters.has(mesh)&&!mesh.metadata?.reflectionExcluded&&!/water|waypoint|rain-road/i.test(mesh.name)&&!mesh.material?.hasTexture(waterMirror)&&!mesh.material?.hasTexture(roadMirror);
 const setReflectionMeshes=(meshes:readonly AbstractMesh[])=>{if(disposed)return;const rank=(mesh:AbstractMesh)=>{if(isSky(mesh))return -1e9;mesh.computeWorldMatrix(true);const box=mesh.getBoundingInfo().boundingBox;return Math.hypot(Math.max(box.minimumWorld.x-focus.x,0,focus.x-box.maximumWorld.x),Math.max(box.minimumWorld.z-focus.z,0,focus.z-box.maximumWorld.z))-Math.min(300,box.maximumWorld.y);};const ranked=meshes.filter(eligible).map(mesh=>({mesh,rank:rank(mesh)})).filter(item=>item.rank<7000).sort((a,b)=>a.rank-b.rank||a.mesh.uniqueId-b.mesh.uniqueId);const list=ranked.slice(0,MAX_REFLECTION_MESHES).map(item=>item.mesh);waterMirror.renderList=[...list];roadMirror.renderList=[...list];dirty=false;previousMeshCount=scene.meshes.length;refreshes++;};
 const added=scene.onNewMeshAddedObservable.add(()=>{dirty=true;}),removed=scene.onMeshRemovedObservable.add(()=>{dirty=true;});
 for(const mirror of [waterMirror,roadMirror]){
  mirror.setRenderingOrder(0,(a:SubMesh,b:SubMesh)=>Number(isSky(b.getMesh()))-Number(isSky(a.getMesh()))||RenderingGroup.PainterSortCompare(a,b));
  const inverse=Matrix.Identity();
  mirror.onBeforeRenderObservable.add(()=>{scene.getViewMatrix().invertToRef(inverse);for(const mesh of mirror.renderList??[]){if(!isSky(mesh))continue;savedSkyPositions.set(mesh,mesh.position.clone());inverse.getTranslationToRef(mesh.position);if(mesh.infiniteDistance&&scene.activeCamera)mesh.position.subtractInPlace(scene.activeCamera.globalPosition);mesh.computeWorldMatrix(true);}});
  mirror.onAfterRenderObservable.add(()=>{for(const[mesh,position]of savedSkyPositions){if(!mesh.isDisposed()){mesh.position.copyFrom(position);mesh.computeWorldMatrix(true);}}savedSkyPositions.clear();if(mirror===waterMirror)frames.water++;else frames.road++;});
  mirror.getCustomRenderList=(_face,list,length)=>{if(!list)return null;const planes=Frustum.GetPlanes(scene.getTransformMatrix()),visible:AbstractMesh[]=[];for(let i=0;i<length;i++){const mesh=list[i];if(eligible(mesh)&&(isSky(mesh)||mesh.isInFrustum(planes)))visible.push(mesh);}return visible;};
 }
 const setMode=(next:LightingMode)=>{if(disposed)return;const changed=mode!==next;mode=next;material.environmentIntensity=mode==='night'?.82:1;const sky=scene.meshes.find(isSky)?.material;state.skyEnabled=mode!=='night'&&sky instanceof BackgroundMaterial&&!!sky.reflectionTexture?.isCube;if(sky instanceof BackgroundMaterial&&sky.reflectionTexture?.isCube){state.sky=sky.reflectionTexture;state.skyColor.copyFrom(sky.primaryColor);}else state.sky=scene.environmentTexture;if(changed){waterMirror.resetRefreshCounter();roadMirror.resetRefreshCounter();dirty=true;}};
 let ticks=0;
 const update=(dt:number,nextFocus:{x:number;z:number},nextMode:LightingMode)=>{if(disposed)return;time+=Number.isFinite(dt)?Math.max(0,Math.min(.1,dt)):0;state.time=time;setMode(nextMode);const camera=scene.activeCamera;if(camera){camera.computeWorldMatrix();const eye=camera.globalPosition,forward=Vector3.TransformNormal(Vector3.Forward(scene.useRightHandedSystem),camera.getWorldMatrix()).normalize();if(Vector3.DistanceSquared(eye,lastEye)>.0001||Vector3.DistanceSquared(forward,lastForward)>.000001)movingUntil=time+.22;lastEye.copyFrom(eye);lastForward.copyFrom(forward);}if(Number.isFinite(nextFocus.x)&&Number.isFinite(nextFocus.z)){if(Math.hypot(nextFocus.x-focus.x,nextFocus.z-focus.z)>50)dirty=true;focus={x:nextFocus.x,z:nextFocus.z};}for(const[mirror,idle]of[[waterMirror,3],[roadMirror,2]]as const){const rate=time<movingUntil?1:idle;if(mirror.refreshRate!==rate){mirror.refreshRate=rate;mirror.resetRefreshCounter();}}if(dirty||previousMeshCount!==scene.meshes.length||++ticks%30===0)setReflectionMeshes(scene.meshes);};
 setMode('day');setReflectionMeshes(scene.meshes);const initMs=performance.now()-start;
 return{waterMirror,roadMirror,material,update,setMode,setReflectionMeshes,get stats(){return{mode,waterMeshes:waterMeshes.length,waterHeight:height,wetHeight,shoreReady:field.ready,shoreResolution:field.resolution,reflectionSize:512,reflectionMeshes:waterMirror.renderList?.length??0,reflectionBudget:MAX_REFLECTION_MESHES,waterRefreshRate:waterMirror.refreshRate,roadRefreshRate:roadMirror.refreshRate,reflectionFrames:{...frames},listRefreshes:refreshes,extraRenderTargets:2,extraLights:0,time,initMs,disposed};},dispose(){if(disposed)return;disposed=true;scene.onNewMeshAddedObservable.remove(added);scene.onMeshRemovedObservable.remove(removed);for(const[mesh,old]of originals)if(!mesh.isDisposed()){mesh.material=old.material;mesh.receiveShadows=old.receiveShadows;}originals.clear();waterMirror.dispose();roadMirror.dispose();material.dispose(false,false);shore.dispose();savedSkyPositions.clear();}};
}
