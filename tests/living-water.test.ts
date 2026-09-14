import test from 'node:test';
import assert from 'node:assert/strict';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera.js';
import {Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {createLivingWater} from '../src/city/living-water.ts';
import type {CityArea} from '../src/city/types.ts';
const areas:CityArea[]=[{id:'river',name:'',rings:[[[0,0],[100,0],[100,100],[0,100],[0,0]]],triangles:[]}];
test('water preserves exact supplied geometry and independent mirror planes',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),mesh=MeshBuilder.CreateGround('source-water',{width:100,height:100},scene);mesh.position.y=.015;
 const original=mesh.getVerticesData('position')!.slice(),water=createLivingWater(scene,areas,[mesh],{shoreResolution:32});
 assert.deepEqual(mesh.getVerticesData('position'),original);assert.equal(mesh.position.y,.015);assert.equal(water.waterMirror.mirrorPlane.d,.015);assert(Math.abs(water.roadMirror.mirrorPlane.d-.083)<1e-9);assert.equal(water.waterMirror.getSize().width,512);assert.equal(water.roadMirror.getSize().width,512);assert.equal(scene.lights.length,0);
 water.dispose();scene.dispose();engine.dispose();
});
test('reflection lists follow new and disposed meshes and exclude feedback surfaces',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),surface=MeshBuilder.CreateGround('source-water',{},scene),building=MeshBuilder.CreateBox('building',{},scene),wet=MeshBuilder.CreateGround('wet',{},scene);wet.metadata={reflectionExcluded:true};
 const water=createLivingWater(scene,areas,[surface],{shoreResolution:32});water.setReflectionMeshes([surface,building,wet]);
 assert.deepEqual(water.waterMirror.renderList?.map(m=>m.name),['building']);assert.deepEqual(water.roadMirror.renderList?.map(m=>m.name),['building']);
 const streamed=MeshBuilder.CreateBox('streamed-building',{},scene);water.update(.016,{x:0,z:0},'day');assert(water.waterMirror.renderList!.includes(streamed));building.dispose();water.update(.016,{x:0,z:0},'day');assert(!water.waterMirror.renderList!.includes(building));
 water.dispose();scene.dispose();engine.dispose();
});
test('moving reflection cadence settles and repeated updates release all owned resources',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),camera=new FreeCamera('camera',new Vector3(0,5,-20),scene);scene.activeCamera=camera;
 const warm=new PBRMaterial('warm',scene);warm.dispose();const source=MeshBuilder.CreateGround('source-water',{},scene),old=new PBRMaterial('old-water',scene);source.material=old;
 const baseline=[scene.meshes.length,scene.materials.length,scene.textures.length,scene.lights.length],water=createLivingWater(scene,areas,[source],{shoreResolution:32});const allocated=[scene.meshes.length,scene.materials.length,scene.textures.length,scene.lights.length];
 camera.position.x+=5;water.update(.016,{x:0,z:0},'day');assert.equal(water.waterMirror.refreshRate,1);
 for(let i=0;i<100;i++)water.update(.016,{x:0,z:0},'day');assert.equal(water.waterMirror.refreshRate,3);assert.equal(water.roadMirror.refreshRate,2);
 camera.rotation.y+=.4;camera.getViewMatrix(true);water.update(.016,{x:0,z:0},'day');assert.equal(water.waterMirror.refreshRate,1,'turning the camera without moving its focus refreshes mirrors');
 for(let i=0;i<500;i++)water.update(.016,{x:0,z:0},i%3===0?'day':i%3===1?'dusk':'night');assert.deepEqual([scene.meshes.length,scene.materials.length,scene.textures.length,scene.lights.length],allocated);
 water.dispose();water.dispose();assert.equal(source.material,old);assert.deepEqual([scene.meshes.length,scene.materials.length,scene.textures.length,scene.lights.length],baseline);scene.dispose();engine.dispose();
});
