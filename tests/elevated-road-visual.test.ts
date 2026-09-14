import assert from 'node:assert/strict';
import test from 'node:test';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {createElevatedRoadVisual} from '../src/city/elevated-road-visual.ts';
import type {CityData,CityRoad,CityArea,Point2} from '../src/city/types.ts';
import type {ElevationPlan,RoadProfile} from '../src/city/elevation-types.ts';

const road=(id:string,points:Point2[],bridge=false,width=12):CityRoad=>({id,name:id,points,width,bridge,layer:bridge?1:0,tunnel:false,oneway:false,kind:'primary'});
const rectangle=(id:string,x:number,z:number,w:number,d:number):CityArea=>({id,name:id,rings:[[[x,z],[x+w,z],[x+w,z+d],[x,z+d],[x,z]]],triangles:[[[x,z],[x+w,z],[x+w,z+d]],[[x,z],[x+w,z+d],[x,z+d]]]});
function fixture(flat=false){
  const source=road('upper',[[0,0],[100,0],[200,0]],true),profile:RoadProfile={roadId:source.id,name:'upper',width:12,layer:1,bridge:true,estimated:true,
    points:[{x:0,z:0,y:flat?8:.075,s:0},{x:100,z:0,y:8,s:100},{x:200,z:0,y:8,s:200}]};
  const city={schemaVersion:1,meta:{bounds:{minX:-1000,maxX:1000,minZ:-1000,maxZ:1000}},roads:[source],buildings:[],water:[],green:[],land:[],landmarks:[],spawn:{x:-20,z:0,yaw:Math.PI/2,roadId:'ground'}} as unknown as CityData;
  const plan:ElevationPlan={profiles:[profile],byRoadId:new Map([[source.id,profile]]),junctions:[],stats:{roads:1,ramps:1,maxHeight:8,maxGrade:.08,estimated:true},demo:null};
  return{city,plan,profile};
}
function setup(){const engine=new NullEngine();engine.getCaps().fragmentDepthSupported=true;const scene=new Scene(engine),external=new PBRMaterial('external',scene);
  const counts=()=>({meshes:scene.meshes.length,materials:scene.materials.length,textures:scene.textures.length,geometries:scene.geometries.length,lights:scene.lights.length});return{engine,scene,external,counts};}
function vertices(mesh:ReturnType<typeof createElevatedRoadVisual>['meshes'][number]){const raw=mesh.getVerticesData('position')!;const result:number[][]=[];for(let i=0;i<raw.length;i+=3)result.push([raw[i]+mesh.position.x,raw[i+1]+mesh.position.y,raw[i+2]+mesh.position.z]);return result;}

test('deck follows shared heights and slope normals while city and profile data stay unchanged',()=>{
  const{city,plan}=fixture(),before=JSON.stringify({city,profiles:plan.profiles}),{engine,scene}=setup(),visual=createElevatedRoadVisual(scene,city,plan);
  const deck=visual.meshes.filter(mesh=>mesh.metadata?.elevatedRole==='deck');assert.ok(deck.length>0,'elevated deck must be rendered');
  const points=deck.flatMap(vertices);assert.ok(points.some(p=>Math.abs(p[0])<1e-5&&Math.abs(p[1]-.075)<1e-5));assert.ok(points.some(p=>Math.abs(p[0]-100)<1e-5&&Math.abs(p[1]-8)<1e-5));
  for(const mesh of deck){const points=vertices(mesh),normals=mesh.getVerticesData('normal')!;for(let i=0;i<points.length;i++){const[x,y]=points[i];assert.ok(Math.abs(y-(x<100?.075+x*.07925:8))<1e-5);assert.ok(normals[i*3+1]>.99);if(x<99)assert.ok(normals[i*3]<-.07,'ramp normal must tilt against ascent');}}
  assert.equal(JSON.stringify({city,profiles:plan.profiles}),before);visual.dispose();scene.dispose();engine.dispose();
});

test('paint follows the slope and has interrupted lane dashes rather than continuous luminous bands',()=>{
  const{city,plan}=fixture(),{engine,scene}=setup(),visual=createElevatedRoadVisual(scene,city,plan),paint=visual.meshes.filter(mesh=>mesh.metadata?.elevatedRole==='paint');assert.ok(paint.length>0);
  for(const mesh of paint){for(const[x,y]of vertices(mesh))assert.ok(Math.abs(y-(x<100?.075+x*.07925:8)-.026)<1e-4,'paint must be just above this road, including its ramp');const material=mesh.material as PBRMaterial;assert.deepEqual(material.emissiveColor.asArray(),[0,0,0]);}
  const laneVertices=paint.flatMap(vertices).filter(p=>Math.abs(p[2]-3)<.1);assert.ok(laneVertices.length>0);assert.equal(laneVertices.some(p=>p[0]>4.1&&p[0]<8.9),false,'the dashed lane retains a five metre gap');
  const colors=paint.flatMap(mesh=>Array.from(mesh.getVerticesData('color')!));assert.ok(colors.some((v,i)=>i%4===0&&v<.8),'paint has yellow/white vertex colours');
  visual.dispose();scene.dispose();engine.dispose();
});

test('guardrails leave shared road junctions and the ground entrance open',()=>{
  const{city,plan}=fixture();plan.junctions=[{key:'middle',x:150,z:0,ground:false,roadIds:['upper','branch']}];city.roads.push(road('branch',[[150,0],[150,50]],true,8));
  const{engine,scene}=setup(),visual=createElevatedRoadVisual(scene,city,plan),rails=visual.meshes.filter(mesh=>mesh.metadata?.elevatedRole==='structure');assert.ok(rails.length>0);
  for(const mesh of rails){const p=vertices(mesh);for(const[x,y,z]of p){if(y>8.3&&Math.abs(z)>5)assert.ok(Math.abs(x-150)>=6,'side barriers must not cross the shared junction');if(x<3)assert.ok(y<.5,'no raised wall at the ground start');}}
  visual.dispose();scene.dispose();engine.dispose();
});

test('support columns leave all lower roads, buildings, water and park grounds clear',()=>{
  const{city,plan}=fixture(true);city.roads.push(road('lower',[[70,-100],[70,100]],false,28));city.water=[rectangle('water',115,-15,28,30)];city.green=[rectangle('park',150,-20,60,40)];
  city.buildings=[{...rectangle('building',22,-15,35,30),kind:'yes',height:10,minHeight:0,heightSource:'osm_height',roof:[]}];
  const{engine,scene}=setup(),visual=createElevatedRoadVisual(scene,city,plan);assert.ok(visual.stats.pillars>0,'unobstructed support sites should still be built');
  for(let x=0;x<=210;x+=.5)for(let z=-7;z<=7;z+=.5){if((x>=55&&x<=85)||(x>=114&&x<=144)||(x>=149&&x<=210)||(x>=21&&x<=58))assert.equal(visual.blocked(x,z,1),false,`column obstructs reserved ground at ${x},${z}`);}
  const hit:number[][]=[];for(let x=0;x<200;x+=.25)for(let z=-5;z<=5;z+=.25)if(visual.blocked(x,z,1))hit.push([x,z]);assert.ok(hit.length>0);
  for(const[x,z]of hit){assert.equal(visual.blocked(x,z,9),false,'ground column must not block the road above');assert.equal(visual.blocked(x,z,-1),false);}
  visual.dispose();assert.equal(visual.blocked(hit[0][0],hit[0][1],1),false);scene.dispose();engine.dispose();
});

test('shared materials and tiled geometry stay bounded and disposal preserves outside resources',()=>{
  const{city,plan}=fixture(true),{engine,scene,external,counts}=setup(),before=counts(),visual=createElevatedRoadVisual(scene,city,plan),during=counts();
  assert.ok(during.materials-before.materials<=3);assert.equal(during.lights,before.lights);assert.equal(during.textures,before.textures);assert.ok(visual.stats.meshes<=100&&visual.stats.triangles<=160000);
  for(const mesh of visual.meshes){assert.match(mesh.name,/^viaduct-/);assert.equal(mesh.receiveShadows,true);assert.equal(mesh.isPickable,false);assert.ok(mesh.material instanceof PBRMaterial);assert.equal((mesh.material as PBRMaterial).useLogarithmicDepth,true);}
  for(let i=0;i<10000;i++)visual.blocked(i%200,i%12,1);assert.deepEqual(counts(),during);visual.dispose();visual.dispose();assert.deepEqual(counts(),before);assert.equal(external.isFrozen,false);scene.dispose();engine.dispose();
});

test('split-way corners have one shared round deck join and exposed endpoints have no extra cap',()=>{
  const{city,plan,profile}=fixture(true);profile.points=[{x:0,y:8,z:0,s:0,nodeKey:'0,0'},{x:100,y:8,z:0,s:100,nodeKey:'100,0'}];city.roads[0].points=[[0,0],[100,0]];
  const branch:RoadProfile={...profile,roadId:'branch',points:[{x:100,y:8,z:0,s:0,nodeKey:'100,0'},{x:100,y:8,z:100,s:100,nodeKey:'100,100'}]};
  plan.profiles.push(branch);plan.byRoadId.set('branch',branch);plan.junctions=[{key:'100,0',x:100,z:0,ground:false,roadIds:['upper','branch']}];city.roads.push(road('branch',[[100,0],[100,100]],true));
  const{engine,scene}=setup(),visual=createElevatedRoadVisual(scene,city,plan),seen=new Set<string>();let corner=false;
  for(const mesh of visual.meshes.filter(mesh=>mesh.metadata?.elevatedRole==='deck')){const p=vertices(mesh),indices=mesh.getIndices()!;
    for(let i=0;i<indices.length;i+=3){const triangle=[p[indices[i]],p[indices[i+1]],p[indices[i+2]]],key=triangle.map(v=>v.map(n=>n.toFixed(5)).join(',')).sort().join('|');assert.equal(seen.has(key),false,'shared junction must not contain duplicate coplanar faces');seen.add(key);
      if(triangle.some(v=>v[0]>102&&v[2]<-2))corner=true;
    }
    for(const v of p){assert.ok(v[0]>=0,'exposed start has no backward cap');assert.ok(v[2]<=100,'exposed end has no forward cap');}
  }
  assert.ok(corner,'round support outside either strip must have visible road beneath it');visual.dispose();scene.dispose();engine.dispose();
});
