import type {CityBuilding,CityData,Point2} from './types.ts';
import type {BuildingDetailPlan,DetailFacade} from './building-detail-types.ts';
import {createCityCollision} from './driving.ts';
import type {CityCollision} from './driving.ts';
import {classifyBuilding} from './building-style.ts';

type FaceCandidate={facade:DetailFacade;score:number;spawnDistance:number};
type BuildingCandidate={id:string;faces:FaceCandidate[];spawnDistance:number;coreDistance:number};
const LUJIAZUI:Point2=[1100,800];
const MAX_BUILDINGS=48,MAX_FACES=80,MAX_WINDOWS=3600;
// Conservative exclusions from the four sourceBounds in data/landmarks/specs.json.
// This also protects unnamed parent-building remnants when a GLB fails to load.
// These rectangles only exclude detail; they do not create building geometry.
const LANDMARK_BOUNDS:readonly(readonly number[])[]=[
  [461.0655547766364,1267.0070671723224,558.5648600527784,1365.1617174795829],
  [1030.0828239620896,560.2642372902483,1132.6543525077868,655.8389612990431],
  [1054.0313154802425,741.5405619847588,1143.2581014049938,836.2294040992856],
  [1219.7511499346,680.0946299284697,1284.2685816723388,744.1327492957935],
];
const finitePoint=(point:Point2)=>point.length===2&&point.every(Number.isFinite);
const same=(a:Point2,b:Point2)=>a[0]===b[0]&&a[1]===b[1];
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const distance=(a:Point2,b:Point2)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clean=(value:number)=>Math.abs(value)<1e-12?0:value;
const midpoint=(face:DetailFacade):Point2=>[(face.a[0]+face.b[0])/2,(face.a[1]+face.b[1])/2];
function validRings(rings:Point2[][]):boolean{
  return rings.length>0&&rings.every(ring=>ring.length>=4&&ring.every(finitePoint)&&same(ring[0],ring.at(-1)!));
}
function signedArea(ring:Point2[]):number{
  let area=0;
  for(let i=1;i<ring.length;i++)area+=ring[i-1][0]*ring[i][1]-ring[i][0]*ring[i-1][1];
  return area/2;
}
function segmentDistance(point:Point2,a:Point2,b:Point2):number{
  const dx=b[0]-a[0],dz=b[1]-a[1],squared=dx*dx+dz*dz;
  const t=squared>0?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dz)/squared)):0;
  return Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dz);
}
function ringDistance(point:Point2,ring:Point2[]):number{
  let nearest=Infinity;
  for(let i=1;i<ring.length;i++)nearest=Math.min(nearest,segmentDistance(point,ring[i-1],ring[i]));
  return nearest;
}
function isLandmark(building:CityBuilding):boolean{
  if(/东方明珠|東方明珠|上海中心|金茂|环球金融|環球金融|oriental pearl|shanghai tower|jin[ -]?mao|world financial center/i.test(building.name))return true;
  const points=building.rings[0];
  const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0]));
  const minZ=Math.min(...points.map(p=>p[1])),maxZ=Math.max(...points.map(p=>p[1]));
  return LANDMARK_BOUNDS.some(([west,south,east,north])=>minX<east&&maxX>west&&minZ<north&&maxZ>south);
}
function seed(text:string):number{
  let value=2166136261;
  for(const char of text)value=Math.imul(value^char.charCodeAt(0),16777619);
  return value>>>0;
}
function clearSegment(a:Point2,b:Point2,collision:CityCollision):boolean{
  const count=Math.max(1,Math.ceil(distance(a,b)));
  for(let i=0;i<=count;i++){
    const t=i/count;
    if(collision.blocked(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t))return false;
  }
  return true;
}
function exteriorClear(a:Point2,b:Point2,normal:Point2,collision:CityCollision):boolean{
  const length=distance(a,b),count=Math.ceil(length/.5);
  // Sample the shallow projection band as well as its outer half-metre edge.
  // Endpoint insets avoid treating a shared corner as a complete blocked face.
  for(let i=0;i<=count;i++){
    const t=.25/length+(1-.5/length)*i/count;
    for(const offset of [.12,.3,.5]){
      if(collision.blocked(a[0]+(b[0]-a[0])*t+normal[0]*offset,a[1]+(b[1]-a[1])*t+normal[1]*offset))return false;
    }
  }
  return true;
}
function sourceFaces(building:CityBuilding,collision:CityCollision,spawn:Point2,heightLimit=26):FaceCandidate[]{
  const ring=building.rings[0],area=signedArea(ring);
  if(!Number.isFinite(area)||Math.abs(area)<1)return [];
  const maxY=Math.min(building.height-.2,heightLimit),minY=Math.max(.12,building.minHeight+.12);
  const rows=Math.max(0,Math.min(6,Math.floor((maxY-4.2-2.2+1e-9)/3.4)+1));
  if(rows<1||maxY<=minY)return [];
  const candidates:FaceCandidate[]=[],used=new Set<string>();
  for(let i=1;i<ring.length;i++){
    const from=ring[i-1],to=ring[i],length=distance(from,to);
    if(length<8||!Number.isFinite(length))continue;
    const normal:Point2=[clean((to[1]-from[1])/length*Math.sign(area)),clean((from[0]-to[0])/length*Math.sign(area))];
    if(!exteriorClear(from,to,normal,collision))continue;
    const middle:Point2=[(from[0]+to[0])/2,(from[1]+to[1])/2];
    const outside:Point2=[middle[0]+normal[0]*.5,middle[1]+normal[1]*.5];
    const road=collision.nearestRoad(...outside);
    if(!road||road.distance>60)continue;
    const toRoad:Point2=[road.x-middle[0],road.z-middle[1]],roadGap=Math.hypot(...toRoad);
    const facing=roadGap>1e-6?(toRoad[0]*normal[0]+toRoad[1]*normal[1])/roadGap:1;
    // Conservative street-facing selection also rejects narrow enclosed courts.
    if(facing<.2||!clearSegment(outside,[road.x,road.z],collision))continue;
    const forward=from[0]<to[0]||from[0]===to[0]&&from[1]<to[1];
    const a:Point2=[...(forward?from:to)],b:Point2=[...(forward?to:from)];
    const id=`${building.id}:facade:${a[0]},${a[1]}:${b[0]},${b[1]}`;
    if(used.has(id))continue;
    used.add(id);
    const facade:DetailFacade={id,buildingId:building.id,style:classifyBuilding(building),a,b,normal,minY,maxY,roofY:building.height,
      columns:Math.max(1,Math.min(16,Math.floor(length/4))),rows,signIndex:seed(id)%7};
    candidates.push({facade,score:road.distance-facing*8-Math.min(length,60)*.08,spawnDistance:distance(middle,spawn)});
  }
  return candidates.sort((a,b)=>a.score-b.score||compare(a.facade.id,b.facade.id)).slice(0,2);
}
function cameraFocus(faces:DetailFacade[],collision:CityCollision,spawn:Point2):BuildingDetailPlan['focus']{
  const candidates=[...faces].sort((a,b)=>distance(midpoint(a),spawn)-distance(midpoint(b),spawn)||compare(a.id,b.id));
  for(const face of candidates){
    const target=midpoint(face),outside:Point2=[target[0]+face.normal[0]*.5,target[1]+face.normal[1]*.5];
    for(const offset of [22,18,26]){
      const x=target[0]+face.normal[0]*offset,z=target[1]+face.normal[1]*offset;
      if(!clearSegment(outside,[x,z],collision))continue;
      let clear=true;
      for(let i=0;i<8;i++)if(collision.blocked(x+Math.cos(i*Math.PI/4)*.6,z+Math.sin(i*Math.PI/4)*.6)){clear=false;break;}
      if(clear)return {x,z,targetX:target[0],targetZ:target[1],targetY:9};
    }
  }
  return null;
}

/** One deterministic source-aligned plan; geometry never follows the camera. */
export function planBuildingDetails(data:CityData):BuildingDetailPlan{
  const empty:BuildingDetailPlan={facades:[],buildingIds:[],windowCount:0,focus:null};
  const spawn:Point2=[data.spawn.x,data.spawn.z];
  if(!finitePoint(spawn))return empty;
  const validBuildings=data.buildings.filter(building=>validRings(building.rings)&&Number.isFinite(building.minHeight)&&Number.isFinite(building.height));
  const groundRoads=data.roads.filter(road=>!road.bridge&&!road.tunnel&&road.layer===0&&Number.isFinite(road.width)&&road.width>0&&road.points.length>1&&road.points.every(finitePoint)).sort((a,b)=>compare(a.id,b.id));
  if(!groundRoads.length)return empty;
  // Bridges are absent here so they cannot override the water mask. Raised
  // building parts do not obstruct ground-level street frontage.
  const collision=createCityCollision({...data,roads:groundRoads,buildings:validBuildings.filter(building=>building.minHeight<2),water:data.water.filter(area=>validRings(area.rings))});
  const candidates:BuildingCandidate[]=[];
  for(const building of [...validBuildings].sort((a,b)=>compare(a.id,b.id))){
    if(building.minHeight>=2||building.height<8||isLandmark(building))continue;
    const spawnDistance=ringDistance(spawn,building.rings[0]),coreDistance=ringDistance(LUJIAZUI,building.rings[0]);
    if(spawnDistance>650&&coreDistance>450)continue;
    const faces=sourceFaces(building,collision,spawn);
    if(faces.length)candidates.push({id:building.id,faces,spawnDistance,coreDistance});
  }
  const bund=candidates.filter(item=>item.spawnDistance<=650).sort((a,b)=>a.spawnDistance-b.spawnDistance||compare(a.id,b.id));
  const core=candidates.filter(item=>item.coreDistance<=450&&item.spawnDistance>650).sort((a,b)=>a.coreDistance-b.coreDistance||compare(a.id,b.id));
  // Reserve some architecture across the river without allowing distant towers
  // to consume the initial Bund street's detail budget.
  const preferred=[...bund.slice(0,32),...core.slice(0,16),...bund.slice(32),...core.slice(16)];
  const selected:BuildingCandidate[]=[],ids=new Set<string>();
  for(const item of preferred){
    if(selected.length>=MAX_BUILDINGS)break;
    if(ids.has(item.id))continue;
    ids.add(item.id);selected.push(item);
  }
  const selectedFaces:DetailFacade[]=[];
  // First give every selected building one face, then use remaining face slots.
  for(let index=0;index<2;index++)for(const item of selected){
    if(selectedFaces.length<MAX_FACES&&item.faces[index])selectedFaces.push({...item.faces[index].facade});
  }
  const desiredRows=selectedFaces.map(face=>face.rows);
  let windowCount=0;
  for(const face of selectedFaces){face.rows=1;windowCount+=face.columns;}
  // Allocate complete window rows across the plan before granting extra floors
  // to the nearest buildings. No partial window is used to consume a budget.
  for(let row=2;row<=6;row++)for(let index=0;index<selectedFaces.length;index++){
    const face=selectedFaces[index];
    if(desiredRows[index]>=row&&face.rows===row-1&&windowCount+face.columns<=MAX_WINDOWS){face.rows++;windowCount+=face.columns;}
  }
  return {facades:selectedFaces,buildingIds:selected.map(item=>item.id),windowCount,focus:cameraFocus(selectedFaces,collision,spawn)};
}

export interface BuildingDetailTilePlan { id:string;x:number;z:number;plan:BuildingDetailPlan }
/** Offline, complete map pass. Runtime residency supplies the budget formerly
 * spent on one fixed 48-building district. Source footprints are never altered. */
export function planBuildingDetailTiles(data:CityData):BuildingDetailTilePlan[]{
  const buildings=data.buildings.filter(b=>validRings(b.rings)&&Number.isFinite(b.height)&&Number.isFinite(b.minHeight));
  const roads=data.roads.filter(r=>!r.bridge&&!r.tunnel&&r.layer===0&&r.width>0&&r.points.length>1&&r.points.every(finitePoint));
  if(!roads.length)return [];
  const collision=createCityCollision({...data,roads,buildings:buildings.filter(b=>b.minHeight<2)});
  const tiles=new Map<string,BuildingDetailTilePlan>();
  for(const building of [...buildings].sort((a,b)=>compare(a.id,b.id))){
    if(building.minHeight>=2||building.height<8||isLandmark(building))continue;
    const ring=building.rings[0].slice(0,-1),cx=ring.reduce((sum,p)=>sum+p[0],0)/ring.length,cz=ring.reduce((sum,p)=>sum+p[1],0)/ring.length;
    const ix=Math.floor(cx/640),iz=Math.floor(cz/640),id=`${ix}_${iz}`;
    const existing=tiles.get(id);
    if(existing&&(existing.plan.buildingIds.length>=120||existing.plan.facades.length>=180))continue;
    const candidates=sourceFaces(building,collision,[cx,cz],Math.min(building.height-.2,75));
    if(!candidates.length)continue;
    const tile=existing??{id,x:ix*640+320,z:iz*640+320,plan:{facades:[],buildingIds:[],windowCount:0,focus:null}};
    const faces=candidates.slice(0,180-tile.plan.facades.length).map(c=>c.facade);
    tile.plan.facades.push(...faces);tile.plan.buildingIds.push(building.id);
    tile.plan.windowCount+=faces.reduce((sum,f)=>sum+f.rows*f.columns,0);
    tiles.set(id,tile);
  }
  return [...tiles.values()].sort((a,b)=>compare(a.id,b.id));
}
