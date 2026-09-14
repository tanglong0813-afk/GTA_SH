import test from 'node:test';
import assert from 'node:assert/strict';
import {buildElevationPlan} from '../src/city/elevation-plan.ts';
import {GROUND_ROAD_Y, ROAD_GRADE_LIMIT} from '../src/city/elevation-types.ts';
import {createRoadSurface} from '../src/city/road-surface.ts';
import type {CityData, CityRoad, Point2} from '../src/city/types.ts';

function road(id:string, points:Point2[], options:Partial<CityRoad>={}):CityRoad {
  return {id,name:id,kind:'primary',width:12,bridge:false,tunnel:false,layer:0,oneway:true,points,...options};
}
function city(roads:CityRoad[]):CityData {return {roads} as CityData;}
const tolerance=1e-8;

test('ground and tunnels stay outside the elevated plan',()=>{
  const p=buildElevationPlan(city([road('ground',[[0,0],[100,0]]),road('tunnel',[[0,2],[100,2]],{tunnel:true,layer:2})]));
  assert.equal(p.profiles.length,0);assert.equal(p.stats.maxHeight,GROUND_ROAD_Y);assert.equal(p.demo,null);
});

test('real source endpoints create driveable ramps at both ends of a span',()=>{
  const input=city([road('before',[[-100,0],[0,0]]),road('bridge',[[0,0],[400,0]],{bridge:true,layer:1}),road('after',[[400,0],[500,0]])]);
  const before=JSON.stringify(input),p=buildElevationPlan(input),span=p.byRoadId.get('bridge')!;
  assert.equal(span.points[0].y,GROUND_ROAD_Y);assert.equal(span.points.at(-1)!.y,GROUND_ROAD_Y);
  assert.ok(Math.max(...span.points.map(x=>x.y))>6);assert.ok(p.stats.maxGrade<=ROAD_GRADE_LIMIT+tolerance);
  assert.equal(p.junctions.filter(x=>x.ground).length,2);assert.equal(p.stats.ramps,1);assert.equal(JSON.stringify(input),before);
});

test('every original point survives while long sparse segments sample at most four metres',()=>{
  const p=buildElevationPlan(city([road('bridge',[[0,0],[11,0],[1000,0]],{bridge:true})]));
  const points=p.profiles[0].points;
  assert.ok(points.some(p=>p.x===11&&p.z===0&&p.nodeKey));assert.equal(points.filter(p=>p.nodeKey).length,3);
  for(let i=1;i<points.length;i++) assert.ok(points[i].s-points[i-1].s<=4+tolerance);
  assert.equal(points.at(-1)!.s,1000);assert.equal(points.at(-1)!.y,GROUND_ROAD_Y+6);
});

test('shared source vertices stay equal across layer changes with bounded slope',()=>{
  const roads=[road('low',[[0,0],[250,0]],{bridge:true,layer:1}),road('high',[[250,0],[600,0]],{bridge:true,layer:4})];
  const p=buildElevationPlan(city(roads)),a=p.byRoadId.get('low')!,b=p.byRoadId.get('high')!;
  assert.equal(a.points.at(-1)!.y,b.points[0].y);assert.ok(b.points.at(-1)!.y>24);
  assert.ok(p.stats.maxGrade<=ROAD_GRADE_LIMIT+tolerance);
  assert.deepEqual(p.junctions[0].roadIds,['high','low']);
});

test('projected crossings and merely nearby endpoints never invent a ground connection',()=>{
  const roads=[road('bridge',[[-100,0],[100,0]],{bridge:true,layer:2}),road('crossing',[[0,-100],[0,0],[0,100]]),road('nearby',[[100.001,0],[200,0]])];
  const p=buildElevationPlan(city(roads));assert.equal(p.junctions.length,0);
  assert.ok(p.profiles[0].points.every(x=>x.y===GROUND_ROAD_Y+12));
  assert.equal(p.profiles[0].points.find(x=>x.x===0)?.nodeKey,undefined);
});

test('source ground connections inside a polyline are anchored and not ignored',()=>{
  const p=buildElevationPlan(city([road('bridge',[[0,0],[200,0],[400,0]],{bridge:true}),road('ground',[[200,0],[200,100]])]));
  const middle=p.profiles[0].points.find(x=>x.x===200)!;
  assert.equal(middle.y,GROUND_ROAD_Y);assert.ok(p.profiles[0].points[0].y>6);
  assert.equal(p.junctions[0].ground,true);
});

test('road ordering does not change height profiles and duplicate vertices remain finite',()=>{
  const roads=[road('g',[[-10,0],[0,0]]),road('a',[[0,0],[0,0],[300,0]],{bridge:true,layer:3}),road('b',[[300,0],[500,0]],{bridge:true,layer:1})];
  const a=buildElevationPlan(city(roads)),b=buildElevationPlan(city([...roads].reverse()));
  for(const p of a.profiles) assert.deepEqual(p,b.byRoadId.get(p.roadId));
  assert.ok(a.profiles.every(p=>p.points.every(q=>Number.isFinite(q.y)&&Number.isFinite(q.s))));
});

test('link labels do not force a lower platform before joining a higher main deck',()=>{
  const roads=[road('ground',[[-30,0],[0,0]]),road('ramp',[[0,0],[350,0]],{bridge:true,layer:1,kind:'trunk_link'}),road('deck',[[350,0],[800,0]],{bridge:true,layer:2,kind:'trunk'})];
  const p=buildElevationPlan(city(roads)),ramp=p.byRoadId.get('ramp')!,deck=p.byRoadId.get('deck')!;
  assert.equal(ramp.points[0].y,GROUND_ROAD_Y);assert.equal(ramp.points.at(-1)!.y,GROUND_ROAD_Y+12);
  assert.equal(deck.points[0].y,ramp.points.at(-1)!.y);assert.ok(ramp.points.some(x=>x.x>150&&x.x<220&&x.y>11.9));
  assert.ok(p.stats.maxGrade<=ROAD_GRADE_LIMIT+tolerance);
});

test('demo uses a continuous sourced chain and disables itself when a connection changes',()=>{
  const ids=['975216743','975216744','975216742','513087668','975216735','975216733','975216734'];
  const roads=ids.map((id,i)=>road(`way/${id}`,[[i*200,0],[(i+1)*200,0]],{bridge:i>0&&i<6,layer:i>0&&i<6?2:0,kind:i===3?'trunk':'trunk_link'}));
  roads[0].points=[[0,0],[170,0],[190,0],[200,0]];
  const p=buildElevationPlan(city(roads));assert.ok(p.demo);assert.equal(p.demo.start.roadId,roads[0].id);
  assert.equal(p.demo.start.x,180);assert.equal(p.demo.start.z,0);assert.equal(p.demo.route.at(-1)![0],1400);
  assert.deepEqual(p.demo.route.slice(0,3),[[180,0],[190,0],[200,0]],'remaining source vertices must survive the closer start');
  assert.equal(buildElevationPlan(city(roads.slice(1))).demo,null);
  const disconnected=roads.map(r=>({...r,points:r.points.map(p=>[...p] as Point2)}));disconnected[3].points[0][0]+=.001;
  assert.equal(buildElevationPlan(city(disconnected)).demo,null);
  const short=roads.map(r=>({...r,points:r.points.map(p=>[...p] as Point2)}));short[0].points=[[180,0],[190,0],[200,0]];
  assert.equal(buildElevationPlan(city(short)).demo?.start.x,192,'short ground stubs retain the original twelve-metre start offset');
});

test('a sourced off-ramp receives usable separated width without sinking the adjoining main deck',()=>{
  const roads=[
    road('main',[[0,0],[400,0]],{bridge:true,layer:2,kind:'trunk'}),
    road('lead',[[0,0],[60,1]],{bridge:true,layer:2,kind:'trunk_link',width:8.4}),
    road('exit',[[60,1],[150,8],[200,20],[260,60]],{bridge:true,layer:1,kind:'trunk_link',width:8.4}),
    road('ground',[[260,60],[300,60]]),
    road('unconnected',[[0,-2],[400,-2]],{bridge:true,layer:3,kind:'trunk'}),
  ];
  const plan=buildElevationPlan(city(roads)),surface=createRoadSurface(plan),exit=plan.byRoadId.get('exit')!;
  const overlap=exit.points.filter(p=>p.x>100&&p.x<150);assert.ok(overlap.length>4);
  for(const p of overlap){const ceiling=surface.ceilingAt(p.x,p.z-1,p.y+.02);assert.ok(ceiling===null||ceiling-p.y>=1.7,`off-ramp enters an overlapping slab at ${p.x}: clearance ${ceiling===null?'none':ceiling-p.y}`);}
  assert.ok(plan.stats.maxGrade<=ROAD_GRADE_LIMIT+tolerance);
  assert.equal(exit.points.at(-1)!.y,GROUND_ROAD_Y);
  assert.equal(exit.widthSource,'separation_estimate');assert.equal(exit.sourceWidth,8.4);assert.equal(exit.width,3.5);
  assert.ok(plan.byRoadId.get('main')!.points.every(p=>p.y===GROUND_ROAD_Y+12),'width adaptation must retain main deck elevations');
  assert.ok(plan.byRoadId.get('unconnected')!.points.every(p=>p.y===GROUND_ROAD_Y+18),'nearby but unconnected decks must retain their own level');
  assert.equal(plan.byRoadId.get('unconnected')!.width,12);assert.equal(roads[2].width,8.4);
});
