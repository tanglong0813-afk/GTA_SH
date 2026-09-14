import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoadSurface,groundPose} from '../src/city/road-surface.ts';
import {createVehicle} from '../src/city/driving.ts';
import {createWalker} from '../src/city/walking.ts';
import {stepSupportedVehicle,stepSupportedWalker} from '../src/city/supported-motion.ts';
import type {ElevationPlan} from '../src/city/elevation-types.ts';
const plan:ElevationPlan={profiles:[],byRoadId:new Map(),junctions:[],stats:{roads:0,ramps:0,maxHeight:.075,maxGrade:0,estimated:true},demo:null};
const height=(x:number,_z:number)=>1.075+x*.04;
test('ground vehicle follows the shared terrain surface and pitch while keeping ordinary control',()=>{
 const surface=createRoadSurface(plan,height),start={...createVehicle({x:0,z:0,yaw:Math.PI/2}),...groundPose(0,0,height)};
 let state=start;for(let i=0;i<50;i++)state=stepSupportedVehicle(state,{throttle:1,steer:0,brake:false},.02,surface,()=>false);
 assert(state.x>1);assert(Math.abs(state.y-height(state.x,state.z))<1e-8);assert(Math.abs(state.pitch-Math.atan(.04))<1e-6);assert.equal(state.surfaceId,null);assert.equal(start.y,1.075);
});
test('walking, exit sampling and a return to low terrain use the same ground height',()=>{
 const surface=createRoadSurface(plan,height),start={...createWalker({x:10,z:0,yaw:0}),...groundPose(10,0,height)};
 const next=stepSupportedWalker(start,{forward:1,right:0,run:false},.1,-Math.PI/2,surface,()=>false);
 assert(next.x<start.x);assert(Math.abs(next.y-height(next.x,next.z))<1e-8);assert(next.y<start.y);
 assert.equal(surface.atHeight(10,0,1.475,null)?.y,1.475);assert.equal(surface.atHeight(10,0,.075,null),null);
});
test('invalid terrain probes and discontinuous ground cliffs do not teleport an actor',()=>{
 const surface=createRoadSurface(plan,(x,z)=>x>0?NaN:height(x,z));const previous=groundPose(0,0,height);
 assert.equal(surface.sample(.1,0,previous),null);
 const cliff=createRoadSurface(plan,x=>x>0?4:.075);assert.equal(cliff.sample(.01,0,groundPose(0,0)),null);
});
