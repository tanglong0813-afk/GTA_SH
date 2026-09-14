import type {CityData,Point2} from './types.ts';
import type {TerrainData} from './terrain-types.ts';

function contains(x:number,z:number,rings:Point2[][]):boolean{
 const inside=(ring:Point2[])=>{let odd=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const a=ring[j],b=ring[i],dx=b[0]-a[0],dz=b[1]-a[1],length=dx*dx+dz*dz,t=length?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/length)):0;
  if(Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz)<1e-5)return 2;
  if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])odd=!odd;
 }return odd?1:0;};
 const outer=inside(rings[0]);return outer!==0&&!rings.slice(1).some(r=>inside(r)===1);
}

export function validateTerrainData(value:unknown,city:CityData):asserts value is TerrainData{
 const data=value as TerrainData,fail=(reason:string):never=>{throw Error('上海地形数据无效：'+reason);};
 if(!data||data.schemaVersion!==1||data.meta?.id!=='shanghai-terrain'||data.meta.citySourceSha256!==city.meta.source.sha256||data.meta.projection!==city.meta.projection||JSON.stringify(data.meta.originWgs84)!==JSON.stringify(city.meta.originWgs84))fail('来源或坐标不匹配');
 const source=data.meta.source,method=data.meta.method;
 if(!source||source.type!=='DSM'||source.verticalDatum!=='EGM2008'||!/^https:\/\/copernicus-dem-30m\.s3\.amazonaws\.com\//.test(source.url)||!/^\w{64}$/.test(source.sha256)||!Number.isSafeInteger(source.bytes)||source.bytes<=0||typeof source.attribution!=='string'||!Array.isArray(data.meta.limitations)||!method||method.nativeResolutionMetres!==30||!Number.isFinite(method.datumMetres)||method.maxAddedHeight!==1.5)fail('缺少真实DSM说明');
 if(!Array.isArray(data.replacedGreen)||!data.replacedGreen.length||data.replacedGreen.length>city.green.length||new Set(data.replacedGreen.map(g=>g.id)).size!==data.replacedGreen.length)fail('替换清单错误');
 const regions=data.replacedGreen.map(item=>{const original=city.green.find(g=>g.id===item.id);if(!original||item.id==='way/39961770'||JSON.stringify(item.rings)!==JSON.stringify(original.rings))fail('不能替换未知或已改动区域');const ring=original!.rings[0];return{rings:original!.rings,minX:Math.min(...ring.map(p=>p[0])),maxX:Math.max(...ring.map(p=>p[0])),minZ:Math.min(...ring.map(p=>p[1])),maxZ:Math.max(...ring.map(p=>p[1]))};});
 if(!Array.isArray(data.tiles)||!data.tiles.length||data.tiles.length>196||new Set(data.tiles.map(t=>t.id)).size!==data.tiles.length)fail('分块预算错误');
 let triangles=0,vertices=0,area=0,maxDelta=0;
 for(const tile of data.tiles){
  if(!tile||typeof tile.id!=='string'||!Array.isArray(tile.positions)||tile.positions.length<9||tile.positions.length%3!==0||!Array.isArray(tile.indices)||!tile.indices.length||tile.indices.length%3!==0||tile.indices.some(i=>!Number.isSafeInteger(i)||i<0||i>=tile.positions.length/3)||!Array.isArray(tile.bounds)||tile.bounds.length!==4||tile.bounds.some(v=>!Number.isFinite(v)))fail('分块几何错误');
  triangles+=tile.indices.length/3;vertices+=tile.positions.length/3;if(triangles>120000||vertices>250000)fail('几何超出预算');
  const candidates=regions.filter(r=>r.minX<=tile.bounds[2]+1e-4&&r.maxX>=tile.bounds[0]-1e-4&&r.minZ<=tile.bounds[3]+1e-4&&r.maxZ>=tile.bounds[1]-1e-4);
  for(let i=0;i<tile.positions.length;i+=3){const x=tile.positions[i],y=tile.positions[i+1],z=tile.positions[i+2];if(![x,y,z].every(Number.isFinite)||y<0||y>1.500001||x<tile.bounds[0]-1e-4||x>tile.bounds[2]+1e-4||z<tile.bounds[1]-1e-4||z>tile.bounds[3]+1e-4||!candidates.some(r=>x>=r.minX-1e-4&&x<=r.maxX+1e-4&&z>=r.minZ-1e-4&&z<=r.maxZ+1e-4&&contains(x,z,r.rings)))fail('顶点越过源地表或高度预算');maxDelta=Math.max(maxDelta,y);}
  for(let i=0;i<tile.indices.length;i+=3){const p=tile.positions,a=tile.indices[i]*3,b=tile.indices[i+1]*3,c=tile.indices[i+2]*3;area+=Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c]-p[a]))/2;}
 }
 const stats=data.stats;if(!stats||stats.tiles!==data.tiles.length||stats.triangles!==triangles||stats.vertices!==vertices||!Number.isFinite(stats.areaSquareMetres)||Math.abs(stats.areaSquareMetres-area)>Math.max(.01,area*1e-7)||!Number.isFinite(stats.maxDelta)||Math.abs(stats.maxDelta-maxDelta)>1e-5)fail('地表统计不一致');
}

/** Call only after a validated replacement visual has been created successfully. */
export function terrainRenderData(city:CityData,data:TerrainData|null):CityData{
 if(!data)return city;const ids=new Set(data.replacedGreen.map(g=>g.id));return{...city,green:city.green.filter(g=>!ids.has(g.id))};
}

export async function loadTerrainData(city:CityData,signal?:AbortSignal):Promise<{data:TerrainData|null;error:string|null}>{
 if(signal?.aborted)throw new DOMException('Aborted','AbortError');
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;let abort=()=>{};
 const deadline=new Promise<never>((_,reject)=>{abort=()=>{controller.abort();reject(new DOMException('Aborted','AbortError'));};signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>{controller.abort();reject(Error('上海地形数据读取超时'));},15000);});
 try{return await Promise.race([(async()=>{const response=await fetch('/city/terrain-relief.json',{signal:controller.signal,cache:'no-cache'});if(!response.ok)throw Error('上海地形数据暂不可用');const value:unknown=await response.json();validateTerrainData(value,city);return{data:value,error:null};})(),deadline]);}
 catch(error){if(signal?.aborted)throw error;return{data:null,error:error instanceof Error?error.message:String(error)};}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
