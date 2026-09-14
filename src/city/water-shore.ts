import type {CityArea,Point2} from './types.ts';
export interface ShoreDistanceField{pixels:Uint8Array;resolution:number;extent:[number,number,number,number];maxDistance:number;ready:boolean}
const MAX_DISTANCE=120;
const segmentDistance=(x:number,z:number,a:Point2,b:Point2)=>{const dx=b[0]-a[0],dz=b[1]-a[1],d=dx*dx+dz*dz,t=d?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/d)):0;return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz);};
/** The field changes only water shading; geometry remains the supplied polygon triangulation. */
export function createShoreDistanceField(water:readonly CityArea[],resolution=512):ShoreDistanceField{
 if(!Number.isInteger(resolution)||resolution<16||resolution>1024)throw Error('Invalid shore resolution');
 const segments:Array<[Point2,Point2]>=[],extent:[number,number,number,number]=[Infinity,Infinity,-Infinity,-Infinity];
 for(const area of water)for(const ring of area.rings){for(const p of ring){if(!p.every(Number.isFinite))throw Error('Shore coordinates must be finite');extent[0]=Math.min(extent[0],p[0]);extent[1]=Math.min(extent[1],p[1]);extent[2]=Math.max(extent[2],p[0]);extent[3]=Math.max(extent[3],p[1]);}for(let i=0;i<ring.length;i++){const a=ring[i],b=ring[(i+1)%ring.length];if(a&&b&&(a[0]!==b[0]||a[1]!==b[1]))segments.push([a,b]);}}
 const pixels=new Uint8Array(resolution*resolution*4);pixels.fill(255);
 if(!segments.length)return{pixels,resolution,extent:[0,0,1,1],maxDistance:MAX_DISTANCE,ready:false};
 extent[0]-=2;extent[1]-=2;extent[2]+=2;extent[3]+=2;
 const buckets=new Map<string,Array<[Point2,Point2]>>();
 for(const segment of segments){const[a,b]=segment;for(let ix=Math.floor((Math.min(a[0],b[0])-MAX_DISTANCE)/MAX_DISTANCE);ix<=Math.floor((Math.max(a[0],b[0])+MAX_DISTANCE)/MAX_DISTANCE);ix++)for(let iz=Math.floor((Math.min(a[1],b[1])-MAX_DISTANCE)/MAX_DISTANCE);iz<=Math.floor((Math.max(a[1],b[1])+MAX_DISTANCE)/MAX_DISTANCE);iz++){const key=ix+','+iz,row=buckets.get(key)??[];row.push(segment);buckets.set(key,row);}}
 for(let z=0;z<resolution;z++)for(let x=0;x<resolution;x++){const wx=extent[0]+(x+.5)/resolution*(extent[2]-extent[0]),wz=extent[1]+(z+.5)/resolution*(extent[3]-extent[1]);let nearest=MAX_DISTANCE;for(const[a,b]of buckets.get(Math.floor(wx/MAX_DISTANCE)+','+Math.floor(wz/MAX_DISTANCE))??[])nearest=Math.min(nearest,segmentDistance(wx,wz,a,b));const offset=(z*resolution+x)*4;pixels[offset]=pixels[offset+1]=pixels[offset+2]=Math.round(nearest/MAX_DISTANCE*255);}
 return{pixels,resolution,extent,maxDistance:MAX_DISTANCE,ready:true};
}
export function shoreDistanceAt(field:ShoreDistanceField,x:number,z:number):number{
 const e=field.extent;if(!Number.isFinite(x)||!Number.isFinite(z)||x<e[0]||x>e[2]||z<e[1]||z>e[3])return field.maxDistance;
 const ix=Math.min(field.resolution-1,Math.floor((x-e[0])/(e[2]-e[0])*field.resolution)),iz=Math.min(field.resolution-1,Math.floor((z-e[1])/(e[3]-e[1])*field.resolution));return field.pixels[(iz*field.resolution+ix)*4]/255*field.maxDistance;
}
