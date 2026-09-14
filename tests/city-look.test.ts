import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createEnvironmentLoadSet,fetchEnvironmentBytes,HDR_SOURCES} from '../src/city/urban-environment.ts';
import type {EnvironmentMode,EnvironmentSource} from '../src/city/urban-environment.ts';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera.js';
import {ImageProcessingConfiguration} from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import {Vector3} from '@babylonjs/core/Maths/math.vector.js';
import type {DirectionalLight} from '@babylonjs/core/Lights/directionalLight.js';
import {createCityLook} from '../src/city/look.ts';

function setup(){
  const engine=new NullEngine();engine.getCaps().fragmentDepthSupported=true;
  engine.createRawCubeTexture=(data,size,format,type,mip,invert,sampling,compression)=>{
    const texture=engine.createRawTexture(data?.[0]??null,size,size,format,mip,invert,sampling,compression,type);texture.isCube=true;return texture;
  };
  engine.updateRawCubeTexture=(texture,data,format,type,invert)=>engine.updateRawTexture(texture,data[0],format,invert,null,type);
  const scene=new Scene(engine);
  // PBR's shared BRDF lookup belongs to the scene, not an individual look/material.
  // Warm that scene-owned resource before measuring this controller's ownership.
  const bootstrap=new PBRMaterial('scene-brdf-bootstrap',scene);bootstrap.dispose();
  return {engine,scene};
}
const counts=(scene:Scene)=>({materials:scene.materials.length,textures:scene.textures.length,meshes:scene.meshes.length,lights:scene.lights.length,layers:scene.layers.length,effects:scene.effectLayers?.length??0});

test('environment readiness waits for all three modes and retains successful resources',async()=>{
  const pending=new Map<EnvironmentMode,(value:{dispose():void})=>void>();let disposed=0;
  const loads=createEnvironmentLoadSet(mode=>new Promise<{dispose():void}>(resolve=>pending.set(mode,resolve)));
  let ready=false;void loads.ready.then(()=>{ready=true;});await Promise.resolve();
  assert.equal(ready,false);assert.equal(loads.state('day'),'loading');
  for(const mode of ['day','dusk','night'] as const)pending.get(mode)!({dispose(){disposed++;}});
  await loads.ready;assert.equal(loads.state('night'),'ready');assert.ok(loads.get('day'));
  loads.dispose();loads.dispose();assert.equal(disposed,3);
});

test('a deadline settles stalled loads, aborts their work and disposes late results',async()=>{
  const signals:AbortSignal[]=[];const late:Array<(value:{dispose():void})=>void>=[];let disposed=0;
  const loads=createEnvironmentLoadSet((_mode,signal)=>{signals.push(signal);return new Promise<{dispose():void}>(resolve=>late.push(resolve));},{timeoutMs:15});
  await loads.ready;assert.equal(signals.length,3);assert.ok(signals.every(s=>s.aborted));
  for(const mode of ['day','dusk','night'] as const){assert.equal(loads.state(mode),'failed');assert.equal(loads.get(mode),null);}
  for(const resolve of late)resolve({dispose(){disposed++;}});await Promise.resolve();await Promise.resolve();
  assert.equal(disposed,3);loads.dispose();assert.equal(disposed,3);
});

test('disposing a loading environment resolves ready promptly and cannot resurrect resources',async()=>{
  let late!:(value:{dispose():void})=>void;let disposed=0;
  const loads=createEnvironmentLoadSet(mode=>mode==='day'?new Promise<{dispose():void}>(resolve=>{late=resolve;}):Promise.reject(new Error('unavailable')));
  loads.dispose();await loads.ready;late({dispose(){disposed++;}});await Promise.resolve();await Promise.resolve();
  assert.equal(disposed,1);assert.equal(loads.get('day'),null);
});

test('HDR byte loading enforces HTTP, exact size, Radiance header and source digest',async()=>{
  const body=new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 1\nxxxx');
  const source:EnvironmentSource={url:'/test.hdr',bytes:body.length,sha256:createHash('sha256').update(body).digest('hex'),rotation:0,cubeSize:128};
  const signal=new AbortController().signal;
  const fetcher=(async()=>new Response(body)) as typeof fetch;
  assert.deepEqual(await fetchEnvironmentBytes(source,signal,fetcher),body);
  await assert.rejects(fetchEnvironmentBytes({...source,sha256:'0'.repeat(64)},signal,fetcher),/digest|hash/i);
  await assert.rejects(fetchEnvironmentBytes({...source,bytes:body.length-1},signal,fetcher),/size|large/i);
  await assert.rejects(fetchEnvironmentBytes(source,signal,(async()=>new Response('missing',{status:404})) as typeof fetch),/HTTP|404/i);
  const bad=new Uint8Array(body.length).fill(120);
  await assert.rejects(fetchEnvironmentBytes({...source,sha256:createHash('sha256').update(bad).digest('hex')},signal,(async()=>new Response(bad)) as typeof fetch),/HDR|Radiance/i);
  assert.equal(Object.keys(HDR_SOURCES).length,3);assert.ok(Object.values(HDR_SOURCES).every(s=>s.bytes<5_000_000));
});

test('look defaults to day with eight PBR families, a nonemitting roof, ACES and no glow',async()=>{
  const {engine,scene}=setup();const look=createCityLook(scene);await look.ready;
  assert.equal(look.getMode(),'day');assert.equal(Object.keys(look.facadeMaterials).length,8);
  assert.ok(Object.values(look.facadeMaterials).every(m=>m instanceof PBRMaterial&&!m.isFrozen));
  assert.equal(look.roofMaterial.roughness,.88);assert.equal(look.roofMaterial.emissiveIntensity,0);
  assert.equal(scene.imageProcessingConfiguration.toneMappingEnabled,true);
  assert.equal(scene.imageProcessingConfiguration.toneMappingType,ImageProcessingConfiguration.TONEMAPPING_ACES);
  assert.equal(scene.lights.length,2);assert.equal(look.stats.glowEnabled,false);assert.equal(look.stats.glowMeshes,0);
  assert.equal(scene.effectLayers?.length??0,0);
  assert.equal(look.stats.environmentReady,false,'failed Node relative URL loads must not claim genuine HDR');
  assert.match(look.stats.environmentMode,/fallback/);
  look.dispose();scene.dispose();engine.dispose();
});

test('day and dusk keys illuminate the selected Shanghai street side and night has a visible gradient layer',async()=>{
  const {engine,scene}=setup();const look=createCityLook(scene);await look.ready;
  const sun=scene.lights.find(light=>light.name==='city-sun') as DirectionalLight;
  const streetNormal=new Vector3(.899,0,.437).normalize();
  for(const mode of ['day','dusk'] as const){look.setMode(mode);assert.ok(Vector3.Dot(streetNormal,sun.direction.scale(-1))>.7,'initial facade must receive the key, not remain fully backlit');}
  look.setMode('night');
  const gradient=scene.layers.find(layer=>layer.name==='urban-night-sky-gradient');
  assert.ok(gradient&&gradient.isEnabled,'night sky must remain visible independently of HDR background exposure');
  assert.equal(scene.getMeshByName('urban-environment-sky')!.isEnabled(),false);
  look.setMode('day');assert.equal(gradient.isEnabled,false);assert.equal(scene.getMeshByName('urban-environment-sky')!.isEnabled(),true);
  look.dispose();scene.dispose();engine.dispose();
});

test('streamed shadow registration releases references before tile meshes are disposed',async()=>{
  const {engine,scene}=setup(),look=createCityLook(scene);await look.ready;
  const material=new PBRMaterial('stream-test',scene),mesh=MeshBuilder.CreateBox('streamed-facade',{size:2},scene);mesh.material=material;
  look.registerShadowMeshes([mesh]);assert.equal(look.stats.registeredCasters,1);
  look.unregisterShadowMeshes([mesh]);assert.equal(look.stats.registeredCasters,0);assert.equal(look.stats.shadowCasters,0);
  for(let i=0;i<20;i++){look.registerShadowMeshes([mesh]);look.unregisterShadowMeshes([mesh]);}
  assert.equal(look.stats.registeredCasters,0);mesh.dispose();material.dispose();look.dispose();scene.dispose();engine.dispose();
});

test('shadow caster registration excludes ground and distant objects and caps the nearby list',async()=>{
  const {engine,scene}=setup();const look=createCityLook(scene);await look.ready;
  const material=new PBRMaterial('test-wall',scene);
  const near=Array.from({length:140},(_,i)=>{const mesh=MeshBuilder.CreateBox(`building-${i}`,{size:2},scene);mesh.position.set(i%14*3,2,Math.floor(i/14)*3);mesh.material=material;return mesh;});
  const ground=MeshBuilder.CreateGround('ground',{width:100,height:100},scene);ground.material=material;
  const far=MeshBuilder.CreateBox('far-building',{},scene);far.position.x=500;far.material=material;
  look.registerShadowMeshes([...near,ground,far]);look.updateFocus(new Vector3(0,0,0));
  assert.equal(look.stats.shadowCasters,120);assert.ok([1024,2048].includes(look.stats.shadowMapSize));
  const sun=scene.lights.find(light=>light.name==='city-sun')!;
  const map=sun.getShadowGenerator()!.getShadowMap()!;
  assert.equal(map.renderList!.length,120);assert.ok(!map.renderList!.includes(ground));assert.ok(!map.renderList!.includes(far));
  assert.equal(ground.receiveShadows,true);
  look.updateFocus({x:500,z:0});assert.equal(look.stats.shadowCasters,1);assert.ok(map.renderList!.includes(far));
  look.updateFocus({x:NaN,z:0});assert.equal(look.stats.shadowCasters,1);
  look.dispose();for(const mesh of [...near,ground,far])mesh.dispose();material.dispose();scene.dispose();engine.dispose();
});

test('mode and camera changes keep two lights and constant resources; disposal restores scene ownership',async()=>{
  const {engine,scene}=setup();const original=counts(scene);const previousExposure=scene.imageProcessingConfiguration.exposure;
  const previous=RawTexture.CreateRGBTexture(new Uint8Array(4*4*3),4,4,scene);scene.environmentTexture=previous;
  const imported=new PBRMaterial('source-glass',scene);const reflect=RawTexture.CreateRGBTexture(new Uint8Array(4*4*3),4,4,scene);
  imported.reflectionTexture=reflect;imported.environmentIntensity=.81;imported.emissiveColor.set(.02,.03,.04);imported.freeze();
  const before=counts(scene);const look=createCityLook(scene);await look.ready;look.applyImportedMaterial(imported);
  const cameras=[new FreeCamera('walk',Vector3.Zero(),scene),new FreeCamera('drive',Vector3.Zero(),scene)];look.attachCameras(cameras);look.attachCameras(cameras);
  const allocated=counts(scene);
  for(let i=0;i<12;i++)for(const mode of ['day','dusk','night'] as const){look.setMode(mode);look.updateFocus({x:i*40,z:0});}
  assert.deepEqual(counts(scene),allocated);assert.equal(scene.lights.length,2);
  assert.ok(imported.reflectionTexture===reflect);assert.deepEqual(imported.emissiveColor.asArray(),[.02,.03,.04]);
  look.dispose();look.dispose();assert.deepEqual(counts(scene),before);assert.ok(scene.environmentTexture===previous);
  assert.equal(imported.environmentIntensity,.81);assert.equal(imported.isFrozen,true);assert.equal(scene.imageProcessingConfiguration.exposure,previousExposure);
  for(const camera of cameras)camera.dispose();imported.dispose();reflect.dispose();previous.dispose();assert.deepEqual(counts(scene),original);scene.dispose();engine.dispose();
});

test('disposing look during environment loading keeps ready bounded and all owned resources released',async()=>{
  const {engine,scene}=setup();const baseline=counts(scene),look=createCityLook(scene);
  look.dispose();await look.ready;await Promise.resolve();assert.deepEqual(counts(scene),baseline);
  assert.equal(look.stats.environmentReady,false);look.setMode('night');look.updateFocus({x:0,z:0});assert.deepEqual(counts(scene),baseline);
  scene.dispose();engine.dispose();
});
