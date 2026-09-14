import test from 'node:test';
import assert from 'node:assert/strict';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {generateRainLayout,createRainPuddles,puddleOutline} from '../src/city/rain-puddles.ts';
import type {CityData,CityRoad,Point2} from '../src/city/types.ts';
const road=(id='r',patch:Partial<CityRoad>={}):CityRoad=>({id,name:'test',kind:'residential',width:12,points:[[0,0],[300,0]],bridge:false,tunnel:false,layer:0,oneway:false,...patch});
const data=(roads=[road()]):CityData=>({schemaVersion:1,meta:{id:'test',name:'',bboxWgs84:[0,0,1,1],originWgs84:[0,0],projection:'EPSG:32651',units:'metres',bounds:{minX:-100,maxX:400,minZ:-100,maxZ:100},source:{url:'',sha256:'',snapshot:'',attribution:'',license:''},counts:{roads:roads.length,buildings:0,green:0,water:0},heightSources:{},limitations:[]},roads,buildings:[],green:[],water:[],land:[],landmarks:[],spawn:{x:10,z:0,yaw:0,roadId:'r'}});
test('authored wet patches are deterministic and lie inside the source road with tapered banks',()=>{
 const city=data(),old=structuredClone(city),a=generateRainLayout(city,()=>0),b=generateRainLayout(city,()=>0);
 assert(a.pools.length>3);assert.deepEqual(a,b);assert.deepEqual(city,old);
 for(const p of a.pools){assert.equal(p.source,'authored');assert.equal(p.roadId,'r');for(const [x,z]of puddleOutline(p)){assert(x>0&&x<300);assert(Math.abs(z)<6);}}
});
test('bridges, tunnels, links, raised and sloping surfaces never receive horizontal puddles',()=>{
 for(const patch of [{bridge:true},{tunnel:true},{layer:1},{kind:'primary_link'}])assert.equal(generateRainLayout(data([road('x',patch)]),()=>0).pools.length,0);
 assert.equal(generateRainLayout(data(),()=>1).pools.length,0);
 assert.equal(generateRainLayout(data(),x=>x*.02).pools.length,0);
 assert.equal(generateRainLayout(data(),()=>NaN).pools.length,0);
});
test('building, green and water polygons reject wet patches including narrow obstacles',()=>{
 const block:Point2[][]=[[[0,-10],[300,-10],[300,10],[0,10],[0,-10]]];
 for(const key of ['water','green','buildings']as const){const city=data();if(key==='buildings')city.buildings=[{id:'b',name:'',kind:'',rings:block,roof:[],height:10,minHeight:0,heightSource:'osm_height'}];else city[key]=[{id:'b',name:'',rings:block,triangles:[]}];assert.equal(generateRainLayout(city,()=>0).pools.length,0);}
});
test('overlapping source roads do not stack semi-transparent puddles',()=>{
 const city=data([road('a'),road('b',{points:[[300,0],[0,0]]})]),layout=generateRainLayout(city,()=>0);
 for(let i=0;i<layout.pools.length;i++)for(let j=i+1;j<layout.pools.length;j++){const a=layout.pools[i],b=layout.pools[j];if(Math.abs(a.z-b.z)<.05)assert(Math.abs(a.x-b.x)>(a.length+b.length)/2,'long same-gutter pools must not overlap');}
});
test('wet patch rendering reuses two meshes and bounded geometry across focus and lighting changes',()=>{
 const engine=new NullEngine(),scene=new Scene(engine);const sharedBRDF=new PBRMaterial('warm-scene-brdf',scene);sharedBRDF.dispose();const before={meshes:scene.meshes.length,materials:scene.materials.length,textures:scene.textures.length,lights:scene.lights.length};
 const wet=createRainPuddles(scene,data(),()=>0,null);
 wet.update({x:120,z:0},4);assert(wet.stats.shown>0);assert.equal(wet.meshes.length,2);
 for(const mesh of wet.meshes){const positions=mesh.getVerticesData('position')!,indices=mesh.getIndices()!;for(let i=0;i<indices.length;i+=3){const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;const normalY=(positions[b+2]-positions[a+2])*(positions[c]-positions[a])-(positions[b]-positions[a])*(positions[c+2]-positions[a+2]);assert(normalY>1e-8,'wet patches face upward without degenerate triangles');}}
 const allocated=[scene.meshes.length,scene.materials.length,scene.textures.length];
 for(let i=0;i<500;i++){wet.setMode(i%3===0?'day':i%3===1?'dusk':'night');wet.update({x:i%2?120:220,z:0},i%4?4:700);}
 assert.deepEqual([scene.meshes.length,scene.materials.length,scene.textures.length],allocated);assert.equal(scene.lights.length,before.lights);assert(wet.stats.shown<=160);assert(wet.stats.activeTriangles<=160*96);
 wet.dispose();wet.dispose();assert.deepEqual({meshes:scene.meshes.length,materials:scene.materials.length,textures:scene.textures.length,lights:scene.lights.length},before);scene.dispose();engine.dispose();
});
