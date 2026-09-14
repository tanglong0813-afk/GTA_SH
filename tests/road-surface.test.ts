import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoadSurface, groundPose } from '../src/city/road-surface.ts';
import type { ElevationPlan, RoadProfile, RoadJunction } from '../src/city/elevation-types.ts';

const profile=(roadId:string,coords:number[][],width=8):RoadProfile=>({roadId,name:roadId,width,points:coords.map(([x,z,y],i)=>({x,z,y,s:i*100})),layer:1,bridge:true,estimated:true});
function plan(profiles:RoadProfile[],junctions:RoadJunction[]=[]):ElevationPlan{return{profiles,byRoadId:new Map(profiles.map(p=>[p.roadId,p])),junctions,stats:{roads:profiles.length,ramps:0,maxHeight:8.075,maxGrade:.08,estimated:true},demo:null};}
const ramp=()=>profile('ramp',[[0,0,.075],[0,100,8.075],[0,200,8.075],[0,300,.075]]);
const groundJunctions:RoadJunction[]=[{key:'start',x:0,z:0,ground:true,roadIds:['ramp']},{key:'end',x:0,z:300,ground:true,roadIds:['ramp']}];

test('ground actor remains under an elevated deck at the same coordinates',()=>{
 const surface=createRoadSurface(plan([ramp()],groundJunctions));
 const next=surface.sample(0,150.1,groundPose(0,150));
 assert.ok(next);assert.equal(next.y,.075);assert.equal(next.surfaceId,null);
});

test('only the sourced ground connection admits entry to a continuous ramp',()=>{
 const surface=createRoadSurface(plan([ramp()],groundJunctions));
 let pose=groundPose(0,-.1);
 for(let z=0;z<=150;z+=.1){const next=surface.sample(0,z,pose);assert.ok(next,`missing support at ${z}`);assert.ok(Math.abs(next.y-pose.y)<.02);pose=next;}
 assert.equal(pose.surfaceId,'ramp');assert.ok(Math.abs(pose.y-8.075)<1e-8);
 const side=surface.sample(3.99,3,groundPose(4.01,3));
 assert.equal(side,null,'raised ramp sides must not be penetrated or climbed');
});

test('a descending ramp returns continuously to ground only at a real ground junction',()=>{
 const surface=createRoadSurface(plan([ramp()],groundJunctions));
 let pose=surface.atHeight(0,200,8.075,'ramp');assert.ok(pose);
 for(let z=200.1;z<=301;z+=.1){const next=surface.sample(0,z,pose);assert.ok(next,`missing support at ${z}`);assert.ok(Math.abs(next.y-pose.y)<.02);pose=next;}
 assert.equal(pose.surfaceId,null);assert.equal(pose.y,.075);
});

test('bridge side and disconnected end reject movement instead of falling to ground',()=>{
 const surface=createRoadSurface(plan([profile('deck',[[0,0,8.075],[0,100,8.075]])]));
 const side=surface.atHeight(3.9,50,8.075,'deck');assert.ok(side);
 assert.equal(surface.sample(4.1,50,side),null);
 const end=surface.atHeight(0,99.9,8.075,'deck');assert.ok(end);
 assert.equal(surface.sample(0,100.1,end),null);
});

test('road changes require a source junction and cannot jump between stacked decks',()=>{
 const a=profile('a',[[0,0,8.075],[0,100,8.075]]),b=profile('b',[[0,100,8.075],[0,200,8.075]]),upper=profile('upper',[[-100,100,16.075],[100,100,16.075]]);
 const junction={key:'joint',x:0,z:100,ground:false,roadIds:['a','b']};
 const surface=createRoadSurface(plan([a,b,upper],[junction]));
 const pose=surface.atHeight(0,99.9,8.075,'a');assert.ok(pose);
 const next=surface.sample(0,100.1,pose);assert.ok(next);assert.equal(next.surfaceId,'b');assert.equal(next.y,8.075);
 const disconnected=createRoadSurface(plan([a,b,upper]));
 assert.equal(disconnected.sample(0,100.1,pose),null);
 assert.equal(surface.atHeight(0,150,8.075,'upper'),null);
});

test('pitch follows the vehicle heading and is independent of reverse movement',()=>{
 const surface=createRoadSurface(plan([ramp()],groundJunctions));
 const pose=surface.atHeight(0,50,4.075,'ramp');assert.ok(pose);
 assert.ok(Math.abs(surface.pitchAt(pose,0)-Math.atan(.08))<1e-9);
 assert.ok(Math.abs(surface.pitchAt(pose,Math.PI)+Math.atan(.08))<1e-9);
 assert.ok(Math.abs(surface.pitchAt(pose,Math.PI/2))<1e-9);
});

test('non-finite probes and impossible support hints fail closed',()=>{
 const surface=createRoadSurface(plan([ramp()],groundJunctions));
 assert.equal(surface.sample(NaN,0,groundPose(0,0)),null);
 assert.equal(surface.sample(0,0,{...groundPose(0,0),y:Infinity}),null);
 assert.equal(surface.sample(0,100,{...groundPose(0,99.9),surfaceId:'missing',y:8.075}),null);
});

test('resampled interior points do not extend a low ramp backwards across its approach',()=>{
 const road=profile('ramp',[[0,0,.075],[0,3.5,.355],[0,7,.635],[0,100,8.075]],8.4);
 const surface=createRoadSurface(plan([road],groundJunctions));
 const approach=surface.sample(0,-.1,groundPose(0,-.2));
 assert.ok(approach);assert.equal(approach.surfaceId,null);assert.equal(approach.y,.075);
});

test('a shared elevated turn supports the outside wheel through the junction seam',()=>{
 const a=profile('a',[[0,0,8.075],[0,100,8.075]]),b=profile('b',[[0,100,8.075],[10,150,8.075]]);
 const surface=createRoadSurface(plan([a,b],[{key:'turn',x:0,z:100,ground:false,roadIds:['a','b']}]));
 let pose=surface.atHeight(0,99,8.075,'a');assert.ok(pose);
 assert.ok(surface.sample(-1,100.1,pose),'outer corner must have support across the source join');
 for(let i=1;i<=70;i++){const z=99+i*.1,x=Math.max(0,z-100)*.2,next=surface.sample(x,z,pose);assert.ok(next,`junction exit at ${z}`);pose=next;}
 assert.equal(pose.surfaceId,'b');assert.equal(pose.y,8.075);
});

test('driving off-centre through a sloping source bend does not stick to a flat round cap',()=>{
 const road=profile('ramp',[[0,0,.075],[0,25,2.075],[1.2,50,4.077302674422959]],8.4);
 road.points[1].nodeKey='bend';
 const surface=createRoadSurface(plan([road],groundJunctions));
 let pose=surface.atHeight(2,24,1.995,'ramp');assert.ok(pose);
 for(let z=24.01;z<=40;z+=.01){const next=surface.sample(2,z,pose);assert.ok(next,`off-centre bend stopped at ${z}`);assert.ok(Math.abs(next.y-pose.y)<.01);pose=next;}
 assert.ok(pose.y>3.2,'the supported actor must continue up the slope after the bend');
});
