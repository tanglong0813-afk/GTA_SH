import assert from 'node:assert/strict';
import test from 'node:test';
import { planBuildingDetailTiles } from '../src/city/building-detail-plan.ts';
import { buildModernDetailGeometry } from '../src/city/modern-building-details.ts';
import { validateArchitectureManifest } from '../src/city/architecture-tile.ts';
import type { CityBuilding, CityData, Point2 } from '../src/city/types.ts';

function fixture(): CityData {
  const buildings: CityBuilding[] = Array.from({length: 65}, (_, i) => {
    const x = 3000 + i * 35, z = -2300;
    const ring: Point2[] = [[x,z],[x+24,z],[x+24,z+20],[x,z+20],[x,z]];
    return {id:`way/${i+1}`,name:'',kind:'apartments',rings:[ring],roof:[[ring[0],ring[1],ring[2]],[ring[0],ring[2],ring[3]]],height:24,minHeight:0,heightSource:'osm_height'};
  });
  return { schemaVersion:1,meta:{id:'fixture',name:'',bboxWgs84:[121.46,31.2,121.535,31.26],originWgs84:[121.49,31.23],projection:'EPSG:32651',units:'metres',bounds:{minX:-3000,maxX:6000,minZ:-3000,maxZ:3000},source:{url:'',sha256:'a'.repeat(64),snapshot:'',attribution:'',license:''},counts:{buildings:65,roads:1,water:0,green:0},heightSources:{},limitations:[]},buildings,
    roads:[{id:'road',name:'源路名',kind:'residential',width:8,points:[[2900,-2310],[5400,-2310]],bridge:false,tunnel:false,layer:0,oneway:false}],water:[],green:[],landmarks:[],spawn:{x:0,z:0,yaw:0,roadId:'road'} };
}
test('full map facade tiles cover source street buildings outside the old Bund/Lujiazui allocation', () => {
  const data=fixture(), snapshot=structuredClone(data), tiles=planBuildingDetailTiles(data);
  assert.ok(tiles.length>3);
  assert.equal(new Set(tiles.flatMap(t=>t.plan.buildingIds)).size,65);
  for(const tile of tiles){
    assert.ok(tile.plan.facades.length<=180); assert.ok(tile.plan.buildingIds.length<=120);
    const result=buildModernDetailGeometry(data,tile.plan,{tileSize:640,maxBuildings:120,maxFacades:180,maxTriangles:120000,maxMeshes:1000});
    assert.ok(result.triangles>0&&result.triangles<=120000);
    assert.ok(result.batches.every(b=>Math.abs(b.x%640)===0&&Math.abs(b.z%640)===0));
  }
  assert.deepEqual(data,snapshot);
});
test('tile planning is stable under source ordering and rejects buried shared walls',()=>{
  const data=fixture(), initial=planBuildingDetailTiles(data);
  assert.deepEqual(planBuildingDetailTiles({...data,buildings:[...data.buildings].reverse()}),initial);
  const buried=structuredClone(data.buildings[0]);buried.id='occluder';buried.rings=[[[2999,-2302],[3025,-2302],[3025,-2299],[2999,-2299],[2999,-2302]]];buried.roof=[];
  const occluded=planBuildingDetailTiles({...data,buildings:[...data.buildings,buried]});
  assert.ok(!occluded.flatMap(t=>t.plan.facades).some(f=>f.buildingId==='way/1'&&f.normal[1]<-.9));
});
test('architecture manifest validates the source frame and bounded immutable asset URLs',()=>{
  const data=fixture();
  const manifest={schemaVersion:1,tileSize:640,meta:{citySourceSha256:data.meta.source.sha256,projection:data.meta.projection,originWgs84:data.meta.originWgs84,source:'osm',attribution:'OSM',limitations:[]},tiles:[{id:'0_0',x:320,z:320,bounds:{minX:0,maxX:640,minZ:0,maxZ:640},url:'/architecture/releases/abc/0_0.glb',bytes:1000,sha256:'b'.repeat(64),buildings:1,facades:1,triangles:20,sourceBuildingIds:['way/1']}],totals:{tiles:1,buildings:1,facades:1,triangles:20,bytes:1000}};
  assert.equal(validateArchitectureManifest(manifest,data),true);
  for(const bad of [ {...manifest,meta:{...manifest.meta,citySourceSha256:'c'.repeat(64)}}, {...manifest,tiles:[{...manifest.tiles[0],url:'/architecture/../city/shanghai.json'}]}, {...manifest,tiles:[{...manifest.tiles[0],sourceBuildingIds:['unknown']}]}, {...manifest,tiles:[manifest.tiles[0],manifest.tiles[0]]} ]) assert.equal(validateArchitectureManifest(bad,data),false);
});
