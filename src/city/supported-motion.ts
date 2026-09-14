import { stepVehicle, type VehicleState, type DrivingInput } from './driving.ts';
import { stepWalker, type WalkerState, type WalkingInput } from './walking.ts';
import type { SurfacePose, RoadSurface } from './road-surface.ts';
export type SupportedVehicle=VehicleState&SurfacePose;
export type SupportedWalker=WalkerState&SurfacePose;
export type HeightBlocked=(x:number,z:number,y:number,surfaceId:string|null)=>boolean;
const duration=(dt:number)=>Number.isFinite(dt)?Math.max(0,Math.min(.1,dt)):0;
const axis=(value:number)=>Number.isFinite(value)?Math.max(-1,Math.min(1,value)):0;
const carFootprint:Array<[number,number]>=[];
for(let across=0;across<=4;across++)for(let along=0;along<=10;along++)carFootprint.push([-1+across*.5,-2.25+along*.45]);

function carClear(pose:SurfacePose,yaw:number,surface:RoadSurface,blocked:HeightBlocked):boolean{
 if(blocked(pose.x,pose.z,pose.y,pose.surfaceId))return false;
 // Preserve the established ground driving clearance; high roads need full support.
 if(pose.surfaceId===null)return true;
 const sin=Math.sin(yaw),cos=Math.cos(yaw);
 for(const[right,forward]of carFootprint){
  const x=pose.x+cos*right+sin*forward,z=pose.z-sin*right+cos*forward;
  const support=surface.sample(x,z,pose);
  if(!support||blocked(x,z,support.y,support.surfaceId))return false;
 }
 return true;
}

/** Reuses the original bicycle model, committing height only after a swept move is safe. */
export function stepSupportedVehicle(state:SupportedVehicle,input:DrivingInput,dt:number,surface:RoadSurface,blocked:HeightBlocked):SupportedVehicle{
 let next={...state};const elapsed=duration(dt);if(!elapsed)return next;
 const count=Math.ceil(elapsed/.02),h=elapsed/count;
 for(let i=0;i<count;i++){
  const candidate=stepVehicle(next,input,h,()=>false),dx=candidate.x-next.x,dz=candidate.z-next.z;
  const probes=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1));
  let accepted:SurfacePose=next,hit=false;
  for(let probe=1;probe<=probes;probe++){
   const t=probe/probes,yaw=next.yaw+(candidate.yaw-next.yaw)*t;
   const support=surface.sample(next.x+dx*t,next.z+dz*t,accepted);
   if(!support||!carClear(support,yaw,surface,blocked)){hit=true;break;}
   accepted=support;
  }
  if(hit){next.speed=0;break;}
  next={...candidate,...accepted,pitch:surface.pitchAt(accepted,candidate.yaw)};
 }
 return next;
}

/** Existing radius and wall-slide checks run at each short, independently committed step. */
export function stepSupportedWalker(state:SupportedWalker,input:WalkingInput,dt:number,cameraYaw:number,surface:RoadSurface,blocked:HeightBlocked):SupportedWalker{
 let next={...state,speed:0};const elapsed=duration(dt);if(!elapsed)return next;
 const inputLength=Math.min(1,Math.hypot(axis(input.forward),axis(input.right)));
 if(!inputLength)return next;
 const count=Math.max(1,Math.ceil((input.run?4.5:2.2)*elapsed*inputLength/.04)),h=elapsed/count;
 for(let i=0;i<count;i++){
  const reference:SurfacePose=next;
  const candidate=stepWalker(next,input,h,cameraYaw,(x,z)=>{
   const support=surface.sample(x,z,reference);
   return !support||blocked(x,z,support.y,support.surfaceId);
  });
  const support=surface.sample(candidate.x,candidate.z,reference);
  if(!support)break;
  next={...candidate,...support,pitch:0};
 }
 next.speed=(next.distance-state.distance)/elapsed;
 return next;
}
