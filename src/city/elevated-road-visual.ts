import type {Scene} from '@babylonjs/core/scene.js';
import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {Color3} from '@babylonjs/core/Maths/math.color.js';
import {createCityCollision} from './driving.ts';
import type {CityData,CityRoad} from './types.ts';
import {GROUND_ROAD_Y,type ElevationPlan,type RoadProfile,type RoadProfilePoint} from './elevation-types.ts';

export interface ElevatedRoadVisual {
  readonly meshes:Mesh[];
  blocked(x:number,z:number,y:number):boolean;
  dispose():void;
  readonly stats:{meshes:number;triangles:number;pillars:number;profiles:number};
}
type V3=[number,number,number];
type Role='deck'|'structure'|'paint';
type Geometry={positions:number[];normals:number[];colors:number[];indices:number[]};
type Tile=Geometry&{x:number;z:number;role:Role};
type Section={x:number;y:number;z:number;s:number;nx:number;nz:number};
type Solid={x:number;z:number;bottom:number;top:number;halfX:number;halfZ:number;yaw:number};
type RoadSegment={ax:number;az:number;bx:number;bz:number;half:number;roadId:string};
const WHITE:V3=Color3.FromHexString('#DDDCD1').toLinearSpace().asArray() as V3;
const YELLOW:V3=Color3.FromHexString('#CBA747').toLinearSpace().asArray() as V3;
const CELL=64,PAINT_GAP=.026;
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const empty=():Geometry=>({positions:[],normals:[],colors:[],indices:[]});
const distance=(x:number,z:number,a:number,c:number,b:number,d:number)=>{const dx=b-a,dz=d-c,t=clamp(((x-a)*dx+(z-c)*dz)/(dx*dx+dz*dz||1),0,1);return Math.hypot(x-a-t*dx,z-c-t*dz);};

function addTriangle(tile:Tile,a:V3,b:V3,c:V3,hint:V3,color:V3=[1,1,1]):void {
  const ab=b.map((v,i)=>v-a[i]),ac=c.map((v,i)=>v-a[i]);
  let nx=ab[1]*ac[2]-ab[2]*ac[1],ny=ab[2]*ac[0]-ab[0]*ac[2],nz=ab[0]*ac[1]-ab[1]*ac[0];
  const length=Math.hypot(nx,ny,nz);if(length<1e-10)return;
  const reverse=nx*hint[0]+ny*hint[1]+nz*hint[2]<0;
  if(reverse){nx=-nx;ny=-ny;nz=-nz;[b,c]=[c,b];}
  const offset=tile.positions.length/3;
  for(const p of [a,b,c]){tile.positions.push(p[0]-tile.x,p[1],p[2]-tile.z);tile.normals.push(nx/length,ny/length,nz/length);tile.colors.push(...color,1);}
  tile.indices.push(offset,offset+1,offset+2);
}
function face(tile:Tile,p:V3[],hint:V3,color?:V3):void {addTriangle(tile,p[0],p[1],p[2],hint,color);if(p.length===4)addTriangle(tile,p[0],p[2],p[3],hint,color);}
function box(tile:Tile,solid:Solid):void {
  const{x,z,bottom:b,top:t,halfX:w,halfZ:d,yaw}=solid,c=Math.cos(yaw),s=Math.sin(yaw);
  const p=(px:number,py:number,pz:number):V3=>[x+c*px+s*pz,py,z-s*px+c*pz];
  face(tile,[p(-w,b,d),p(w,b,d),p(w,t,d),p(-w,t,d)],[s,0,c]);
  face(tile,[p(w,b,-d),p(-w,b,-d),p(-w,t,-d),p(w,t,-d)],[-s,0,-c]);
  face(tile,[p(w,b,d),p(w,b,-d),p(w,t,-d),p(w,t,d)],[c,0,-s]);
  face(tile,[p(-w,b,-d),p(-w,b,d),p(-w,t,d),p(-w,t,-d)],[-c,0,s]);
  face(tile,[p(-w,t,d),p(w,t,d),p(w,t,-d),p(-w,t,-d)],[0,1,0]);
  face(tile,[p(-w,b,-d),p(w,b,-d),p(w,b,d),p(-w,b,d)],[0,-1,0]);
}

function sections(profile:RoadProfile):Section[]{
  const points:RoadProfilePoint[]=[];
  for(let i=0;i<profile.points.length;i++){const point=profile.points[i];if(![point.x,point.y,point.z,point.s].every(Number.isFinite))continue;
    // Physics retains <=4m samples. Geometry can join collinear samples without
    // changing the road shape; preserve every source vertex and grade change.
    const previous=profile.points[i-1],next=profile.points[i+1];
    if(point.nodeKey===undefined&&previous&&next){const span=next.s-previous.s,t=span>0?(point.s-previous.s)/span:0;
      if(span>0&&Math.abs(point.x-previous.x-(next.x-previous.x)*t)<1e-8&&Math.abs(point.y-previous.y-(next.y-previous.y)*t)<1e-8&&Math.abs(point.z-previous.z-(next.z-previous.z)*t)<1e-8)continue;
    }
    const last=points.at(-1);if(last&&Math.hypot(point.x-last.x,point.z-last.z)<1e-7)continue;points.push(point);}
  return points.map((p,i)=>{const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const tangent=(a:RoadProfilePoint,b:RoadProfilePoint)=>{const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1;return[-dz/len,dx/len];};
    const n1=tangent(i===0?p:a,i===0?b:p),n2=tangent(i===points.length-1?a:p,i===points.length-1?p:b);
    let nx=n1[0]+n2[0],nz=n1[1]+n2[1],len=Math.hypot(nx,nz);if(len<1e-8){nx=n1[0];nz=n1[1];len=1;}nx/=len;nz/=len;
    const miter=Math.min(2,1/Math.max(.25,nx*n2[0]+nz*n2[1]));return{x:p.x,y:p.y,z:p.z,s:p.s,nx:nx*miter,nz:nz*miter};
  });
}
const interpolate=(a:Section,b:Section,t:number):Section=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,s:a.s+(b.s-a.s)*t,nx:a.nx+(b.nx-a.nx)*t,nz:a.nz+(b.nz-a.nz)*t});
const point=(section:Section,offset:number,dy=0):V3=>[section.x+section.nx*offset,section.y+dy,section.z+section.nz*offset];
function strip(tile:Tile,a:Section,b:Section,offset:number,width:number,dy:number,color?:V3):void {
  face(tile,[point(a,offset-width/2,dy),point(a,offset+width/2,dy),point(b,offset+width/2,dy),point(b,offset-width/2,dy)],[0,1,0],color);
}

/** Authored concrete/asphalt details follow the exact shared road profile; no extra lights or textures. */
export function createElevatedRoadVisual(scene:Scene,city:CityData,plan:ElevationPlan):ElevatedRoadVisual {
  const meshes:Mesh[]=[],materials:PBRMaterial[]=[],tiles=new Map<string,Tile>(),solids:Solid[]=[];
  const valid=plan.profiles.filter(profile=>Number.isFinite(profile.width)&&profile.width>0&&profile.points.length>1);
  // At most 32 occupied bounding tiles, each with three material roles: <=96 meshes.
  const positions=valid.flatMap(profile=>profile.points).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.z));
  const minX=Math.min(...positions.map(p=>p.x)),maxX=Math.max(...positions.map(p=>p.x)),minZ=Math.min(...positions.map(p=>p.z)),maxZ=Math.max(...positions.map(p=>p.z));
  let tileSize=1024;
  while(positions.length&&(Math.floor(maxX/tileSize)-Math.floor(minX/tileSize)+1)*(Math.floor(maxZ/tileSize)-Math.floor(minZ/tileSize)+1)>32)tileSize*=2;
  const tileFor=(role:Role,x:number,z:number)=>{const tx=Math.floor(x/tileSize)*tileSize,tz=Math.floor(z/tileSize)*tileSize,key=`${role}:${tx}:${tz}`;
    let tile=tiles.get(key);if(!tile){tile={...empty(),role,x:tx,z:tz};tiles.set(key,tile);}return tile;};
  const addSolid=(solid:Solid)=>{solids.push(solid);box(tileFor('structure',solid.x,solid.z),solid);};
  const makeMaterial=(name:string,hex:string,roughness:number)=>{const material=new PBRMaterial(name,scene);material.albedoColor=Color3.FromHexString(hex).toLinearSpace();material.metallic=0;material.roughness=roughness;
    material.useLogarithmicDepth=true;material.backFaceCulling=false;material.maxSimultaneousLights=2;material.enableSpecularAntiAliasing=true;materials.push(material);return material;};

  // The support footprint must not borrow an elevated road's water exemption.
  const groundObstacle=createCityCollision({...city,roads:[],water:[...city.water,...city.green]});
  const roadCells=new Map<string,RoadSegment[]>();
  const put=<T>(cells:Map<string,T[]>,item:T,x0:number,x1:number,z0:number,z1:number)=>{for(let x=Math.floor(x0/CELL);x<=Math.floor(x1/CELL);x++)for(let z=Math.floor(z0/CELL);z<=Math.floor(z1/CELL);z++){const key=`${x}:${z}`,bucket=cells.get(key);if(bucket)bucket.push(item);else cells.set(key,[item]);}};
  for(const road of city.roads){if(road.tunnel)continue;for(let i=1;i<road.points.length;i++){const a=road.points[i-1],b=road.points[i];if(![...a,...b].every(Number.isFinite))continue;
    const half=Math.max(.75,road.width/2),segment={ax:a[0],az:a[1],bx:b[0],bz:b[1],half,roadId:road.id},pad=half+1.15;
    put(roadCells,segment,Math.min(a[0],b[0])-pad,Math.max(a[0],b[0])+pad,Math.min(a[1],b[1])-pad,Math.max(a[1],b[1])+pad);}}
  const roadsById=new Map<string,CityRoad>(city.roads.map(road=>[road.id,road]));
  const pillarSites:Array<{x:number;z:number}>=[];
  const freePillar=(x:number,z:number,roadId:string)=>{
    if(pillarSites.some(p=>Math.hypot(x-p.x,z-p.z)<12))return false;
    // A one metre footprint margin includes the diagonal of the 1.2m square column.
    for(let i=0;i<9;i++){const angle=i*Math.PI/4,px=x+(i===8?0:Math.cos(angle)),pz=z+(i===8?0:Math.sin(angle));if(groundObstacle.blocked(px,pz))return false;}
    return !(roadCells.get(`${Math.floor(x/CELL)}:${Math.floor(z/CELL)}`)??[]).some(segment=>segment.roadId!==roadId&&distance(x,z,segment.ax,segment.az,segment.bx,segment.bz)<=segment.half+1.05);
  };
  const roundJoins=new Map<string,{x:number;y:number;z:number;radius:number}>();
  let profiles=0;
  for(const profile of valid){const cross=sections(profile);if(cross.length<2)continue;profiles++;
    const half=Math.max(.75,profile.width/2),source=roadsById.get(profile.roadId),joints=plan.junctions.filter(j=>j.roadIds.includes(profile.roadId)&&(j.ground||j.roadIds.length>1));
    const nearOpening=(p:Section)=>joints.some(j=>Math.hypot(p.x-j.x,p.z-j.z)<Math.max(6,...j.roadIds.map(id=>(roadsById.get(id)?.width??0)/2+1)));
    const total=cross.at(-1)!.s;
    for(let i=1;i<cross.length;i++){
      const a=cross[i-1],b=cross[i],length=Math.hypot(b.x-a.x,b.z-a.z);if(length<1e-6)continue;
      const deck=tileFor('deck',(a.x+b.x)/2,(a.z+b.z)/2),structure=tileFor('structure',(a.x+b.x)/2,(a.z+b.z)/2);
      strip(deck,a,b,0,half*2,0);
      const bottomA=Math.max(GROUND_ROAD_Y-.035,a.y-.6),bottomB=Math.max(GROUND_ROAD_Y-.035,b.y-.6);
      const ab={...a,y:bottomA},bb={...b,y:bottomB};
      face(structure,[point(ab,-half),point(ab,half),point(bb,half),point(bb,-half)],[0,-1,0]);
      for(const side of [-1,1])face(structure,[point(a,half*side),point(b,half*side),point(bb,half*side),point(ab,half*side)],[a.nx*side,0,a.nz*side]);

      // Short sections stop before junctions. No end walls seal a connected source road.
      const pieces=Math.ceil(length/12);
      for(let k=0;k<pieces;k++){
        const u=interpolate(a,b,k/pieces),v=interpolate(a,b,(k+1)/pieces),middle=interpolate(u,v,.5);
        if(Math.min(u.y,v.y)<=.45||nearOpening(u)||nearOpening(v)||nearOpening(middle))continue;
        const railTile=tileFor('structure',middle.x,middle.z);
        for(const side of [-1,1]){const offset=side*(half-.2),lo=offset-.19,hi=offset+.19,topLo=offset-.08,topHi=offset+.08;
          face(railTile,[point(u,lo,.02),point(v,lo,.02),point(v,topLo,.88),point(u,topLo,.88)],[-u.nx,0,-u.nz]);
          face(railTile,[point(u,hi,.02),point(u,topHi,.88),point(v,topHi,.88),point(v,hi,.02)],[u.nx,0,u.nz]);
          face(railTile,[point(u,topLo,.88),point(v,topLo,.88),point(v,topHi,.88),point(u,topHi,.88)],[0,1,0]);
        }
      }

      const lines:Array<{offset:number;width:number;color:V3;dashed:boolean}>=[];
      if(profile.width>=3){for(const side of [-1,1])lines.push({offset:side*(half-.45),width:.12,color:WHITE,dashed:false});
        if(!source?.oneway)for(const offset of profile.width>=10?[-.18,.18]:[0])lines.push({offset,width:.13,color:YELLOW,dashed:false});
        const lanes=clamp(Math.round(profile.width/3.2),1,6);for(let lane=1;lane<lanes;lane++){const offset=-half+profile.width*lane/lanes;if(!source?.oneway&&Math.abs(offset)<1.3)continue;lines.push({offset,width:.13,color:WHITE,dashed:true});}}
      const span=b.s-a.s;
      if(span>1e-6)for(const line of lines){const step=line.dashed?9:24,paintLength=line.dashed?4:24;
        for(let start=Math.floor(a.s/step)*step;start<b.s;start+=step){const lo=Math.max(a.s,start),hi=Math.min(b.s,start+paintLength);if(hi-lo<.15)continue;
          const u=interpolate(a,b,(lo-a.s)/span),v=interpolate(a,b,(hi-a.s)/span),mid=interpolate(u,v,.5);if(nearOpening(u)||nearOpening(v)||nearOpening(mid))continue;
          strip(tileFor('paint',mid.x,mid.z),u,v,line.offset,line.width,PAINT_GAP,line.color);
        }}

      // Ground sites are deliberately sparse and authored, never inferred measured columns.
      if(span>1e-6)for(let s=16+Math.ceil((a.s-16)/32)*32;s<b.s&&s<total-10;s+=32){if(s<a.s||s<10)continue;const p=interpolate(a,b,(s-a.s)/span);if(p.y<4||nearOpening(p))continue;
        for(const lateral of [0,-half*.6,half*.6]){const x=p.x+p.nx*lateral,z=p.z+p.nz*lateral;if(!freePillar(x,z,profile.roadId))continue;
          const yaw=Math.atan2(b.x-a.x,b.z-a.z),capTop=p.y-.62;
          pillarSites.push({x,z});addSolid({x,z,bottom:.035,top:capTop-.4,halfX:.6,halfZ:.6,yaw});
          addSolid({x,z,bottom:capTop-.4,top:capTop,halfX:Math.min(half*.6,3),halfZ:.8,yaw});break;
        }}
    }
    // Source bends and actual elevated junctions have round support in physics.
    // The inset fan fills that footprint at split-way joins without extending
    // a cap backwards from an exposed end or a ground entrance. A small inset
    // below the main deck avoids coplanar overlap on the existing road strips.
    for(let i=0;i<profile.points.length;i++){
      const p=profile.points[i],a=profile.points[i-1],b=profile.points[i+1];
      const bent=a&&b&&p.nodeKey!==undefined&&Math.abs((p.x-a.x)*(b.z-p.z)-(p.z-a.z)*(b.x-p.x))>1e-6;
      const joined=(!a||!b)&&joints.some(j=>!j.ground&&j.x===p.x&&j.z===p.z&&j.roadIds.some(id=>id!==profile.roadId&&plan.byRoadId.has(id)));
      if(!bent&&!joined)continue;
      const key=`${p.x},${p.y},${p.z}`,existing=roundJoins.get(key);
      roundJoins.set(key,{x:p.x,y:p.y,z:p.z,radius:Math.max(half,existing?.radius??0)});
    }
  }
  for(const p of roundJoins.values()){
    const tile=tileFor('deck',p.x,p.z),y=p.y-.012,sides=20,radius=p.radius/Math.cos(Math.PI/sides);
    for(let side=0;side<sides;side++){const angle=side*Math.PI*2/sides,next=(side+1)*Math.PI*2/sides;
      addTriangle(tile,[p.x,y,p.z],[p.x+Math.cos(angle)*radius,y,p.z+Math.sin(angle)*radius],[p.x+Math.cos(next)*radius,y,p.z+Math.sin(next)*radius],[0,1,0]);
    }
  }
  const triangles=[...tiles.values()].reduce((sum,tile)=>sum+tile.indices.length/3,0);
  if(triangles>160000)throw new Error(`Elevated road geometry exceeds triangle budget (${triangles})`);
  const solidCells=new Map<string,Solid[]>();for(const solid of solids){const pad=Math.hypot(solid.halfX,solid.halfZ);put(solidCells,solid,solid.x-pad,solid.x+pad,solid.z-pad,solid.z+pad);}
  let disposed=false;
  try{
    const materialByRole:Record<Role,PBRMaterial>={deck:makeMaterial('viaduct-asphalt','#42494D',.87),structure:makeMaterial('viaduct-concrete','#899087',.91),paint:makeMaterial('viaduct-paint','#FFFFFF',.85)};
    for(const[key,tile]of tiles){if(!tile.indices.length)continue;const mesh=new Mesh(`viaduct-${key}`,scene);meshes.push(mesh);const vertices=new VertexData();vertices.positions=tile.positions;vertices.normals=tile.normals;vertices.indices=tile.indices;vertices.colors=tile.colors;vertices.applyToMesh(mesh,false);
      // The slab underside and rails cast the structure's shadow. The thin deck
      // and paint receive it, avoiding a second coplanar depth layer and self-acne.
      mesh.position.set(tile.x,0,tile.z);mesh.material=materialByRole[tile.role];mesh.isPickable=false;mesh.receiveShadows=true;mesh.metadata={elevatedRole:tile.role,authored:true,shadowCaster:tile.role==='structure'};mesh.freezeWorldMatrix();}
  }catch(error){for(const mesh of meshes)mesh.dispose();for(const material of materials)material.dispose();throw error;}
  return{meshes,blocked(x,z,y){if(disposed||![x,z,y].every(Number.isFinite))return false;return(solidCells.get(`${Math.floor(x/CELL)}:${Math.floor(z/CELL)}`)??[]).some(solid=>{if(y<solid.bottom||y>solid.top)return false;
      const dx=x-solid.x,dz=z-solid.z,c=Math.cos(solid.yaw),s=Math.sin(solid.yaw);return Math.abs(c*dx-s*dz)<=solid.halfX&&Math.abs(s*dx+c*dz)<=solid.halfZ;});},
    dispose(){if(disposed)return;disposed=true;for(const mesh of meshes)mesh.dispose();for(const material of materials)material.dispose();solidCells.clear();},
    get stats(){return{meshes:disposed?0:meshes.length,triangles,pillars:pillarSites.length,profiles};}};
}
