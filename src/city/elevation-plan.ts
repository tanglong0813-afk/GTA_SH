import type {CityData, CityRoad, Point2} from './types.ts';
import {GROUND_ROAD_Y, ROAD_GRADE_LIMIT, type ElevationDemo, type ElevationPlan, type RoadProfile} from './elevation-types.ts';

const SAMPLE_METRES=4;
const LAYER_METRES=6;
const nodeKey=(p:Point2)=>`${p[0]},${p[1]}`;
const eligible=(r:CityRoad)=>!r.tunnel&&(r.bridge||r.layer>0);
const nominal=(r:CityRoad)=>GROUND_ROAD_Y+Math.max(1,r.layer)*LAYER_METRES;
const isGround=(r:CityRoad)=>!r.tunnel&&!r.bridge&&r.layer===0;
type GraphNode={height:number;edges:Array<{to:number;length:number}>};

class MinHeap {
  private entries:Array<{id:number;height:number}>=[];
  push(id:number,height:number){
    const entry={id,height};let i=this.entries.length;this.entries.push(entry);
    while(i>0){const p=(i-1)>>1;if(this.entries[p].height<=height)break;this.entries[i]=this.entries[p];i=p;}
    this.entries[i]=entry;
  }
  pop(){
    const first=this.entries[0],last=this.entries.pop();if(!first||!last)return first;
    if(this.entries.length){let i=0;while(i*2+1<this.entries.length){let c=i*2+1;
      if(c+1<this.entries.length&&this.entries[c+1].height<this.entries[c].height)c++;
      if(this.entries[c].height>=last.height)break;this.entries[i]=this.entries[c];i=c;
    }this.entries[i]=last;}return first;
  }
}

/** Source layer is relative ordering, not a measured elevation. Links inherit the
 * tallest connected main deck so a source layer change never creates a step. */
function linkCeilings(roads:CityRoad[],owners:Map<string,Set<CityRoad>>):Map<string,number>{
  const remaining=new Set(roads.filter(r=>r.kind.endsWith('_link'))),result=new Map<string,number>();
  for(const first of remaining){
    const group:CityRoad[]=[],queue=[first];remaining.delete(first);let ceiling=nominal(first);
    while(queue.length){const road=queue.pop()!;group.push(road);ceiling=Math.max(ceiling,nominal(road));
      for(const p of road.points)for(const adjacent of owners.get(nodeKey(p))??[]){
        if(!eligible(adjacent))continue;ceiling=Math.max(ceiling,nominal(adjacent));
        if(remaining.delete(adjacent))queue.push(adjacent);
      }
    }
    for(const road of group)result.set(road.id,ceiling);
  }
  return result;
}

/** OSM fallback widths can overlap alongside a sourced split even after its
 * centre lines separate. Only connected, nearly parallel branch/main pairs in
 * the deck-intersection height range receive an authored usable-width estimate.
 * Source geometry and the source width are retained; unrelated crossings keep
 * their original widths and vertical ordering. */
function adaptBranchWidths(roads:CityRoad[],owners:Map<string,Set<CityRoad>>,profiles:RoadProfile[]):void {
  const byRoadId=new Map(profiles.map(p=>[p.roadId,p])),sourceWidths=new Map(profiles.map(p=>[p.roadId,p.width]));
  const remaining=new Set(roads.filter(r=>r.kind.endsWith('_link'))),adjusted=new Map<string,number>();
  const record=(id:string,width:number)=>adjusted.set(id,Math.min(adjusted.get(id)??sourceWidths.get(id)!,Math.floor(width*10)/10));
  for(const first of remaining){
    const group:CityRoad[]=[],mainIds=new Set<string>(),queue=[first];remaining.delete(first);
    while(queue.length){const road=queue.pop()!;group.push(road);
      for(const p of road.points)for(const other of owners.get(nodeKey(p))??[]){
        if(!eligible(other))continue;
        if(!other.kind.endsWith('_link'))mainIds.add(other.id);
        else if(remaining.delete(other))queue.push(other);
      }
    }
    for(const road of group){const branch=byRoadId.get(road.id);if(!branch)continue;
      const rampWidth=Math.min(sourceWidths.get(road.id)!,3.5);
      for(let i=1;i<branch.points.length;i++){
        const a=branch.points[i-1],b=branch.points[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<1e-7)continue;
        for(const fraction of [0,.5,1]){const x=a.x+dx*fraction,z=a.z+dz*fraction,y=a.y+(b.y-a.y)*fraction;
          for(const mainId of mainIds){const main=byRoadId.get(mainId);if(!main)continue;
            let nearest:{distance:number;y:number}|null=null;
            for(let j=1;j<main.points.length;j++){
              const p=main.points[j-1],q=main.points[j],mx=q.x-p.x,mz=q.z-p.z,ml=Math.hypot(mx,mz);if(ml<1e-7||Math.abs(dx*mx+dz*mz)/(length*ml)<.55)continue;
              const t=((x-p.x)*mx+(z-p.z)*mz)/(ml*ml);if(t<0||t>1)continue;
              const distance=Math.hypot(x-p.x-mx*t,z-p.z-mz*t);
              if(!nearest||distance<nearest.distance)nearest={distance,y:p.y+(q.y-p.y)*t};
            }
            if(!nearest)continue;const difference=Math.abs(nearest.y-y),mainSourceWidth=sourceWidths.get(mainId)!;
            if(difference<=.02||difference>=2.35||nearest.distance>mainSourceWidth/2+sourceWidths.get(road.id)!/2+.35)continue;
            const mainWidth=Math.min(mainSourceWidth,2*(nearest.distance-rampWidth/2-.35));
            // Keep a usable main carriageway; an almost coincident source pair
            // cannot be repaired by inventing a sub-car-width road.
            if(mainWidth<Math.min(mainSourceWidth,6))continue;
            record(road.id,rampWidth);record(mainId,mainWidth);
          }
        }
      }
    }
  }
  for(const [id,width] of adjusted){const profile=byRoadId.get(id)!,sourceWidth=sourceWidths.get(id)!;
    if(width<sourceWidth-.001){profile.sourceWidth=sourceWidth;profile.widthSource='separation_estimate';profile.width=width;}
  }
}

/** Build once per city. Only identical original vertices form graph connections;
 * resampling, nearby endpoints and projected crossings cannot create junctions.
 * A shortest-path envelope enforces |dy| <= grade * distance on every edge. */
export function buildElevationPlan(city:CityData):ElevationPlan {
  const roads=city.roads.filter(r=>eligible(r)&&r.points.length>=2);
  const owners=new Map<string,Set<CityRoad>>();
  for(const road of city.roads)for(const p of road.points){const key=nodeKey(p),set=owners.get(key)??new Set<CityRoad>();set.add(road);owners.set(key,set);}
  const ceilings=linkCeilings(roads,owners),nodes:GraphNode[]=[],sourceNodes=new Map<string,number>();
  const profiles:RoadProfile[]=[],profileNodes=new Map<string,number[]>();
  for(const road of roads){
    const ceiling=ceilings.get(road.id)??nominal(road),points:RoadProfile['points']=[],ids:number[]=[];
    const add=(x:number,z:number,s:number,key?:string)=>{
      let id=key===undefined?undefined:sourceNodes.get(key);
      if(id===undefined){id=nodes.length;nodes.push({height:ceiling,edges:[]});if(key!==undefined)sourceNodes.set(key,id);}
      else nodes[id].height=Math.max(nodes[id].height,ceiling);
      points.push({x,z,y:ceiling,s,...(key===undefined?{}:{nodeKey:key})});ids.push(id);
      if(ids.length>1){const previous=ids[ids.length-2],distance=s-points[points.length-2].s;
        if(previous!==id&&distance>0){nodes[previous].edges.push({to:id,length:distance});nodes[id].edges.push({to:previous,length:distance});}
      }
    };
    let s=0;add(...road.points[0],s,nodeKey(road.points[0]));
    for(let i=1;i<road.points.length;i++){
      const a=road.points[i-1],b=road.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      if(length===0)continue;const count=Math.ceil(length/SAMPLE_METRES);
      for(let j=1;j<=count;j++){
        const t=j/count;add(j===count?b[0]:a[0]+(b[0]-a[0])*t,j===count?b[1]:a[1]+(b[1]-a[1])*t,s+length*t,j===count?nodeKey(b):undefined);
      }s+=length;
    }
    if(points.length<2)continue;
    profiles.push({roadId:road.id,name:road.name,width:road.width,points,layer:road.layer,bridge:road.bridge,estimated:true});profileNodes.set(road.id,ids);
  }
  const junctions:ElevationPlan['junctions']=[];
  for(const [key,id]of sourceNodes){
    const adjacent=owners.get(key)!;const ground=[...adjacent].some(isGround);
    if(ground)nodes[id].height=GROUND_ROAD_Y;
    if(adjacent.size>1){const [x,z]=key.split(',').map(Number);junctions.push({key,x,z,ground,roadIds:[...adjacent].map(r=>r.id).sort()});}
  }
  const heap=new MinHeap();nodes.forEach((node,id)=>heap.push(id,node.height));
  for(let entry=heap.pop();entry;entry=heap.pop()){
    if(entry.height>nodes[entry.id].height)continue;
    for(const edge of nodes[entry.id].edges){const height=entry.height+ROAD_GRADE_LIMIT*edge.length;
      if(height<nodes[edge.to].height){nodes[edge.to].height=height;heap.push(edge.to,height);}
    }
  }
  let maxHeight=GROUND_ROAD_Y,maxGrade=0,ramps=0;
  for(const profile of profiles){let ramp=false;const ids=profileNodes.get(profile.roadId)!;
    for(let i=0;i<profile.points.length;i++){
      const p=profile.points[i];p.y=nodes[ids[i]].height;maxHeight=Math.max(maxHeight,p.y);
      if(i){const previous=profile.points[i-1],grade=Math.abs(p.y-previous.y)/(p.s-previous.s);maxGrade=Math.max(maxGrade,grade);if(grade>1e-6)ramp=true;}
    }if(ramp)ramps++;
  }
  adaptBranchWidths(roads,owners,profiles);
  const byRoadId=new Map(profiles.map(p=>[p.roadId,p]));
  return {profiles,byRoadId,junctions,stats:{roads:profiles.length,ramps,maxHeight,maxGrade,estimated:true},demo:buildDemo(city,byRoadId)};
}

/** A verified southbound OSM chain beside Fuxing Park. Every connection must
 * remain an exact source endpoint; changed or missing data disables the demo. */
function buildDemo(city:CityData,profiles:Map<string,RoadProfile>):ElevationDemo|null {
  const roadIds=['975216743','975216744','975216742','513087668','975216735','975216733','975216734'].map(id=>`way/${id}`);
  const source=new Map(city.roads.map(r=>[r.id,r])),chain=roadIds.map(id=>source.get(id));
  if(chain.some(r=>!r||r.points.length<2))return null;
  const roads=chain as CityRoad[];
  if(!isGround(roads[0])||!isGround(roads.at(-1)!))return null;
  for(let i=1;i<roads.length;i++)if(nodeKey(roads[i-1].points.at(-1)!)!==nodeKey(roads[i].points[0]))return null;
  if(roadIds.slice(1,-1).some(id=>!profiles.has(id)))return null;
  const first=roads[0],groundLength=first.points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-first.points[i][0],p[1]-first.points[i][1]),0);
  // Start near the actual slope while retaining a ground run-up. Short source
  // stubs keep the established twelve-metre offset instead of moving backwards.
  let remaining=Math.max(12,groundLength-20);let start:ElevationDemo['start']|null=null,firstRemaining:Point2[]=[];
  for(let i=1;i<first.points.length;i++){
    const a=first.points[i-1],b=first.points[i],length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<=remaining){remaining-=length;continue;}
    const t=remaining/length;start={x:a[0]+(b[0]-a[0])*t,z:a[1]+(b[1]-a[1])*t,yaw:Math.atan2(b[0]-a[0],b[1]-a[1]),roadId:first.id};
    firstRemaining=first.points.slice(i).map(p=>[...p]);break;
  }
  if(!start)return null;
  const route:Point2[]=[[start.x,start.z],...firstRemaining];
  for(const road of roads.slice(1))for(const p of road.points.slice(1))route.push([...p]);
  const middle=profiles.get('way/513087668')!,focusPoint=middle.points[Math.floor(middle.points.length/2)];
  return {name:'复兴公园东侧 · 南北高架',start,route,roadIds,focus:{x:focusPoint.x,y:focusPoint.y,z:focusPoint.z,radius:530}};
}
