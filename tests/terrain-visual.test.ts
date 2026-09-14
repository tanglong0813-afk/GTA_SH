import test from 'node:test';
import assert from 'node:assert/strict';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {createTerrainVisual} from '../src/city/terrain-visual.ts';
import type {TerrainData} from '../src/city/terrain-types.ts';

test('terrain matches height vertices, owns resources and leaves the source material intact',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),material=new PBRMaterial('green',scene);
 const data={tiles:[{id:'0',positions:[0,0,0,10,1,0,10,0,10],indices:[0,2,1],bounds:[0,0,10,10]}],stats:{tiles:1,triangles:1,vertices:3,maxDelta:1,areaSquareMetres:50,raisedAreaSquareMetres:50}} as TerrainData;
 const baseline={meshes:scene.meshes.length,materials:scene.materials.length,textures:scene.textures.length,lights:scene.lights.length};
 const visual=createTerrainVisual(scene,data,material);const positions=visual.meshes[0].getVerticesData('position')!;
 assert.ok(Math.abs(positions[4]-1.03)<1e-6);assert.ok(visual.meshes[0].receiveShadows);assert.notEqual(visual.meshes[0].material,material);assert.equal(scene.lights.length,baseline.lights);assert.equal(visual.stats.triangles,1);
 visual.dispose();visual.dispose();assert.equal(scene.meshes.length,baseline.meshes);assert.equal(scene.materials.length,baseline.materials);assert.equal(scene.textures.length,baseline.textures);assert.ok(!material.isFrozen);scene.dispose();engine.dispose();
});
