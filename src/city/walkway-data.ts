import type {CityData} from './types.ts';
import type {WalkwayData} from './walkway-types.ts';
export function validateWalkwayData(value:unknown,city:CityData):asserts value is WalkwayData {
  const layer=value as WalkwayData;
  const fail=(detail:string):never=>{throw new Error(`步道补充数据无效：${detail}`);};
  if(!layer||layer.schemaVersion!==1||!layer.meta)fail('版本或元信息缺失');
  const meta=layer.meta,source=meta.source;
  if(!source||meta.citySourceSha256!==city.meta.source.sha256||source.sha256!==city.meta.source.sha256)fail('与当前城市来源不一致');
  if(meta.projection!=='EPSG:32651'||!Array.isArray(meta.originWgs84)||meta.originWgs84.length!==2||meta.originWgs84.some((n,i)=>!Number.isFinite(n)||Math.abs(n-city.meta.originWgs84[i])>1e-9))fail('坐标系统不一致');
  if(!['url','snapshot','attribution','license'].every(key=>typeof source[key as keyof typeof source]==='string')||!Array.isArray(meta.limitations))fail('来源说明缺失');
  const collections=[layer.paths,layer.routes,layer.surfaces,layer.props];
  if(!collections.every(Array.isArray)||layer.paths.length>10000||layer.routes.length>20000||layer.surfaces.length>20000||layer.props.length>240)fail('对象列表缺失或超过预算');
  if(!meta.counts||meta.counts.paths!==layer.paths.length||meta.counts.surfaces!==layer.surfaces.length||meta.counts.props!==layer.props.length)fail('数量与清单不一致');
  const bounds=city.meta.bounds;
  const point=(p:unknown)=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=bounds.minX-.02&&p[0]<=bounds.maxX+.02&&p[1]>=bounds.minZ-.02&&p[1]<=bounds.maxZ+.02;
  for(const collection of collections){const ids=new Set<string>();for(const item of collection){if(!item||typeof item.id!=='string'||!item.id||ids.has(item.id))fail('对象标识缺失或重复');ids.add(item.id);}}
  const sourceIds=new Set<string>();
  for(const path of [...layer.paths,...layer.routes]){
    if(typeof path.sourceId!=='string'||!/^way\/\d+$/.test(path.sourceId)||!['footway','pedestrian','path'].includes(path.kind)||!['osm','estimate'].includes(path.widthSource)||!Number.isFinite(path.width)||path.width<.8||path.width>12)fail('步道类型或宽度错误');
    if(!['name','footway','surface'].every(key=>typeof path[key as keyof typeof path]==='string')||!Array.isArray(path.points)||path.points.length<2||path.points.length>100000||!path.points.every(point))fail('步道坐标或名称错误');
  }
  layer.paths.forEach(path=>sourceIds.add(path.sourceId));
  if(layer.routes.some(route=>!sourceIds.has(route.sourceId)))fail('行人路线缺少源步道');
  let triangles=0;
  for(const area of layer.surfaces){
    if(!Array.isArray(area.rings)||!area.rings.length||!Array.isArray(area.triangles))fail('铺装轮廓缺失');
    for(const ring of area.rings){if(!Array.isArray(ring)||ring.length<4||!ring.every(point)||ring[0][0]!==ring.at(-1)![0]||ring[0][1]!==ring.at(-1)![1])fail('铺装轮廓未闭合');}
    for(const triangle of area.triangles){if(!Array.isArray(triangle)||triangle.length!==3||!triangle.every(point))fail('铺装三角形坐标错误');}
    triangles+=area.triangles.length;
  }
  if(triangles>200000)fail('铺装超过三角面预算');
  for(const prop of layer.props){if(!['tree','bench'].includes(prop.kind)||!['osm','authored'].includes(prop.source)||typeof prop.sourceId!=='string'||!prop.sourceId||!point([prop.x,prop.z])||!Number.isFinite(prop.yaw))fail('设施坐标或来源错误');}
}

export async function loadWalkwayData(city:CityData,signal?:AbortSignal):Promise<{data:WalkwayData|null;error:string|null}>{
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined,onAbort=()=>{};
  const deadline=new Promise<never>((_resolve,reject)=>{
    onAbort=()=>{controller.abort();reject(new DOMException('Aborted','AbortError'));};
    signal?.addEventListener('abort',onAbort,{once:true});
    timer=setTimeout(()=>{reject(new Error('步道补充数据读取超时'));controller.abort();},15000);
  });
  try{
    const read=async()=>{
      const response=await fetch('/city/walkways.json',{signal:controller.signal,cache:'no-cache'});
      if(!response.ok)throw new Error('步道补充数据暂不可用');
      const value:unknown=await response.json();validateWalkwayData(value,city);return {data:value,error:null};
    };
    return await Promise.race([read(),deadline]);
  }catch(error){
    if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    return {data:null,error:error instanceof Error?error.message:'步道补充数据读取失败'};
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);}
}
