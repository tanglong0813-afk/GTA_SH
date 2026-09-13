import type{CityData,CityArea,Point2}from'./types.ts';import type{ParkData}from'./park-types.ts';
import{validateWalkwayData}from'./walkway-data.ts';import{createCityCollision}from'./driving.ts';import{isWalkerPositionClear,isParkedVehicleBlocking}from'./walking.ts';import{createWalkwayPropCollision}from'./walkway-props.ts';
export function validateParkData(value:unknown,city:CityData):asserts value is ParkData{
 const park=value as ParkData,fail=(s:string):never=>{throw new Error('复兴公园数据无效：'+s);};
 if(!park||park.schemaVersion!==1||park.meta?.id!=='fuxing-park'||park.meta.name!=='复兴公园'||park.meta.citySourceSha256!==city.meta.source.sha256||park.meta.source?.sha256!==city.meta.source.sha256)fail('来源不匹配');
 if(park.meta.projection!==city.meta.projection||!Array.isArray(park.meta.originWgs84)||park.meta.originWgs84.length!==2||park.meta.originWgs84.some((v,i)=>!Number.isFinite(v)||Math.abs(v-city.meta.originWgs84[i])>1e-8)||!Number.isFinite(park.meta.areaSquareMetres)||park.meta.areaSquareMetres<=0||!Array.isArray(park.meta.limitations))fail('坐标或范围说明错误');
 const bounds=city.meta.bounds;
 const point=(p:unknown):p is Point2=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=bounds.minX-.02&&p[0]<=bounds.maxX+.02&&p[1]>=bounds.minZ-.02&&p[1]<=bounds.maxZ+.02;
 const area=(a:CityArea)=>!!a&&typeof a.id==='string'&&typeof a.name==='string'&&Array.isArray(a.rings)&&a.rings.length>0&&a.rings.every(r=>Array.isArray(r)&&r.length>=4&&r.every(point)&&r[0][0]===r.at(-1)![0]&&r[0][1]===r.at(-1)![1])&&Array.isArray(a.triangles)&&a.triangles.every(t=>t.length===3&&t.every(point));
 if(!area(park.boundary)||park.boundary.id!=='way/39961770'||!city.green.some(g=>g.id===park.boundary.id&&g.name==='复兴公园'))fail('没有来源公园边界');
 const originalPark=city.green.find(g=>g.id===park.boundary.id)!;
 if(JSON.stringify(originalPark.rings)!==JSON.stringify(park.boundary.rings))fail('公园边界与原地图不一致');
 const ring=originalPark.rings[0],parkBox={minX:Math.min(...ring.map(p=>p[0])),maxX:Math.max(...ring.map(p=>p[0])),minZ:Math.min(...ring.map(p=>p[1])),maxZ:Math.max(...ring.map(p=>p[1]))};
 const parkContains=createCityCollision({...city,roads:[],water:[],buildings:[{...originalPark,kind:'park',height:1,minHeight:0,heightSource:'type_estimate',roof:originalPark.triangles}]}).blocked;
 const withinPark=(x:number,z:number)=>x>=parkBox.minX&&x<=parkBox.maxX&&z>=parkBox.minZ&&z<=parkBox.maxZ&&parkContains(x,z);
 const contained=(row:CityArea)=>row.rings.every(r=>r.every(([x,z])=>withinPark(x,z))&&r.slice(1).every((b,i)=>{const a=r[i],count=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.5);for(let step=1;step<count;step++)if(!withinPark(a[0]+(b[0]-a[0])*step/count,a[1]+(b[1]-a[1])*step/count))return false;return true;}));
 if(!Array.isArray(park.grounds)||!Array.isArray(park.water)||park.grounds.length>2000||park.water.length>100||!park.grounds.every(a=>area(a)&&['grass','garden','wood','land'].includes(a.kind))||!park.water.every(area)||[...park.grounds,...park.water].reduce((n,a)=>n+a.triangles.length,0)>50000)fail('公园面层错误');
 for(const [ids,rows]of [[park.replacedGreenIds,city.green],[park.replacedWaterIds,city.water]] as const){if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!rows.some(a=>a.id===id)))fail('替换范围缺少来源');if(ids.some(id=>!contained(rows.find(a=>a.id===id)!)))fail('不能替换公园以外的城市区域');}
 if(!park.replacedGreenIds.includes(park.boundary.id))fail('公园旧地表未替换');
 validateWalkwayData(park.walkways,city);
 if(!park.focus||!point([park.focus.x,park.focus.z])||!Number.isFinite(park.focus.radius)||park.focus.radius<30||park.focus.radius>1200)fail('观景位置错误');
 if(!Array.isArray(park.points)||park.points.length>100||new Set(park.points.map(p=>p.id)).size!==park.points.length||park.points.some(p=>!p||typeof p.id!=='string'||typeof p.name!=='string'||typeof p.sourceId!=='string'||!['entrance','monument','view'].includes(p.kind)||!['osm','authored'].includes(p.source)||!point([p.x,p.z])))fail('园内地标错误');
 const a=park.arrival;if(!a||![a.x,a.z,a.yaw,a.walkX,a.walkZ].every(Number.isFinite)||!point([a.x,a.z])||!point([a.walkX,a.walkZ]))fail('入口坐标错误');
 const road=city.roads.find(r=>r.id===a.roadId&&!r.tunnel&&!r.bridge&&r.layer===0);if(!road)fail('入口停车道路无来源');
 const nearest=createCityCollision({...city,buildings:[],water:[],roads:[road!]}).nearestRoad(a.x,a.z);if(!nearest||nearest.distance>road!.width/2-.35)fail('停车点不在道路上');
 const solid=createCityCollision({...city,roads:[],buildings:city.buildings.filter(b=>b.minHeight<2),water:parkWaterData(city,park)}),props=createWalkwayPropCollision(park.walkways.props);
 const blocked=(x:number,z:number)=>solid.blocked(x,z)||props(x,z);
 for(let side=-1;side<=1;side+=.5)for(let forward=-2.25;forward<=2.25;forward+=.45){if(blocked(a.x+Math.cos(a.yaw)*side+Math.sin(a.yaw)*forward,a.z-Math.sin(a.yaw)*side+Math.cos(a.yaw)*forward))fail('停车点没有足够空间');}
 if(Math.hypot(a.x-a.walkX,a.z-a.walkZ)>35||!isWalkerPositionClear(a.walkX,a.walkZ,(x,z)=>blocked(x,z)||isParkedVehicleBlocking(x,z,{...a,speed:0})))fail('步行入口不安全');
 const boundaryCollision=createCityCollision({...city,roads:[],water:[],buildings:[{...park.boundary,kind:'park',height:1,minHeight:0,heightSource:'type_estimate',roof:park.boundary.triangles}]});
 let near=false;for(let dx=-12;dx<=12&&!near;dx+=3)for(let dz=-12;dz<=12;dz+=3)if(boundaryCollision.blocked(a.walkX+dx,a.walkZ+dz)){near=true;break;}if(!near)fail('步行入口远离公园');
}
export function parkWaterData(city:CityData,park:ParkData|null):CityArea[]{return park?[...city.water.filter(w=>!park.replacedWaterIds.includes(w.id)),...park.water]:city.water;}
export function parkRenderData(city:CityData,park:ParkData|null):CityData{return park?{...city,green:city.green.filter(g=>!park.replacedGreenIds.includes(g.id)),water:city.water.filter(w=>!park.replacedWaterIds.includes(w.id))}:city;}
export async function loadParkData(city:CityData,signal?:AbortSignal):Promise<{data:ParkData|null;error:string|null}>{
 if(signal?.aborted)throw new DOMException('Aborted','AbortError');const control=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,abort=()=>{};
 const deadline=new Promise<never>((_r,reject)=>{abort=()=>{control.abort();reject(new DOMException('Aborted','AbortError'));};signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>{reject(new Error('公园补充数据读取超时'));control.abort();},15000);});
 try{return await Promise.race([(async()=>{const response=await fetch('/city/fuxing-park.json',{signal:control.signal,cache:'no-cache'});if(!response.ok)throw new Error('公园补充数据暂不可用');const value:unknown=await response.json();validateParkData(value,city);return{data:value,error:null};})(),deadline]);}
 catch(error){if(signal?.aborted)throw error;return{data:null,error:error instanceof Error?error.message:String(error)};}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
