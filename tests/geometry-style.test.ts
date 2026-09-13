import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCityGeometry} from '../src/city/geometry.ts';
import type {CityData} from '../src/city/types.ts';
const fixture=()=>({buildings:[{id:'office',name:'',kind:'office',height:80,minHeight:0,heightSource:'osm_height',rings:[[[0,0],[20,0],[20,20],[0,20],[0,0]]],roof:[[[0,0],[20,0],[20,20]],[[0,0],[20,20],[0,20]]]}],roads:[],water:[{id:'water',name:'',rings:[],triangles:[[[30,30],[40,30],[30,40]]]}],green:[],land:[]} as unknown as CityData);
test('building roof and walls have separate roles, consistent tint, and true metre UVs',()=>{
 const city=fixture(),before=JSON.stringify(city),tiles=buildCityGeometry(city),wall=tiles.find(t=>t.kind==='building'&&t.surface==='wall'),roof=tiles.find(t=>t.kind==='building'&&t.surface==='roof');
 assert.ok(wall&&roof,'PBR roofs must be separated from facade windows');assert.equal(wall.family,'curtain');assert.equal(roof.family,undefined);
 assert.deepEqual(wall.uvs.slice(0,8),[0,0,20,0,20,80,0,80]);assert.equal(wall.colors.length,wall.positions.length/3*4);assert.equal(roof.indices.length,6);
 const first=wall.colors.slice(0,4);for(let i=4;i<wall.colors.length;i+=4)assert.deepEqual(wall.colors.slice(i,i+4),first);
 assert.equal(Math.max(...wall.positions.filter((_v,i)=>i%3===1)),80);assert.equal(JSON.stringify(city),before);
 const water=tiles.find(t=>t.kind==='water')!;assert.equal(water.indices.length,3);assert.equal(water.family,undefined);assert.equal(water.surface,undefined);assert.ok(water.positions.filter((_v,i)=>i%3===1).every(y=>y===.015));
});
test('supplied roof courtyard hole and water-island triangulation are not replaced by a fan',()=>{
 const data=fixture(),building=data.buildings[0];building.rings.push([[5,5],[5,15],[15,15],[15,5],[5,5]]);
 building.roof=[[[0,0],[20,0],[15,5]],[[0,0],[15,5],[5,5]],[[20,0],[20,20],[15,15]],[[20,0],[15,15],[15,5]],[[20,20],[0,20],[5,15]],[[20,20],[5,15],[15,15]],[[0,20],[0,0],[5,5]],[[0,20],[5,5],[5,15]]];
 const roof=buildCityGeometry(data).find(t=>t.surface==='roof');assert.ok(roof);assert.equal(roof.indices.length,24);
 let area=0;for(let i=0;i<roof.indices.length;i+=3){const p=roof.indices.slice(i,i+3).map(j=>[roof.positions[j*3],roof.positions[j*3+2]]);area+=Math.abs((p[1][0]-p[0][0])*(p[2][1]-p[0][1])-(p[1][1]-p[0][1])*(p[2][0]-p[0][0]))/2;}assert.equal(area,300);
});
