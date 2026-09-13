import test from 'node:test';
import assert from 'node:assert/strict';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder.js';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Color4} from '@babylonjs/core/Maths/math.color.js';
import {createCityLook} from '../src/city/look.ts';
import {createFacadePixels} from '../src/city/city-facade-textures.ts';
import type {BuildingStyle} from '../src/city/building-detail-types.ts';

function setup(){
  const engine=new NullEngine();engine.getCaps().fragmentDepthSupported=true;
  // Babylon's NullEngine omits raw cube upload overrides. Retain its real internal
  // texture ownership while adapting only the unavailable GPU upload boundary.
  engine.createRawCubeTexture=(data,size,format,type,mipmaps,invertY,sampling,compression)=>{
    const texture=engine.createRawTexture(data?.[0]??null,size,size,format,mipmaps,invertY,sampling,compression,type);
    texture.isCube=true;return texture;
  };
  engine.updateRawCubeTexture=(texture,data,format,type,invertY)=>engine.updateRawTexture(texture,data[0],format,invertY,null,type);
  return {engine,scene:new Scene(engine)};
}
const resources=(scene:Scene)=>({materials:scene.materials.length,textures:scene.textures.length,lights:scene.lights.length,
  meshes:scene.meshes.length,layers:scene.layers.length,effects:scene.effectLayers?.length??0,postProcesses:scene.postProcesses.length});
const styles:BuildingStyle[]=['glass','masonry','concrete'];

test('facade atlases have valid RGB dimensions, dark roof texels and selective warm/cool windows',()=>{
  for(const style of styles){
    const atlas=createFacadePixels(style);
    assert.equal(atlas.size,512);assert.equal(atlas.diffuse.length,512*512*3);assert.equal(atlas.emission.length,atlas.diffuse.length);
    assert.equal(atlas.size*3%4,0,'RGB upload rows have four-byte alignment');
    let lit=0,warm=0,cool=0;
    for(let i=0;i<atlas.emission.length;i+=3){
      const r=atlas.emission[i],g=atlas.emission[i+1],b=atlas.emission[i+2];
      if(r||g||b){lit++;if(r>b*1.2)warm++;if(b>r*1.2)cool++;}
    }
    assert.ok(lit>512*512*.05&&lit<512*512*.5,'some windows emit and most facade area stays dark');
    assert.ok(warm>100&&cool>100,'both interior light temperatures are present');
    for(const [x,y] of [[0,0],[511,0],[0,511],[511,511]]){
      const index=(y*512+x)*3;
      assert.deepEqual([...atlas.emission.slice(index,index+3)],[0,0,0]);
      assert.ok(atlas.diffuse[index]>20,'the roof has an opaque non-black base color');
      assert.deepEqual([...atlas.diffuse.slice(index,index+3)],[...atlas.diffuse.slice(0,3)],'bilinear wrap gives the same roof colour');
    }
  }
});

test('three authored facade styles are deterministic and visibly distinct',()=>{
  const [glass,masonry,concrete]=styles.map(createFacadePixels);
  assert.deepEqual(createFacadePixels('glass'),glass);
  assert.notDeepEqual(glass.diffuse,masonry.diffuse);assert.notDeepEqual(masonry.diffuse,concrete.diffuse);
  const mean=(a:Uint8Array)=>a.reduce((sum,n)=>sum+n,0)/a.length;
  assert.ok(mean(masonry.diffuse)>mean(glass.diffuse)+25,'stone is materially lighter than glass');
  assert.notDeepEqual(glass.emission,concrete.emission);
});

test('look starts at night with three building variants, two lights and preserved building alias',()=>{
  const {engine,scene}=setup();const look=createCityLook(scene);
  assert.equal(look.getMode(),'night');
  assert.ok(look.buildingMaterials);
  assert.equal(new Set(Object.values(look.buildingMaterials)).size,3);
  assert.ok(Object.values(look.buildingMaterials).includes(look.materials.building));
  assert.equal(scene.lights.length,2);
  for(const material of Object.values(look.buildingMaterials)){
    assert.ok(material.diffuseTexture&&material.emissiveTexture);
    assert.equal((material.diffuseTexture as RawTexture).uScale,1/8);
    assert.equal((material.diffuseTexture as RawTexture).vScale,1/8);
    assert.deepEqual(material.emissiveColor.asArray(),[0,0,0]);
    assert.equal(material.emissiveTexture.level,.65);assert.equal(material.alpha,1);assert.equal(material.useLogarithmicDepth,true);
  }
  const nightBrightness=scene.clearColor.r+scene.clearColor.g+scene.clearColor.b;
  look.setMode('day');
  assert.ok(scene.clearColor.r+scene.clearColor.g+scene.clearColor.b>nightBrightness*2);
  for(const material of Object.values(look.buildingMaterials)){
    assert.deepEqual(material.emissiveColor.asArray(),[0,0,0]);assert.equal(material.emissiveTexture?.level,0);
  }
  look.dispose();scene.dispose();engine.dispose();
});

test('glow includes only explicitly registered live meshes, deduplicates and survives mode cycles',async()=>{
  const {engine,scene}=setup();const look=createCityLook(scene);
  const neon=MeshBuilder.CreateBox('neon',{},scene),wall=MeshBuilder.CreateBox('wall',{},scene);
  assert.equal(look.stats.glowMeshes,0);
  const glow=scene.getGlowLayerByName('city-neon-glow');assert.ok(glow);
  assert.equal(glow.shouldRender(),false,'an empty registration must never render all city emission');
  look.registerGlowMeshes([neon,neon]);
  assert.equal(look.stats.glowMeshes,1);assert.equal(glow.hasMesh(neon),true);assert.equal(glow.hasMesh(wall),true,'unlit geometry must still write occlusion depth');
  assert.equal(look.stats.glowEnabled,true);
  look.setMode('day');assert.equal(look.stats.glowEnabled,false);
  look.setMode('dusk');look.setMode('night');assert.equal(look.stats.glowEnabled,true);
  assert.strictEqual(scene.getGlowLayerByName('city-neon-glow'),glow);
  await new Promise(resolve=>setTimeout(resolve,20));
  neon.dispose();assert.equal(look.stats.glowMeshes,0);
  wall.dispose();look.dispose();scene.dispose();engine.dispose();
});

test('unregistered emissive walls remain black depth occluders while registered textureless light keeps its colour',()=>{
  const {engine,scene}=setup();const look=createCityLook(scene);
  const wall=MeshBuilder.CreateBox('foreground-wall',{},scene),lamp=MeshBuilder.CreateBox('light-behind-wall',{},scene);
  const wallMaterial=new StandardMaterial('unregistered-emissive-wall',scene);wallMaterial.emissiveColor.set(1,.2,.1);
  wallMaterial.emissiveTexture=RawTexture.CreateRGBTexture(new Uint8Array(4*4*3).fill(255),4,4,scene);wall.material=wallMaterial;
  const lampMaterial=new StandardMaterial('registered-lamp',scene);lampMaterial.emissiveColor.set(.2,.6,.9);lamp.material=lampMaterial;
  look.registerGlowMeshes([lamp]);const glow=scene.getGlowLayerByName('city-neon-glow')!;
  assert.equal(glow.hasMesh(wall),true);
  const color=new Color4();glow.customEmissiveColorSelector(wall,wall.subMeshes![0],wallMaterial,color);
  assert.deepEqual([color.r,color.g,color.b,color.a],[0,0,0,1]);
  assert.equal(glow.customEmissiveTextureSelector(wall,wall.subMeshes![0],wallMaterial),null);
  glow.customEmissiveColorSelector(lamp,lamp.subMeshes![0],lampMaterial,color);
  assert.deepEqual([color.r,color.g,color.b],[.2,.6,.9]);
  wallMaterial.emissiveTexture.dispose();wall.dispose();lamp.dispose();wallMaterial.dispose();lampMaterial.dispose();look.dispose();scene.dispose();engine.dispose();
});

test('registered background emission follows texture levels and uniform vertex tint without illuminating black roof texels',()=>{
  const {engine,scene}=setup();const look=createCityLook(scene),mesh=MeshBuilder.CreateBox('source-building',{},scene);
  const material=look.buildingMaterials.glass;mesh.material=material;
  mesh.setVerticesData('color',Array.from({length:mesh.getTotalVertices()},()=>[.5,.75,1,1]).flat());
  look.registerGlowMeshes([mesh]);const glow=scene.getGlowLayerByName('city-neon-glow')!;const color=new Color4();
  for(const [mode,level] of [['day',0],['dusk',.24],['night',.65]] as const){
    look.setMode(mode);assert.equal(material.emissiveTexture?.level,level);assert.deepEqual(material.emissiveColor.asArray(),[0,0,0]);
    glow.customEmissiveColorSelector(mesh,mesh.subMeshes![0],material,color);
    assert.deepEqual([color.r,color.g,color.b],[level*.5,level*.75,level]);
    assert.strictEqual(glow.customEmissiveTextureSelector(mesh,mesh.subMeshes![0],material),material.emissiveTexture);
    // StandardMaterial adds the constant term to its sampled texture term.
    const atlas=createFacadePixels('glass');
    assert.equal(material.emissiveColor.r+atlas.emission[0]/255*level,0);
  }
  mesh.dispose();look.dispose();scene.dispose();engine.dispose();
});

test('textured standard windows preserve curtain masks and their coloured constant emission',()=>{
  const {engine,scene}=setup();const look=createCityLook(scene),mesh=MeshBuilder.CreateBox('curtained-window',{},scene);
  const material=new StandardMaterial('warm-curtain-window',scene);material.emissiveColor.set(.3,.6,.9);
  const curtain=RawTexture.CreateRGBTexture(new Uint8Array(4*4*3).fill(120),4,4,scene);curtain.level=.5;
  material.diffuseTexture=curtain;mesh.material=material;look.registerGlowMeshes([mesh]);
  const glow=scene.getGlowLayerByName('city-neon-glow')!;const color=new Color4();
  assert.ok(glow.customEmissiveTextureSelector(mesh,mesh.subMeshes![0],material)===curtain,'the existing diffuse atlas must mask the constant window emission');
  glow.customEmissiveColorSelector(mesh,mesh.subMeshes![0],material,color);
  assert.deepEqual([color.r,color.g,color.b],[.15,.3,.45]);
  mesh.dispose();material.dispose();curtain.dispose();look.dispose();scene.dispose();engine.dispose();
});

test('repeated lighting visits do not allocate materials, textures, lights or glow layers',async()=>{
  const {engine,scene}=setup();const initial=resources(scene);const look=createCityLook(scene);
  for(const mode of ['day','dusk','night'] as const)look.setMode(mode);
  await new Promise(resolve=>setTimeout(resolve,20));
  const allocated=resources(scene);
  for(let i=0;i<90;i++)for(const mode of ['day','dusk','night'] as const)look.setMode(mode);
  assert.deepEqual(resources(scene),allocated);assert.equal(scene.lights.length,2);assert.equal(scene.effectLayers.length,1);
  assert.equal(Object.isFrozen(look.stats),true);
  look.dispose();look.dispose();assert.deepEqual(resources(scene),initial);
  assert.equal(look.stats.glowEnabled,false);
  scene.dispose();engine.dispose();
});

test('imported landmark material changes are selective, reversible and never steal texture ownership',()=>{
  const {engine,scene}=setup();
  const previous=RawTexture.CreateRGBTexture(new Uint8Array(4*4*3),4,4,scene);scene.environmentTexture=previous;
  const glass=new PBRMaterial('landmark-glass',scene);glass.emissiveColor.set(.02,.03,.04);glass.environmentIntensity=.8;
  const stone=new StandardMaterial('landmark-stone',scene);stone.emissiveColor.set(.01,.02,.03);
  const ownedReflection=RawTexture.CreateRGBTexture(new Uint8Array(4*4*3),4,4,scene);
  const owned=new PBRMaterial('landmark-owned-glass',scene);owned.reflectionTexture=ownedReflection;
  const glassEmission=glass.emissiveColor.clone(),stoneEmission=stone.emissiveColor.clone();
  const initial=resources(scene);const look=createCityLook(scene);
  look.applyImportedMaterial(glass);look.applyImportedMaterial(glass);look.applyImportedMaterial(stone);look.applyImportedMaterial(owned);
  assert.ok(glass.emissiveColor.b>glassEmission.b);
  assert.ok(stone.emissiveColor.equals(stoneEmission));
  assert.strictEqual(owned.reflectionTexture,ownedReflection);
  look.setMode('day');assert.ok(glass.emissiveColor.equals(glassEmission));
  look.setMode('night');look.dispose();
  assert.ok(glass.emissiveColor.equals(glassEmission));assert.ok(stone.emissiveColor.equals(stoneEmission));
  assert.equal(glass.environmentIntensity,.8);assert.equal(glass.reflectionTexture,null);
  assert.strictEqual(scene.environmentTexture,previous);assert.strictEqual(owned.reflectionTexture,ownedReflection);
  assert.deepEqual(resources(scene),initial);
  assert.ok(scene.materials.includes(glass)&&scene.materials.includes(stone));
  glass.dispose();stone.dispose();owned.dispose();ownedReflection.dispose();previous.dispose();scene.dispose();engine.dispose();
});
