import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCityCollision } from '../src/city/driving.ts';
import { buildStreetPlan,createLampCollision } from '../src/city/street-plan.ts';
import { buildElevationPlan } from '../src/city/elevation-plan.ts';
import { planBundExploration } from '../src/city/exploration.ts';
import { isWalkerPositionClear } from '../src/city/walking.ts';
import { createWalkwayPropCollision } from '../src/city/walkway-props.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),city=JSON.parse(await fs.readFile(process.argv[2]??path.join(root,'public/city/shanghai.json'),'utf8'));
const nodes=JSON.parse(await fs.readFile(path.join(root,'data/architecture/street-nodes.json'),'utf8'));
if(nodes.sourceSha256!==city.meta.source.sha256)throw Error('street-source-mismatch');
const manifest={schemaVersion:1,meta:{citySourceSha256:city.meta.source.sha256,projection:city.meta.projection,originWgs84:city.meta.originWgs84,source:city.meta.source.url,attribution:city.meta.source.attribution,
 limitations:['Bus-stop and bench source nodes from the original OSM PBF; duplicate nearby stops are merged.','All furniture and text layouts are authored, not photographs or measured street furniture.','Safe roadside positions may move up to 12m from source nodes; original coordinates are retained.','Shelters are generated only where the source explicitly has shelter=yes and the complete footprint clears obstacles.']},sites:[]};
const cityCollision=createCityCollision({...city,roads:city.roads.filter(r=>r.bridge),buildings:city.buildings.filter(b=>b.minHeight<2)});
const elevation=buildElevationPlan(city),streetPlan=buildStreetPlan({...city,roads:city.roads.filter(r=>!elevation.byRoadId.has(r.id))},cityCollision),lamps=createLampCollision(streetPlan.lamps);
const exploration=planBundExploration(city,(x,z)=>!isWalkerPositionClear(x,z,(px,pz)=>cityCollision.blocked(px,pz)||lamps(px,pz)));
if(exploration?.id!=='bund-v1-966b4f09')throw Error(`Street generation must preserve known Bund plan: ${exploration?.id}`);
const reserved=[city.spawn,...exploration.stops];
let props=[];
for(const filename of ['walkways.json','fuxing-park.json']){
 const layer=JSON.parse(await fs.readFile(path.join(root,'public/city',filename),'utf8'));
 props.push(...(layer.props??layer.walkways?.props??[]));
 if(layer.arrival)reserved.push({x:layer.arrival.x,z:layer.arrival.z},{x:layer.arrival.walkX,z:layer.arrival.walkZ});
}
const propsBlocked=createWalkwayPropCollision(props);
const ground=createCityCollision({...city,roads:[],buildings:city.buildings.filter(b=>b.minHeight<2)}),roads=createCityCollision({...city,roads:city.roads.filter(r=>!r.bridge&&!r.tunnel&&r.layer===0),buildings:[],water:[]});
const reasons={duplicate:0,noRoad:0,noClearSite:0};
const existingSites=[];
const blocked=(x,z)=>ground.blocked(x,z)||lamps(x,z)||propsBlocked(x,z)||reserved.some(p=>Math.hypot(x-p.x,z-p.z)<7)||existingSites.some(p=>Math.hypot(x-p.x,z-p.z)<3);
for(const source of nodes.nodes){
 if(existingSites.some(s=>s.kind===source.kind&&Math.hypot(source.x-s.sourceX,source.z-s.sourceZ)<10)){reasons.duplicate++;continue;}
 const road=roads.nearestRoad(source.x,source.z);if(!road||road.distance>40){reasons.noRoad++;continue;}
 const dx=source.x-road.x,dz=source.z-road.z,distance=Math.hypot(dx,dz);
 const nx=distance>.1?dx/distance:Math.cos(road.yaw),nz=distance>.1?dz/distance:-Math.sin(road.yaw);
 const candidates=[{x:source.x,z:source.z},...[.85,1.5,2.4,3.4].map(extra=>({x:road.x+nx*(road.road.width/2+extra),z:road.z+nz*(road.road.width/2+extra)}))];
 let placed=null;
 for(const candidate of candidates){
  if(Math.hypot(candidate.x-source.x,candidate.z-source.z)>12)continue;
  const yaw=Math.atan2(road.x-candidate.x,road.z-candidate.z),cos=Math.cos(yaw),sin=Math.sin(yaw);
  const clear=(left,right,back,front)=>{
   const cols=Math.ceil((right-left)/.2),rows=Math.ceil((front-back)/.2);
   for(let i=0;i<=cols;i++)for(let j=0;j<=rows;j++){
    const u=left+(right-left)*i/cols,v=back+(front-back)*j/rows,x=candidate.x+u*cos+v*sin,z=candidate.z-u*sin+v*cos;
    const nearest=roads.nearestRoad(x,z);if(blocked(x,z)||nearest&&nearest.distance<nearest.road.width/2+.25)return false;
   }
   return true;
  };
  if(!clear(source.kind==='bench'?-1.1:-.43,source.kind==='bench'?1.1:.43,source.kind==='bench'?-.45:-.25,source.kind==='bench'?.45:.25))continue;
  const shelter=source.kind==='bus-stop'&&source.shelterTag==='yes'&&clear(-1.85,1.85,-2.03,.22);
  placed={id:`street-${source.sourceId}`,sourceId:source.sourceId,kind:source.kind,name:source.name,x:candidate.x,z:candidate.z,yaw,shelter,sourceX:source.x,sourceZ:source.z,roadName:road.road.name,placementSource:'osm-adapted',modelSource:'authored'};
  break;
 }
 if(!placed){reasons.noClearSite++;continue;}
 existingSites.push(placed);manifest.sites.push(placed);
}
const output=path.join(root,'public/architecture/streets.json');await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,JSON.stringify(manifest));
const report={sourceNodes:nodes.nodes.length,sites:manifest.sites.length,busStops:manifest.sites.filter(s=>s.kind==='bus-stop').length,benches:manifest.sites.filter(s=>s.kind==='bench').length,shelters:manifest.sites.filter(s=>s.shelter).length,discarded:reasons,planId:exploration.id,protectedStops:exploration.stops,minimumStopClearance:Math.min(...manifest.sites.flatMap(s=>exploration.stops.map(p=>Math.hypot(s.x-p.x,s.z-p.z))))};
await fs.writeFile(path.join(root,'artifacts/v10-street-generation.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
