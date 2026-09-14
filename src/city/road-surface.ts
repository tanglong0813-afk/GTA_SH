import { GROUND_ROAD_Y, ROAD_GRADE_LIMIT, type ElevationPlan, type RoadProfile, type RoadJunction } from './elevation-types.ts';

export interface SurfacePose {x:number;z:number;y:number;surfaceId:string|null;pitch:number}
export interface RoadSurface {
 sample(x:number,z:number,previous:SurfacePose):SurfacePose|null;
 atHeight(x:number,z:number,y:number,surfaceId?:string|null):SurfacePose|null;
 pitchAt(pose:SurfacePose,yaw:number):number;
 ceilingAt(x:number,z:number,aboveY:number):number|null;
}
const flatGround=()=>GROUND_ROAD_Y;
export function groundPose(x:number,z:number,heightAt:(x:number,z:number)=>number=flatGround):SurfacePose{return{x,z,y:heightAt(x,z),surfaceId:null,pitch:0};}

const CELL=64,EPS=1e-6;
type Vertex={x:number;z:number;y:number};
type Segment={road:RoadProfile;ax:number;az:number;ay:number;dx:number;dz:number;dy:number;length2:number;roundStart:boolean;roundEnd:boolean;quad:[Vertex,Vertex,Vertex,Vertex]};
type Hit={segment:Segment;y:number;distance:number;cap:boolean};
const key=(x:number,z:number)=>`${Math.floor(x/CELL)},${Math.floor(z/CELL)}`;

function triangleHeight(x:number,z:number,a:Vertex,b:Vertex,c:Vertex):number|null{
 const bx=b.x-a.x,bz=b.z-a.z,cx=c.x-a.x,cz=c.z-a.z,det=bx*cz-bz*cx;
 if(Math.abs(det)<1e-9)return null;
 const px=x-a.x,pz=z-a.z,u=(px*cz-pz*cx)/det,v=(bx*pz-bz*px)/det;
 return u>=-EPS&&v>=-EPS&&u+v<=1+EPS?a.y+u*(b.y-a.y)+v*(c.y-a.y):null;
}

/** Stateful support selection: vertical overlap is never an instruction to change decks. */
export function createRoadSurface(plan:ElevationPlan,groundHeightAt:(x:number,z:number)=>number=flatGround):RoadSurface{
 const buckets=new Map<string,Segment[]>(),junctions=new Map<string,RoadJunction[]>();
 for(const junction of plan.junctions)for(const id of junction.roadIds){const entries=junctions.get(id)??[];entries.push(junction);junctions.set(id,entries);}
 for(const road of plan.profiles){
  if(!(road.width>0&&Number.isFinite(road.width)))continue;
  const normals=road.points.map((p,i)=>{
   const a=road.points[Math.max(0,i-1)],b=road.points[Math.min(road.points.length-1,i+1)];
   const normal=(from:Vertex,to:Vertex)=>{const dx=to.x-from.x,dz=to.z-from.z,length=Math.hypot(dx,dz)||1;return[-dz/length,dx/length];};
   const n1=normal(i===0?p:a,i===0?b:p),n2=normal(i===road.points.length-1?a:p,i===road.points.length-1?p:b);
   let nx=n1[0]+n2[0],nz=n1[1]+n2[1],length=Math.hypot(nx,nz);if(length<1e-8){nx=n1[0];nz=n1[1];length=1;}nx/=length;nz/=length;
   const miter=Math.min(2,1/Math.max(.25,nx*n2[0]+nz*n2[1]));return[nx*miter,nz*miter];
  });
  for(let i=1;i<road.points.length;i++){
   const a=road.points[i-1],b=road.points[i],dx=b.x-a.x,dz=b.z-a.z,length2=dx*dx+dz*dz;
   if(length2<EPS||![a.x,a.y,a.z,b.x,b.y,b.z].every(Number.isFinite))continue;
   const previous=road.points[i-2],following=road.points[i+1];
   const joined=(x:number,z:number)=>(junctions.get(road.roadId)??[]).some(junction=>!junction.ground&&junction.x===x&&junction.z===z&&junction.roadIds.some(id=>id!==road.roadId&&plan.byRoadId.has(id)));
   const roundStart=previous? a.nodeKey!==undefined&&Math.abs((a.x-previous.x)*dz-(a.z-previous.z)*dx)>EPS : joined(a.x,a.z);
   const roundEnd=following? b.nodeKey!==undefined&&Math.abs(dx*(following.z-b.z)-dz*(following.x-b.x))>EPS : joined(b.x,b.z);
   const radius=road.width/2;
   const edge=(p:Vertex,n:number[],side:number):Vertex=>({x:p.x+n[0]*radius*side,z:p.z+n[1]*radius*side,y:p.y});
   const quad:Segment['quad']=[edge(a,normals[i-1],-1),edge(a,normals[i-1],1),edge(b,normals[i],1),edge(b,normals[i],-1)];
   const segment:Segment={road,ax:a.x,ay:a.y,az:a.z,dx,dz,dy:b.y-a.y,length2,roundStart,roundEnd,quad};
   for(let x=Math.floor((Math.min(a.x,b.x)-radius*2)/CELL);x<=Math.floor((Math.max(a.x,b.x)+radius*2)/CELL);x++)for(let z=Math.floor((Math.min(a.z,b.z)-radius*2)/CELL);z<=Math.floor((Math.max(a.z,b.z)+radius*2)/CELL);z++){
    const entry=`${x},${z}`,items=buckets.get(entry)??[];items.push(segment);buckets.set(entry,items);
   }
  }
 }
 const hits=(x:number,z:number):Hit[]=>{
  const found:Hit[]=[];
  for(const segment of buckets.get(key(x,z))??[]){
   const t=((x-segment.ax)*segment.dx+(z-segment.az)*segment.dz)/segment.length2;
   const clamped=Math.max(0,Math.min(1,t));
   const distance=Math.hypot(x-segment.ax-clamped*segment.dx,z-segment.az-clamped*segment.dz);
   const [a,b,c,d]=segment.quad,y=triangleHeight(x,z,a,b,c)??triangleHeight(x,z,a,c,d);
   if(y!==null){found.push({segment,y,distance,cap:false});continue;}
   // Round joins only fill exposed corners; they never flatten the sloping main strip.
   if(((t<0&&segment.roundStart)||(t>1&&segment.roundEnd))&&distance<=segment.road.width/2+EPS)found.push({segment,y:segment.ay+clamped*segment.dy,distance,cap:true});
  }
  const strips=new Set(found.filter(hit=>!hit.cap).map(hit=>hit.segment.road.roadId));
  return found.filter(hit=>!hit.cap||!strips.has(hit.segment.road.roadId));
 };
 const pose=(x:number,z:number,hit:Hit):SurfacePose=>({x,z,y:hit.y,surfaceId:hit.segment.road.roadId,pitch:0});
 const nearJunction=(previous:SurfacePose,x:number,z:number,toId:string|null):boolean=>{
  const fromId=previous.surfaceId??toId;if(!fromId)return false;
  for(const junction of junctions.get(fromId)??[]){
   if((toId===null||previous.surfaceId===null)?!junction.ground:!junction.roadIds.includes(toId))continue;
   const halfWidth=Math.max(1,...junction.roadIds.map(id=>(plan.byRoadId.get(id)?.width??2)/2));
   // Cover rear corners at every legal lateral position, including a small steering margin.
   const radius=junction.ground?Math.hypot(halfWidth,2.5)+.2:halfWidth;
   if(Math.hypot(x-junction.x,z-junction.z)<=radius+EPS&&Math.hypot(previous.x-junction.x,previous.z-junction.z)<=radius+EPS)return true;
  }
  return false;
 };
 const sample=(x:number,z:number,previous:SurfacePose):SurfacePose|null=>{
  if(![x,z,previous.x,previous.y,previous.z].every(Number.isFinite))return null;
  if(previous.surfaceId!==null&&!plan.byRoadId.has(previous.surfaceId))return null;
  const candidates=hits(x,z),travel=Math.hypot(x-previous.x,z-previous.z),maximumChange=travel*(ROAD_GRADE_LIMIT+.005)+.004,groundY=groundHeightAt(x,z);
  const continuous=candidates.filter(hit=>Math.abs(hit.y-previous.y)<=maximumChange);
  if(previous.surfaceId!==null){
   const same=continuous.filter(hit=>hit.segment.road.roadId===previous.surfaceId).sort((a,b)=>a.distance-b.distance)[0];
   const adjacent=continuous.filter(hit=>hit.segment.road.roadId!==previous.surfaceId&&nearJunction(previous,x,z,hit.segment.road.roadId)).sort((a,b)=>a.distance-b.distance)[0];
   // A neighbouring strip wins over the old road's round cap after the actual join.
   if(adjacent&&(!same||adjacent.distance<same.distance-EPS))return pose(x,z,adjacent);
   if(same)return pose(x,z,same);
   if(Number.isFinite(groundY)&&Math.abs(previous.y-groundY)<=maximumChange&&nearJunction(previous,x,z,null))return groundPose(x,z,groundHeightAt);
   return null;
  }
  if(!Number.isFinite(groundY)||!Number.isFinite(groundHeightAt(previous.x,previous.z))||Math.abs(previous.y-groundHeightAt(previous.x,previous.z))>.004||Math.abs(previous.y-groundY)>travel*.35+.004)return null;
  const entrance=continuous.filter(hit=>nearJunction(previous,x,z,hit.segment.road.roadId)).sort((a,b)=>a.distance-b.distance)[0];
  if(entrance)return pose(x,z,entrance);
  // Low slabs and ramp sides are solids. High decks retain traversable ground below.
  if(candidates.some(hit=>hit.y>groundY+.004&&hit.y<groundY+2.25))return null;
  return groundPose(x,z,groundHeightAt);
 };
 const atHeight=(x:number,z:number,y:number,surfaceId?:string|null):SurfacePose|null=>{
  if(![x,y,z].every(Number.isFinite))return null;
  const groundY=groundHeightAt(x,z);
  if(surfaceId===null)return Number.isFinite(groundY)&&Math.abs(y-groundY)<=.4?sample(x,z,groundPose(x,z,groundHeightAt)):null;
  const candidates=hits(x,z).filter(hit=>(surfaceId===undefined||hit.segment.road.roadId===surfaceId)&&Math.abs(hit.y-y)<=.4).sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y)||a.distance-b.distance);
  if(surfaceId===undefined&&Number.isFinite(groundY)&&Math.abs(y-groundY)<=(candidates[0]?Math.abs(candidates[0].y-y):.4))return sample(x,z,groundPose(x,z,groundHeightAt));
  return candidates[0]?pose(x,z,candidates[0]):null;
 };
 const pitchAt=(position:SurfacePose,yaw:number):number=>{
  if(!Number.isFinite(yaw))return 0;
  if(position.surfaceId===null){const dx=Math.sin(yaw)*.5,dz=Math.cos(yaw)*.5,a=groundHeightAt(position.x-dx,position.z-dz),b=groundHeightAt(position.x+dx,position.z+dz);return Number.isFinite(a)&&Number.isFinite(b)?Math.atan(b-a):0;}
  const hit=hits(position.x,position.z).filter(candidate=>candidate.segment.road.roadId===position.surfaceId).sort((a,b)=>a.distance-b.distance)[0];
  if(!hit)return 0;
  const segment=hit.segment;
  return Math.atan(segment.dy*(segment.dx*Math.sin(yaw)+segment.dz*Math.cos(yaw))/segment.length2);
 };
 const ceilingAt=(x:number,z:number,aboveY:number):number|null=>{
  if(![x,z,aboveY].every(Number.isFinite))return null;
  let lowest=Infinity;
  for(const hit of hits(x,z))if(hit.y>aboveY+EPS)lowest=Math.min(lowest,hit.y-.6);
  return Number.isFinite(lowest)?lowest:null;
 };
 return{sample,atHeight,pitchAt,ceilingAt};
}
