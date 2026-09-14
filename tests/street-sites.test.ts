import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { createArchitectureMaterials } from '../src/city/architecture-tile.ts';
import { createStreetCollision, createStreetTile, validateStreetManifest } from '../src/city/street-sites.ts';
import type { StreetSite } from '../src/city/architecture-types.ts';

const site:StreetSite={id:'bus-1',sourceId:'node/1',kind:'bus-stop',name:'真实站名',x:10,z:20,sourceX:10,sourceZ:20,roadName:'源路名',yaw:0,shelter:true,placementSource:'osm-adapted',modelSource:'authored'};
test('all street collision remains independent of rendered tiles, height and yaw match models',()=>{
 const sites=[site,{...site,id:'bench-2',sourceId:'node/2',kind:'bench' as const,x:2000,z:20,shelter:false,yaw:Math.PI/2}],collision=createStreetCollision(sites,()=>2);
 assert.equal(collision.blocked(10,20,2.2),true);assert.equal(collision.blocked(10,20,0),false);assert.equal(collision.blocked(10,20,6),false);
 assert.equal(collision.blocked(2000,20,2.3),true);assert.equal(collision.blocked(2000,22,2.3),false);
});
test('street tiles share six PBR materials, do not allocate lights and fully dispose owned resources',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),pool=createArchitectureMaterials(scene),baseline=scene.materials.length;
 const tile=createStreetTile(scene,[site],pool,()=>2,{labels:false});
 assert.ok(tile.meshes.length>0&&tile.meshes.length<=6);assert.equal(scene.lights.length,0);assert.equal(scene.materials.length,baseline);
 for(const mesh of tile.meshes){mesh.computeWorldMatrix(true);assert.ok(mesh.getBoundingInfo().boundingBox.minimumWorld.y>=2);}
 tile.setEnabled(false);assert.ok(tile.meshes.every(m=>!m.isEnabled()));tile.dispose();tile.dispose();assert.equal(scene.meshes.length,0);assert.equal(scene.materials.length,baseline);
 pool.dispose();scene.dispose();engine.dispose();
});
test('street manifest rejects malformed yaw, source positions and unbounded geometry claims',()=>{
 const source={meta:{source:{sha256:'a'.repeat(64)},projection:'EPSG:32651',originWgs84:[121.49,31.23]}} as any;
 const manifest={schemaVersion:1,meta:{citySourceSha256:'a'.repeat(64),projection:'EPSG:32651',originWgs84:[121.49,31.23]},sites:[site]};
 assert.equal(validateStreetManifest(manifest,source),true);
 for(const changed of [{yaw:NaN},{sourceX:1000},{placementSource:'osm'},{sourceId:'made-up'},{kind:'unknown'}])assert.equal(validateStreetManifest({...manifest,sites:[{...site,...changed}]},source),false);
});
