import type {CityData,Point2} from './types.ts';

type Volume={rings:Point2[][];minX:number;maxX:number;minZ:number;maxZ:number;bottom:number;top:number;water:boolean};
const CELL=128;
function ringContains(ring:Point2[],x:number,z:number):0|1|2 {
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ax,az]=ring[j],[bx,bz]=ring[i],dx=bx-ax,dz=bz-az,l=dx*dx+dz*dz;
    const t=l?Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/l)):0;
    if(Math.hypot(x-ax-t*dx,z-az-t*dz)<1e-7)return 2;
    if((az>z)!==(bz>z)&&x<ax+(z-az)*dx/dz)inside=!inside;
  }
  return inside?1:0;
}
function contains(v:Volume,x:number,z:number){
  if(x<v.minX||x>v.maxX||z<v.minZ||z>v.maxZ)return false;
  const outer=ringContains(v.rings[0],x,z);if(outer!==1)return outer===2;
  for(const hole of v.rings.slice(1)){const state=ringContains(hole,x,z);if(state===2)return true;if(state===1)return false;}
  return true;
}
/** Static vertical volumes, indexed once. A bridge only exempts water when it supports this actor. */
export function createElevationCollision(data:CityData,ceilingAt?:(x:number,z:number,aboveY:number)=>number|null) {
  const cells=new Map<string,Volume[]>();
  for(const [items,water] of [[data.buildings,false],[data.water,true]] as const)for(const item of items){
    if(!item.rings[0]?.length)continue;
    const xs=item.rings[0].map(p=>p[0]),zs=item.rings[0].map(p=>p[1]);
    const v:Volume={rings:item.rings,minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs),bottom:'minHeight'in item?item.minHeight:0,top:'height'in item?item.height:0,water};
    for(let x=Math.floor(v.minX/CELL);x<=Math.floor(v.maxX/CELL);x++)for(let z=Math.floor(v.minZ/CELL);z<=Math.floor(v.maxZ/CELL);z++){
      const key=`${x},${z}`,bucket=cells.get(key);if(bucket)bucket.push(v);else cells.set(key,[v]);
    }
  }
  return {blocked(x:number,z:number,y:number,surfaceId:string|null,height=1.7){
    const b=data.meta.bounds;
    if(![x,z,y,height].every(Number.isFinite)||height<=0||x<b.minX||x>b.maxX||z<b.minZ||z>b.maxZ)return true;
    const ceiling=ceilingAt?.(x,z,y+.02);
    if(ceiling!==undefined&&ceiling!==null&&ceiling-y<height)return true;
    return (cells.get(`${Math.floor(x/CELL)},${Math.floor(z/CELL)}`)??[]).some(v=>{
      if(v.water?surfaceId!==null:y>=v.top||y+height<=v.bottom)return false;
      return contains(v,x,z);
    });
  }};
}
