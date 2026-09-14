import type {TerrainData,TerrainTile} from './terrain-types.ts';

const CELL=32;
type Ref={tile:TerrainTile;offset:number};
/** Mesh-exact interpolation; the diagonal of each rendered triangle is preserved. */
export function createTerrainSampler(data:TerrainData|null){
 const cells=new Map<string,Ref[]>();
 for(const tile of data?.tiles??[]){const p=tile.positions;
  for(let offset=0;offset<tile.indices.length;offset+=3){const [a,b,c]=tile.indices.slice(offset,offset+3).map(i=>i*3);
   const minX=Math.floor(Math.min(p[a],p[b],p[c])/CELL),maxX=Math.floor(Math.max(p[a],p[b],p[c])/CELL),minZ=Math.floor(Math.min(p[a+2],p[b+2],p[c+2])/CELL),maxZ=Math.floor(Math.max(p[a+2],p[b+2],p[c+2])/CELL);
   for(let x=minX;x<=maxX;x++)for(let z=minZ;z<=maxZ;z++){const key=`${x},${z}`,items=cells.get(key)??[];items.push({tile,offset});cells.set(key,items);}
  }
 }
 function deltaAt(x:number,z:number):number{
  if(!Number.isFinite(x)||!Number.isFinite(z))return 0;
  for(const {tile,offset}of cells.get(`${Math.floor(x/CELL)},${Math.floor(z/CELL)}`)??[]){
   const p=tile.positions,a=tile.indices[offset]*3,b=tile.indices[offset+1]*3,c=tile.indices[offset+2]*3;
   const bx=p[b]-p[a],bz=p[b+2]-p[a+2],cx=p[c]-p[a],cz=p[c+2]-p[a+2],d=bx*cz-bz*cx;
   if(Math.abs(d)<1e-10)continue;
   const u=((x-p[a])*cz-(z-p[a+2])*cx)/d,v=(bx*(z-p[a+2])-bz*(x-p[a]))/d,w=1-u-v;
   if(u>=-1e-7&&v>=-1e-7&&w>=-1e-7)return Math.max(0,p[a+1]*w+p[b+1]*u+p[c+1]*v);
  }
  return 0;
 }
 return {deltaAt,get cellCount(){return cells.size;},dispose(){cells.clear();}};
}
