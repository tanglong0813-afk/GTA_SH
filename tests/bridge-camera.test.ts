import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoadSurface} from '../src/city/road-surface.ts';
import {clipElevatedCamera} from '../src/city/bridge-camera.ts';
import type {ElevationPlan,RoadProfile} from '../src/city/elevation-types.ts';

function surface(rows:Array<{id:string;start:number;end?:number}>) {
 const profiles:RoadProfile[]=rows.map(({id,start,end=start})=>({roadId:id,name:id,width:12,points:[{x:0,z:-50,y:start,s:0},{x:0,z:50,y:end,s:100}],layer:1,bridge:true,estimated:true}));
 const plan:ElevationPlan={profiles,byRoadId:new Map(profiles.map(p=>[p.roadId,p])),junctions:[],stats:{roads:profiles.length,ramps:0,maxHeight:20,maxGrade:.08,estimated:true},demo:null};
 return createRoadSurface(plan);
}
const clear=()=>false;

test('ground chase camera remains below the six metre bridge on the anchor-to-eye ray',()=>{
 const roads=surface([{id:'deck',start:6.075}]),anchor={x:0,y:1.45,z:0},desired={x:0,y:6.4,z:-12};
 const actual=clipElevatedCamera(anchor,desired,roads,clear);
 assert.ok(actual.y<5.325&&actual.y>4.9);assert.ok(actual.z>desired.z&&actual.z<0);
 assert.ok(Math.abs((actual.y-anchor.y)/(desired.y-anchor.y)-actual.z/desired.z)<1e-9);
 assert.deepEqual(anchor,{x:0,y:1.45,z:0});assert.deepEqual(desired,{x:0,y:6.4,z:-12});
});

test('camera above a bridge does not collide with its own road surface',()=>{
 const roads=surface([{id:'deck',start:6.075}]),anchor={x:0,y:7.45,z:0},desired={x:0,y:12.4,z:-12};
 assert.equal(roads.ceilingAt(0,0,anchor.y),null);
 assert.deepEqual(clipElevatedCamera(anchor,desired,roads,clear),desired);
});

test('the lowest deck above a middle-layer actor limits the camera independently of ground',()=>{
 const roads=surface([{id:'lower',start:6.075},{id:'upper',start:12.075},{id:'top',start:18.075}]);
 assert.ok(Math.abs(roads.ceilingAt(0,0,7.45)!-11.475)<1e-9);
 const actual=clipElevatedCamera({x:0,y:7.45,z:0},{x:0,y:12.4,z:-12},roads,clear);
 assert.ok(actual.y<11.325&&actual.y>10.9);
});

test('sloping bridge clearance is sampled along the complete camera ray',()=>{
 const roads=surface([{id:'slope',start:2.075,end:10.075}]),anchor={x:0,y:1.45,z:0},desired={x:0,y:6.4,z:-12};
 assert.ok(Math.abs(roads.ceilingAt(0,-10,1.45)!-4.675)<1e-9);
 const actual=clipElevatedCamera(anchor,desired,roads,clear),ceiling=roads.ceilingAt(actual.x,actual.z,anchor.y);
 assert.ok(ceiling!==null);assert.ok(actual.y<ceiling-.15);assert.ok(actual.z>-9);
});

test('unobstructed and already low cameras retain their requested position',()=>{
 const roads=surface([{id:'deck',start:6.075}]);
 const outside={x:20,y:6.4,z:-12},below={x:0,y:3,z:-12};
 assert.deepEqual(clipElevatedCamera({x:20,y:1.45,z:0},outside,roads,clear),outside);
 assert.deepEqual(clipElevatedCamera({x:0,y:1.45,z:0},below,roads,clear),below);
 assert.equal(roads.ceilingAt(20,0,1.45),null);
});

test('the three-dimensional obstacle callback clips pillars even without a bridge overhead',()=>{
 const roads=surface([]),anchor={x:0,y:2,z:0},desired={x:0,y:4,z:-10};
 const actual=clipElevatedCamera(anchor,desired,roads,(x,y,z)=>Math.abs(x)<1&&y>2.5&&z<=-4&&z>=-5);
 assert.ok(actual.z>-4&&actual.z<-3.5);assert.ok(actual.y>2.5&&actual.y<2.8);
});

test('non-finite desired camera positions fall back to the finite anchor',()=>{
 const roads=surface([]),anchor={x:2,y:3,z:4};
 assert.deepEqual(clipElevatedCamera(anchor,{x:NaN,y:5,z:6},roads,clear),anchor);
 assert.equal(roads.ceilingAt(NaN,0,2),null);
});
