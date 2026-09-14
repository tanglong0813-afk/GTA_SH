import test from 'node:test';
import assert from 'node:assert/strict';
import { createVehicle, stepVehicle } from '../src/city/driving.ts';
import { createWalker, stepWalker } from '../src/city/walking.ts';
import { createRoadSurface, groundPose } from '../src/city/road-surface.ts';
import { stepSupportedVehicle, stepSupportedWalker } from '../src/city/supported-motion.ts';
import type { ElevationPlan, RoadProfile } from '../src/city/elevation-types.ts';

const carInput={throttle:1,steer:0,brake:false},walkInput={forward:1,right:0,run:false},clear=()=>false;
function world(width=8){
 const road:RoadProfile={roadId:'ramp',name:'ramp',width,points:[[0,0,.075],[0,100,8.075],[0,200,8.075],[0,300,.075]].map(([x,z,y],i)=>({x,z,y,s:i*100})),layer:1,bridge:true,estimated:true};
 const plan:ElevationPlan={profiles:[road],byRoadId:new Map([[road.roadId,road]]),junctions:[{key:'a',x:0,z:0,ground:true,roadIds:['ramp']},{key:'b',x:0,z:300,ground:true,roadIds:['ramp']}],stats:{roads:1,ramps:1,maxHeight:8.075,maxGrade:.08,estimated:true},demo:null};
 return createRoadSurface(plan);
}
const vehicle=(x=0,z=-5,yaw=0)=>({...createVehicle({x,z,yaw}),...groundPose(x,z)});
const walker=(x=0,z=-5,yaw=0)=>({...createWalker({x,z,yaw}),...groundPose(x,z)});

test('flat driving retains existing kinematics and leaves the input state untouched',()=>{
 const surface=world(),start=Object.freeze(vehicle(20,0));
 const actual=stepSupportedVehicle(start,carInput,.1,surface,clear),expected=stepVehicle(start,carInput,.1,clear);
 for(const key of ['x','z','yaw','speed','distance'] as const)assert.ok(Math.abs(actual[key]-expected[key])<1e-10);
 assert.equal(actual.y,.075);assert.equal(actual.surfaceId,null);assert.equal(start.distance,0);
});

test('car follows the ramp through crest and descent without a vertical jump',()=>{
 const surface=world();let state=vehicle(),maximum=state.y,sawPitch=false;
 for(let frame=0;frame<220;frame++){
  const next=stepSupportedVehicle(state,carInput,.1,surface,clear);
  assert.ok(Math.abs(next.y-state.y)<=.245,`vertical jump ${next.y-state.y}`);
  maximum=Math.max(maximum,next.y);if(next.pitch>.05)sawPitch=true;state=next;
 }
 assert.ok(state.z>305);assert.ok(maximum>8);assert.ok(sawPitch);assert.equal(state.y,.075);assert.equal(state.surfaceId,null);
});

test('a narrow source-connected ramp carries the rear vehicle corners through both ground transitions',()=>{
 const surface=world(3.5);let state=vehicle();
 for(let frame=0;frame<220;frame++)state=stepSupportedVehicle(state,carInput,.1,surface,clear);
 assert.ok(state.z>305,'the rear corners must not jam at an entry narrower than the car diagonal');
 assert.equal(state.surfaceId,null);assert.equal(state.y,.075);assert.ok(state.speed>0);
});

test('legal sideways offsets on a narrow ramp retain support for the outside rear corner',()=>{
 const surface=world(3.5);
 for(const x of [-.6,.6]){
  let state=vehicle(x);
  for(let frame=0;frame<220;frame++)state=stepSupportedVehicle(state,carInput,.1,surface,clear);
  assert.ok(state.z>305,`legal ${x}m lateral offset jammed at the source entrance`);
  assert.equal(state.y,.075);assert.equal(state.surfaceId,null);
 }
});

test('ground travel under a deck never climbs onto it or collides with its occupants',()=>{
 const surface=world();let state={...vehicle(0,150,Math.PI/2),speed:4};
 for(let i=0;i<5;i++)state=stepSupportedVehicle(state,carInput,.1,surface,(_x,_z,y,id)=>y>5&&id==='ramp');
 assert.ok(state.x>2);assert.equal(state.y,.075);assert.equal(state.surfaceId,null);
});

test('entire elevated car footprint stops before the bridge side and cancels speed',()=>{
 const surface=world(),pose=surface.atHeight(0,150,8.075,'ramp');assert.ok(pose);
 let state={...vehicle(0,150,Math.PI/2),...pose,speed:8};
 for(let i=0;i<10;i++)state=stepSupportedVehicle(state,carInput,.1,surface,clear);
 assert.ok(state.x>0);assert.ok(state.x<=1.751,`front overhang leaves the deck: ${state.x}`);assert.equal(state.speed,0);assert.equal(state.y,8.075);
});

test('an elevated thin obstacle rejects a swept substep without adding rejected distance',()=>{
 const surface=world(),pose=surface.atHeight(0,150,8.075,'ramp');assert.ok(pose);
 const start={...vehicle(0,150),...pose,speed:30,distance:20};
 const next=stepSupportedVehicle(start,carInput,10,surface,(_x,z,y,id)=>id==='ramp'&&y>8&&z>152.55&&z<152.75);
 assert.ok(next.z<150.31);assert.equal(next.speed,0);assert.ok(Math.abs(next.distance-20-(next.z-150))<1e-8);
});

test('walking retains flat wall sliding and distance accounting',()=>{
 const surface=world(),start=walker(20.67,0),blocked=(x:number)=>x>=21;
 const input={forward:1,right:1,run:true};
 const next=stepSupportedWalker(start,input,.1,0,surface,blocked),old=stepWalker(start,input,.1,0,blocked);
 assert.ok(Math.abs(next.x-old.x)<1e-8);assert.ok(Math.abs(next.z-old.z)<1e-8);assert.ok(Math.abs(next.distance-old.distance)<1e-8);
});

test('walking climbs a ramp and remains on the deck at the bridge edge',()=>{
 const surface=world();let state=walker(0,-.1);
 for(let i=0;i<700;i++)state=stepSupportedWalker(state,walkInput,.1,0,surface,clear);
 assert.ok(state.z>150);assert.equal(state.y,8.075);assert.equal(state.surfaceId,'ramp');
 for(let i=0;i<40;i++)state=stepSupportedWalker(state,{forward:0,right:1,run:true},.1,0,surface,clear);
 assert.ok(state.x>3.5&&state.x<=3.681);assert.equal(state.y,8.075);assert.equal(state.speed,0);
});

test('invalid time is inert and stopped heading cannot rotate on a slope',()=>{
 const surface=world(),pose=surface.atHeight(0,50,4.075,'ramp');assert.ok(pose);
 const start={...vehicle(0,50),...pose,pitch:Math.atan(.08)};
 for(const dt of [0,-1,NaN,Infinity])assert.deepEqual(stepSupportedVehicle(start,carInput,dt,surface,clear),start);
 const next=stepSupportedVehicle(start,{throttle:0,steer:1,brake:false},.1,surface,clear);assert.equal(next.yaw,0);assert.ok(Math.abs(next.pitch-start.pitch)<1e-12);
});
