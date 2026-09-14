import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { createArchitectureMaterials, loadArchitectureTile } from '../src/city/architecture-tile.ts';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const manifest=JSON.parse(await fs.readFile(path.join(root,'public/architecture/manifest.json'),'utf8'));
const selected=process.argv.includes('--all')?manifest.tiles:[manifest.tiles[0],manifest.tiles.find(t=>t.id==='-1_1'),manifest.tiles.find(t=>t.id==='2_1')].filter(Boolean);
const originalFetch=globalThis.fetch;
globalThis.fetch=async url=>new Response(await fs.readFile(path.join(root,'public',String(url))),{status:200});
const engine=new NullEngine({renderWidth:800,renderHeight:600}),scene=new Scene(engine),pool=createArchitectureMaterials(scene),results=[];
try{
 for(const tile of selected){
  const resident=await loadArchitectureTile(scene,tile,pool),bounds={minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
  for(const mesh of resident.meshes){mesh.computeWorldMatrix(true);const box=mesh.getBoundingInfo().boundingBox;
   bounds.minX=Math.min(bounds.minX,box.minimumWorld.x);bounds.maxX=Math.max(bounds.maxX,box.maximumWorld.x);bounds.minZ=Math.min(bounds.minZ,box.minimumWorld.z);bounds.maxZ=Math.max(bounds.maxZ,box.maximumWorld.z);
  }
  for(const key of Object.keys(bounds))assert.ok(Math.abs(bounds[key]-tile.bounds[key])<.05,`${tile.id} ${key}: actual ${bounds[key]}, source ${tile.bounds[key]}`);
  resident.dispose();assert.equal(scene.meshes.length,0);assert.equal(scene.materials.length,6);assert.ok(scene.textures.length<=1,'Only Babylon shared BRDF LUT may remain');results.push({id:tile.id,triangles:tile.triangles,bounds});globalThis.gc?.();
 }
 await fs.mkdir(path.join(root,'artifacts'),{recursive:true});await fs.writeFile(path.join(root,'artifacts/v10-architecture-roundtrip.json'),JSON.stringify({tiles:results.length,results,resourceCleanup:true},null,2));
 console.log(JSON.stringify({tiles:results.length,worldBounds:'matched',resourceCleanup:true}));
}finally{globalThis.fetch=originalFetch;pool.dispose();scene.dispose();engine.dispose();}
