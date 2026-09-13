import test from 'node:test';
import assert from 'node:assert/strict';
import type {CityBuilding, CityData, CityRoad, Point2} from '../src/city/types.ts';
import type {BuildingDetailPlan} from '../src/city/building-detail-types.ts';
import {createCityCollision} from '../src/city/driving.ts';

const planner = await import('../src/city/building-detail-plan.ts').catch(() => null);
const styles = await import('../src/city/building-style.ts').catch(() => null);
function plan(data: CityData): BuildingDetailPlan {
  assert.ok(planner, 'Source facade planner must be implemented');
  return planner.planBuildingDetails(data);
}
const ring = (x: number, z: number, width = 20, depth = 20): Point2[] => [
  [x-width/2,z-depth/2],[x+width/2,z-depth/2],[x+width/2,z+depth/2],[x-width/2,z+depth/2],[x-width/2,z-depth/2],
];
const building = (id = 'way/1', x = 0, z = 0, patch: Partial<CityBuilding> = {}): CityBuilding => ({
  id, name: '', kind: 'commercial', rings: [ring(x,z)], roof: [], height: 24, minHeight: 0, heightSource: 'osm_height', ...patch,
});
const road = (id = 'road', z = -22, x = 0): CityRoad => ({id,name:'街道',kind:'residential',width:8,points:[[x-100,z],[x+100,z]],bridge:false,tunnel:false,layer:0,oneway:false});
const city = (buildings: CityBuilding[] = [building()], roads: CityRoad[] = [road()]): CityData => ({
  schemaVersion:1,meta:{id:'fixture',name:'',bboxWgs84:[121.46,31.20,121.535,31.26],originWgs84:[121.49,31.23],projection:'EPSG:32651',units:'metres',bounds:{minX:-5000,maxX:5000,minZ:-5000,maxZ:5000},source:{url:'fixture',sha256:'fixture',snapshot:'fixture',attribution:'fixture',license:'fixture'},counts:{roads:roads.length,buildings:buildings.length,water:0,green:0},heightSources:{},limitations:[]},buildings,roads,water:[],green:[],landmarks:[],spawn:{x:0,z:-22,yaw:0,roadId:'road'},
});

test('style classification is source-informed, deterministic and does not modify buildings', () => {
  assert.ok(styles, 'Stable building style classifier must be implemented');
  const source = [building('tower',0,0,{kind:'office',height:120}), building('customs',0,0,{name:'江海关大楼',height:45}), building('shed',0,0,{kind:'warehouse',height:12})];
  const before = structuredClone(source);
  assert.deepEqual(source.map(styles.classifyBuilding), ['glass','masonry','concrete']);
  for (const item of source) assert.equal(styles.classifyBuilding({...item}),styles.classifyBuilding(item));
  assert.deepEqual(source,before);
});

test('clockwise and counterclockwise source rings give identical outward street facades', () => {
  const source=city(), a=plan(source);
  source.buildings[0].rings[0].reverse();
  const b=plan(source);
  assert.deepEqual(b,a);
  assert.equal(a.facades.length,1);
  const facade=a.facades[0];
  assert.deepEqual(facade.normal,[0,-1]);
  assert.deepEqual(facade.a,[-10,-10]);
  assert.deepEqual(facade.b,[10,-10]);
  assert.equal(facade.buildingId,'way/1');
});

test('street preference selects the outward face and ignores roads behind the building', () => {
  const source=city();
  const result=plan(source);
  assert.equal(result.facades.length,1);
  assert.ok(result.facades.every(face=>face.a[1]===-10 && face.b[1]===-10));
  source.roads=[{...road(),bridge:true},{...road('underground'),tunnel:true},{...road('elevated'),layer:1}];
  assert.equal(plan(source).facades.length,0);
});

test('only source exterior edges are used, never courtyard edges or invented connecting edges', () => {
  const source=city([building('courtyard',0,0,{rings:[ring(0,0,40,40),ring(0,0,15,15)]})],[road('south',-30),road('inside',0)]);
  const result=plan(source);
  assert.ok(result.facades.length>0);
  for(const face of result.facades){
    assert.ok(face.a.some(n=>Math.abs(n)===20));
    assert.ok(face.b.some(n=>Math.abs(n)===20));
    assert.ok(source.buildings[0].rings[0].some((p,i,points)=>i>0&&((p[0]===face.a[0]&&p[1]===face.a[1]&&points[i-1][0]===face.b[0]&&points[i-1][1]===face.b[1])||(p[0]===face.b[0]&&p[1]===face.b[1]&&points[i-1][0]===face.a[0]&&points[i-1][1]===face.a[1]))));
  }
});

test('covered facades and water are rejected using ground collision without a bridge exemption', () => {
  const source=city([building(),building('blocking',0,-10.3,{rings:[ring(0,-10.3,20,0.2)],height:4})]);
  assert.ok(!plan(source).facades.some(face=>face.buildingId==='way/1'));
  const wet=city();
  wet.water=[{id:'water',name:'',rings:[ring(0,-14,40,8)],triangles:[]}];
  wet.roads.push({...road('bridge',-14),bridge:true,width:30});
  assert.equal(plan(wet).facades.length,0);
  const enclosed=city([building(),building('shell',0,0,{rings:[ring(0,0,30,30)],height:6})]);
  assert.ok(!plan(enclosed).facades.some(face=>face.buildingId==='way/1'));
});

test('height limits produce only complete upper-floor window bays and preserve actual roof height', () => {
  const source=city([building('low',0,0,{height:8,minHeight:1}),building('high',80,0,{height:100})],[road('long',-22,40)]);
  const result=plan(source);
  assert.equal(result.buildingIds.length,2);
  const low=result.facades.find(face=>face.buildingId==='low')!;
  assert.equal(low.minY,1.12);
  assert.equal(low.maxY,7.8);
  assert.equal(low.rows,1);
  assert.equal(low.roofY,8);
  for(const face of result.facades){
    assert.ok(face.maxY<=26);
    assert.ok(face.rows>=1&&face.rows<=6&&face.columns>=1&&face.columns<=16);
    assert.ok(4.2+(face.rows-1)*3.4+2.2<=face.maxY+1e-9);
  }
  assert.equal(result.windowCount,result.facades.reduce((sum,face)=>sum+face.columns*face.rows,0));
  assert.equal(result.facades.find(face=>face.buildingId==='high')!.roofY,100);
});

test('scope and global budgets retain both Bund and Lujiazui detail with stable unique ids', () => {
  const buildings:CityBuilding[]=[], roads:CityRoad[]=[];
  for(let i=0;i<70;i++){
    const x=-350+(i%10)*70,z=-220+Math.floor(i/10)*70;
    buildings.push(building(`bund-${i}`,x,z,{height:50,rings:[ring(x,z,40,30)]}));
    roads.push(road(`bund-road-${i}`,z-24,x));
  }
  for(let i=0;i<20;i++){
    const x=850+(i%5)*80,z=1000+Math.floor(i/5)*70;
    buildings.push(building(`lujia-${i}`,x,z,{height:80,rings:[ring(x,z,50,35)]}));
    roads.push(road(`lujia-road-${i}`,z-27,x));
  }
  buildings.push(building('far',3000,3000),building('raised',0,0,{minHeight:3}),building('short',0,0,{height:7}),building('invalid',0,0,{rings:[[[NaN,0],[20,0],[20,20],[NaN,0]]]}));
  const source=city(buildings,roads), before=structuredClone(source), result=plan(source);
  assert.ok(result.buildingIds.length>30&&result.buildingIds.length<=48);
  assert.ok(result.facades.length<=80&&result.windowCount<=3600&&result.windowCount>1000);
  assert.ok(result.buildingIds.some(id=>id.startsWith('bund-')));
  assert.ok(result.buildingIds.some(id=>id.startsWith('lujia-')));
  assert.ok(!result.buildingIds.some(id=>['far','raised','short','invalid'].includes(id)));
  assert.equal(new Set(result.facades.map(face=>face.id)).size,result.facades.length);
  for(const id of result.buildingIds)assert.ok(result.facades.filter(face=>face.buildingId===id).length<=2);
  assert.deepEqual(plan({...source,buildings:[...source.buildings].reverse(),roads:[...source.roads].reverse()}),result);
  assert.deepEqual(source,before);
});

test('focus is finite on clear street side, points at the source facade and avoids occlusion', () => {
  const source=city(), result=plan(source), focus=result.focus;
  assert.ok(focus);
  assert.ok(Object.values(focus).every(Number.isFinite));
  assert.equal(focus.targetY,9);
  assert.equal(focus.targetX,0);
  assert.equal(focus.targetZ,-10);
  assert.equal(focus.x,0);
  assert.equal(focus.z,-32);
  assert.equal(createCityCollision(source).blocked(focus.x,focus.z),false);
  assert.ok(Math.hypot(focus.x-focus.targetX,focus.z-focus.targetZ)>=18);
});

test('empty, invalid, tiny-edge and landmark fallback sources never receive invented detail', () => {
  assert.deepEqual(plan(city([],[])),{facades:[],buildingIds:[],windowCount:0,focus:null});
  const source=city([building('tiny',0,0,{rings:[ring(0,0,4,4)]}),building('named',0,0,{name:'上海中心大厦'}),building('pearl',0,0,{name:'Oriental Pearl Tower'}),building('unnamed-podium',1080,605,{rings:[ring(1080,605,20,20)]})],[road(),road('podium',580,1080)]);
  assert.deepEqual(plan(source),{facades:[],buildingIds:[],windowCount:0,focus:null});
});
