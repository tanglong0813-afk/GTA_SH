import type {RoadSurface} from './road-surface.ts';
export type ElevatedCameraPosition={x:number;y:number;z:number};

/** Clip the final smoothed eye along its actual 3D ray; never move an unobstructed camera. */
export function clipElevatedCamera(anchor:ElevatedCameraPosition,desired:ElevatedCameraPosition,surface:RoadSurface,blocked:(x:number,y:number,z:number)=>boolean):ElevatedCameraPosition{
 const origin={x:anchor.x,y:anchor.y,z:anchor.z};
 if(![anchor.x,anchor.y,anchor.z,desired.x,desired.y,desired.z].every(Number.isFinite))return origin;
 const dx=desired.x-anchor.x,dy=desired.y-anchor.y,dz=desired.z-anchor.z,length=Math.hypot(dx,dy,dz);
 if(!Number.isFinite(length))return origin;
 const point=(t:number):ElevatedCameraPosition=>({x:anchor.x+dx*t,y:anchor.y+dy*t,z:anchor.z+dz*t});
 const clear=(t:number):boolean=>{
  const p=point(t);
  if(blocked(p.x,p.y,p.z))return false;
  // Keep the anchor's layer as the reference even after an eye would cross a deck.
  const ceiling=surface.ceilingAt(p.x,p.z,anchor.y);
  return ceiling===null||p.y<=ceiling-.15;
 };
 if(!clear(0))return origin;
 if(length===0)return{x:desired.x,y:desired.y,z:desired.z};
 const probes=Math.max(1,Math.ceil(length/.2));let lastClear=0;
 for(let probe=1;probe<=probes;probe++){
  const fraction=probe/probes;
  if(clear(fraction)){lastClear=fraction;continue;}
  let low=lastClear,high=fraction;
  for(let iteration=0;iteration<14;iteration++){const middle=(low+high)/2;if(clear(middle))low=middle;else high=middle;}
  return point(Math.max(0,low-.15/length));
 }
 return{x:desired.x,y:desired.y,z:desired.z};
}
