import type { Point2 } from './types.ts';
import type { WalkwayPath } from './walkway-types.ts';
export type Pedestrian = { id:string;routeId:string;x:number;z:number;yaw:number;speed:number;distance:number;along:number;direction:1|-1;waiting:number;blockedFor:number };
export type PedestrianRoute = { id:string;points:Point2[];length:number };
type Context={player:{x:number;z:number;y?:number}|null;vehicle:{x:number;z:number;yaw:number;speed:number;y?:number};blocked:(x:number,z:number)=>boolean};
type Blocked = (x:number,z:number)=>boolean;
type Geometry = { points:Point2[]; distances:number[]; length:number };
const EPS = 1e-8;
const order = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;
function hash(value:string):number {
  let result=2166136261;
  for(let i=0;i<value.length;i++) result=Math.imul(result^value.charCodeAt(i),16777619);
  return result>>>0;
}

function geometry(points:readonly Point2[]):Geometry|null {
  const clean:Point2[]=[],distances:number[]=[];
  let length=0;
  for(const point of points){
    if(!Number.isFinite(point[0])||!Number.isFinite(point[1]))return null;
    const previous=clean.at(-1);
    const step=previous?Math.hypot(point[0]-previous[0],point[1]-previous[1]):0;
    if(previous&&step<=EPS)continue;
    length+=step; clean.push([point[0],point[1]]); distances.push(length);
  }
  return clean.length>=2&&length>EPS?{points:clean,distances,length}:null;
}

function sample(g:Geometry,along:number,direction:1|-1=1):{x:number;z:number;yaw:number;boundary:number}{
  const s=Math.max(0,Math.min(g.length,along));
  let i=1;
  while(i<g.points.length-1&&(direction===1?s>=g.distances[i]-EPS:s>g.distances[i]+EPS))i++;
  const a=g.points[i-1],b=g.points[i];
  const length=g.distances[i]-g.distances[i-1],t=(s-g.distances[i-1])/length;
  return {x:a[0]+(b[0]-a[0])*t,z:a[1]+(b[1]-a[1])*t,
    yaw:Math.atan2((b[0]-a[0])*direction,(b[1]-a[1])*direction),
    boundary:direction===1?g.distances[i]:g.distances[i-1]};
}

function clearAt(x:number,z:number,blocked:Blocked):boolean {
  if(!Number.isFinite(x)||!Number.isFinite(z)||blocked(x,z))return false;
  for(let i=0;i<16;i++){
    const angle=i*Math.PI/8;
    if(blocked(x+Math.cos(angle)*.4,z+Math.sin(angle)*.4))return false;
  }
  return true;
}

function safeGeometry(g:Geometry,blocked:Blocked):boolean{
  for(let i=1;i<g.points.length;i++){
    const a=g.points[i-1],b=g.points[i],count=Math.ceil((g.distances[i]-g.distances[i-1])/.5);
    for(let j=0;j<=count;j++)if(!clearAt(a[0]+(b[0]-a[0])*j/count,a[1]+(b[1]-a[1])*j/count,blocked))return false;
  }
  return true;
}

export function createPedestrianRoutes(paths:readonly WalkwayPath[],focus:{x:number;z:number},blocked:Blocked):PedestrianRoute[]{
  if(!Number.isFinite(focus.x)||!Number.isFinite(focus.z))return [];
  const candidates:{route:PedestrianRoute;sourceId:string;gap:number}[]=[];
  for(const path of paths){
    const g=geometry(path.points);
    if(!g||g.length<12)continue;
    let gap=Infinity,nearest=0;
    for(let i=1;i<g.points.length;i++){
      const a=g.points[i-1],b=g.points[i],dx=b[0]-a[0],dz=b[1]-a[1],length=g.distances[i]-g.distances[i-1];
      const t=Math.max(0,Math.min(1,((focus.x-a[0])*dx+(focus.z-a[1])*dz)/(length*length)));
      const d=Math.hypot(focus.x-a[0]-dx*t,focus.z-a[1]-dz*t);
      if(d<gap){gap=d;nearest=g.distances[i-1]+t*length;}
    }
    if(gap>450)continue;
    const start=Math.max(0,Math.min(nearest-60,g.length-120)),end=Math.min(g.length,start+120);
    const first=sample(g,start),last=sample(g,end);
    const points:Point2[]=[[first.x,first.z]];
    for(let i=1;i<g.points.length-1;i++)if(g.distances[i]>start+EPS&&g.distances[i]<end-EPS)points.push([...g.points[i]]);
    points.push([last.x,last.z]);
    const trimmed=geometry(points);
    if(!trimmed||trimmed.length<12||!safeGeometry(trimmed,blocked))continue;
    candidates.push({route:{id:`${path.id}@${start.toFixed(3)}-${end.toFixed(3)}`,points:trimmed.points,length:trimmed.length},sourceId:path.sourceId,gap});
  }
  candidates.sort((a,b)=>a.gap-b.gap||order(a.sourceId,b.sourceId)||order(a.route.id,b.route.id));
  const selected:PedestrianRoute[]=[],sources=new Set<string>(),ids=new Set<string>();
  for(const distinct of [true,false]){
    for(const candidate of candidates){
      if(ids.has(candidate.route.id)||(distinct&&sources.has(candidate.sourceId)))continue;
      selected.push(candidate.route);sources.add(candidate.sourceId);ids.add(candidate.route.id);
      if(selected.length===8)return selected;
    }
  }
  return selected;
}

export function createPedestrians(routes:readonly PedestrianRoute[],blocked:Blocked):Pedestrian[]{
  const people:Pedestrian[]=[];
  const used=new Set<string>();
  for(const route of [...routes].sort((a,b)=>order(a.id,b.id))){
    if(used.has(route.id))continue;
    const g=geometry(route.points);
    if(!g||g.length<12)continue;
    const seed=hash(route.id),direction:1|-1=seed%2?1:-1;
    for(let attempt=0;attempt<9;attempt++){
      const fraction=(1+(seed%9+attempt)%9)/10,along=g.length*fraction;
      const p=sample(g,along,direction);
      if(!clearAt(p.x,p.z,blocked)||people.some(other=>Math.hypot(p.x-other.x,p.z-other.z)<2))continue;
      people.push({id:`pedestrian:${route.id}`,routeId:route.id,x:p.x,z:p.z,yaw:p.yaw,speed:0,distance:0,along,direction,waiting:0,blockedFor:0});
      used.add(route.id);break;
    }
    if(people.length===8)break;
  }
  return people;
}

function vehicleBlocks(x:number,z:number,vehicle:Context['vehicle']):boolean{
  if(Number.isFinite(vehicle.y)&&vehicle.y!>2.1)return false;
  if(![vehicle.x,vehicle.z,vehicle.yaw,vehicle.speed].every(Number.isFinite))return true;
  const dx=x-vehicle.x,dz=z-vehicle.z,c=Math.cos(vehicle.yaw),s=Math.sin(vehicle.yaw);
  const side=dx*c-dz*s,forward=dx*s+dz*c,predicted=vehicle.speed*.8;
  return Math.abs(side)<=1.7&&forward>=-3.25+Math.min(0,predicted)&&forward<=3.25+Math.max(0,predicted);
}

/** Conservative occupancy: already moved actors use their new position; others retain their old position. */
export function stepPedestrians(people:readonly Pedestrian[],routes:readonly PedestrianRoute[],dt:number,context:Context):Pedestrian[]{
  const duration=Number.isFinite(dt)?Math.max(0,Math.min(.1,dt)):0;
  if(!duration)return people.map(p=>({...p}));
  const geometries=new Map(routes.map(r=>[r.id,geometry(r.points)]));
  const states=new Map(people.map(p=>[p.id,{...p,speed:0}]));
  for(const person of [...people].sort((a,b)=>order(a.id,b.id))){
    const next=states.get(person.id)!;
    const g=geometries.get(person.routeId);
    if(!g||![person.x,person.z,person.along,person.distance,person.waiting,person.blockedFor].every(Number.isFinite)||
       (person.direction!==1&&person.direction!==-1)||person.along<0||person.along>g.length)continue;
    const initial=sample(g,person.along,person.direction);
    if(Math.hypot(initial.x-person.x,initial.z-person.z)>.01)continue;
    if(next.waiting>0){next.waiting=Math.max(0,next.waiting-duration);continue;}
    let remaining=(1+(hash(person.id)%31)/100)*duration,travelled=0,hit=false;
    while(remaining>EPS){
      const from=sample(g,next.along,next.direction);
      const endpoint=next.direction===1?g.length:0;
      if(Math.abs(endpoint-next.along)<=EPS){next.direction=next.direction===1?-1:1;next.waiting=1;break;}
      const step=Math.min(remaining,.05,Math.abs(from.boundary-next.along));
      if(step<=EPS)break;
      const along=next.along+next.direction*step,to=sample(g,along,next.direction);
      const player=context.player;
      if(!clearAt(to.x,to.z,context.blocked)||
         (player&&(player.y===undefined||!Number.isFinite(player.y)||player.y<=2.1)&&Number.isFinite(player.x)&&Number.isFinite(player.z)&&
          (Math.hypot(next.x-player.x,next.z-player.z)<=1.4||Math.hypot(to.x-player.x,to.z-player.z)<=1.4))||
         vehicleBlocks(to.x,to.z,context.vehicle)||
         [...states.values()].some(other=>other.id!==next.id&&Math.hypot(to.x-other.x,to.z-other.z)<1.2)){
        hit=true;break;
      }
      const actual=Math.hypot(to.x-next.x,to.z-next.z);
      next.x=to.x;next.z=to.z;next.along=along;next.yaw=to.yaw;
      travelled+=actual;remaining-=step;
      if(Math.abs(endpoint-next.along)<=EPS){next.direction=next.direction===1?-1:1;next.waiting=1;break;}
    }
    next.distance+=travelled;next.speed=travelled/duration;
    next.blockedFor=hit?next.blockedFor+duration:0;
    if(next.blockedFor>=2){next.direction=next.direction===1?-1:1;next.waiting=.3;next.blockedFor=0;}
    next.yaw=sample(g,next.along,next.direction).yaw;
  }
  return people.map(p=>states.get(p.id)!);
}

export function isPedestrianBlocking(people:readonly Pedestrian[],x:number,z:number,radius=.5):boolean{
  if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(radius)||radius<0)return false;
  return people.some(p=>Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.hypot(p.x-x,p.z-z)<=radius);
}
