import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { weld, dedup, quantize } from '@gltf-transform/functions';
import { planBuildingDetailTiles } from '../src/city/building-detail-plan.ts';
import { buildModernDetailGeometry } from '../src/city/modern-building-details.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const input=process.argv[2]??path.join(root,'public/city/shanghai.json');
const output=process.argv[3]??path.join(root,'public/architecture');
const city=JSON.parse(await fs.readFile(input,'utf8'));
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const manifest={schemaVersion:1,tileSize:640,meta:{citySourceSha256:city.meta.source.sha256,projection:city.meta.projection,originWgs84:city.meta.originWgs84,source:city.meta.source.url,attribution:city.meta.source.attribution,
 limitations:['Source building rings, heights and use tags; cladding, storefronts, balcony and roof components are authored approximations.','Street-facing coverage is selected from mapped roads; occluded faces and four existing landmark bounds are excluded.','No base buildings are removed. Optional tile failure retains the complete original city.']},tiles:[],totals:{tiles:0,buildings:0,facades:0,triangles:0,bytes:0}};
const generatorFiles=['scripts/build-architecture.mjs','src/city/building-detail-plan.ts','src/city/modern-building-details.ts','src/city/urban-facades.ts'];
const generatorHash=sha((await Promise.all(generatorFiles.map(file=>fs.readFile(path.join(root,file))))).map(b=>b.toString('utf8')).join('\n'));
const release=sha(city.meta.source.sha256+generatorHash).slice(0,16),directory=path.join(output,'releases',release);
await fs.mkdir(directory,{recursive:true});
const started=performance.now(),plans=planBuildingDetailTiles(city),io=new NodeIO().registerExtensions([KHRMeshQuantization]);
const exportTile=async(tile)=>{
 const geometry=buildModernDetailGeometry(city,tile.plan,{tileSize:640,maxBuildings:120,maxFacades:180,maxTriangles:120000,maxMeshes:1000,streetDetail:true});
 if(!geometry.triangles)return;
 const byRole=new Map(),bounds={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
 for(const batch of geometry.batches){
  let merged=byRole.get(batch.role);if(!merged){merged={positions:[],normals:[],colors:[],indices:[]};byRole.set(batch.role,merged);}
  const offset=merged.positions.length/3;
  for(let i=0;i<batch.positions.length;i+=3){
   const x=batch.positions[i]+batch.x,z=batch.positions[i+2]+batch.z;
   bounds.minX=Math.min(bounds.minX,x);bounds.maxX=Math.max(bounds.maxX,x);bounds.minZ=Math.min(bounds.minZ,z);bounds.maxZ=Math.max(bounds.maxZ,z);
   // glTF is right handed; Babylon's loader converts this back to city x/y/z.
   merged.positions.push(x-tile.x,batch.positions[i+1],-(z-tile.z));
   merged.normals.push(batch.normals[i],batch.normals[i+1],-batch.normals[i+2]);
  }
  for(const color of batch.colors)merged.colors.push(Math.round(Math.max(0,Math.min(1,color))*255));
  for(let i=0;i<batch.indices.length;i+=3)merged.indices.push(offset+batch.indices[i],offset+batch.indices[i+2],offset+batch.indices[i+1]);
 }
 const doc=new Document(),buffer=doc.createBuffer(),scene=doc.createScene(`architecture-${tile.id}`);
 for(const [role,batch] of byRole){
  const accessor=(name,array,type)=>doc.createAccessor(name).setType(type).setArray(array).setBuffer(buffer);
  const primitive=doc.createPrimitive().setAttribute('POSITION',accessor('position',new Float32Array(batch.positions),'VEC3')).setAttribute('NORMAL',accessor('normal',new Float32Array(batch.normals),'VEC3'))
   .setAttribute('COLOR_0',accessor('color',new Uint8Array(batch.colors),'VEC4').setNormalized(true))
   .setIndices(accessor('indices',new Uint32Array(batch.indices),'SCALAR')).setMaterial(doc.createMaterial(role).setBaseColorFactor([1,1,1,1]));
  scene.addChild(doc.createNode(`architecture:${tile.id}:${role}`).setTranslation([tile.x,0,-tile.z]).setMesh(doc.createMesh(role).addPrimitive(primitive)));
 }
 await doc.transform(weld(),dedup(),quantize({quantizePosition:16,quantizeNormal:8}));
 const bytes=await io.writeBinary(doc),digest=sha(bytes);
 if(bytes.length>32*1024*1024)throw new Error(`Tile budget exceeded: ${tile.id}`);
 const record={id:tile.id,x:tile.x,z:tile.z,bounds,url:`/architecture/releases/${release}/${tile.id}.glb`,bytes:bytes.length,sha256:digest,buildings:geometry.buildings,facades:geometry.facades,triangles:geometry.triangles,sourceBuildingIds:geometry.buildingIds};
 await fs.writeFile(path.join(directory,`${tile.id}.glb`),bytes);
 manifest.tiles.push(record);
 for(const key of ['buildings','facades','triangles','bytes'])manifest.totals[key]+=record[key];
 console.log(`${tile.id}: ${record.buildings} buildings / ${record.triangles} triangles / ${record.bytes} bytes`);
};
console.log(`Architecture source planning: ${plans.length} tiles, ${plans.reduce((s,t)=>s+t.plan.buildingIds.length,0)} building candidates`);
for(const tile of plans){await exportTile(tile);globalThis.gc?.();}
manifest.totals.tiles=manifest.tiles.length;
const temporary=path.join(output,'manifest.next.json');await fs.writeFile(temporary,JSON.stringify(manifest));await fs.rename(temporary,path.join(output,'manifest.json'));
console.log(JSON.stringify({release,...manifest.totals,seconds:Math.round(performance.now()-started)/1000}));
