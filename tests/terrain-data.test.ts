import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTerrainData,terrainRenderData,loadTerrainData} from '../src/city/terrain-data.ts';
import type {CityData} from '../src/city/types.ts';
import type {TerrainData} from '../src/city/terrain-types.ts';

const rings=[[[0,0],[10,0],[10,10],[0,10],[0,0]]];
const city={meta:{source:{sha256:'a'.repeat(64)},projection:'EPSG:32651',originWgs84:[121.49,31.23],bounds:{minX:-100,minZ:-100,maxX:100,maxZ:100}},green:[{id:'way/1',rings},{id:'way/39961770',rings}],water:[],roads:[],buildings:[]} as unknown as CityData;
function fixture():TerrainData{return{schemaVersion:1,meta:{id:'shanghai-terrain',citySourceSha256:'a'.repeat(64),projection:'EPSG:32651',originWgs84:[121.49,31.23],source:{url:'https://copernicus-dem-30m.s3.amazonaws.com/tile.tif',sha256:'b'.repeat(64),bytes:40911271,type:'DSM',verticalDatum:'EGM2008',release:'2021',attribution:'Copernicus',licenseUrl:'https://dataspace.copernicus.eu/'},method:{nativeResolutionMetres:30,meshStepMetres:12,datumMetres:3,maxAddedHeight:1.5,filter:'opening',reserves:['streets']},limitations:['DSM is not DTM']},replacedGreen:[{id:'way/1',rings:structuredClone(rings) as [number,number][][]}],tiles:[{id:'0',positions:[0,0,0,10,1,0,10,0,10,0,0,10],indices:[0,2,1,0,3,2],bounds:[0,0,10,10]}],stats:{tiles:1,triangles:2,vertices:4,maxDelta:1,areaSquareMetres:100,raisedAreaSquareMetres:50}};}
test('only exact original green rings can authorize terrain replacement',()=>{
 const data=fixture(),before=JSON.stringify(city);validateTerrainData(data,city);
 const render=terrainRenderData(city,data);assert.deepEqual(render.green.map(g=>g.id),['way/39961770']);assert.equal(render.water,city.water);assert.equal(JSON.stringify(city),before);assert.equal(terrainRenderData(city,null),city);
});
test('source mismatch, changed source rings and Fuxing Park replacement fail closed',()=>{
 for(const change of [(d:TerrainData)=>{d.meta.citySourceSha256='c'.repeat(64);},(d:TerrainData)=>{d.replacedGreen[0].rings[0][0][0]=1;},(d:TerrainData)=>{d.replacedGreen[0].id='missing';},(d:TerrainData)=>{d.replacedGreen[0].id='way/39961770';}]){const data=fixture();change(data);assert.throws(()=>validateTerrainData(data,city));}
});
test('invalid, over-budget or outside-source geometry cannot remove a green area',()=>{
 for(const change of [(d:TerrainData)=>{d.tiles[0].positions[1]=2;},(d:TerrainData)=>{d.tiles[0].positions[0]=NaN;},(d:TerrainData)=>{d.tiles[0].indices[0]=999;},(d:TerrainData)=>{d.tiles[0].positions[0]=-50;},(d:TerrainData)=>{d.stats.triangles=3;},(d:TerrainData)=>{d.tiles=[];}]){const data=fixture();change(data);assert.throws(()=>validateTerrainData(data,city));}
});
test('optional terrain honors an already aborted parent signal',async()=>{
 const controller=new AbortController();controller.abort();await assert.rejects(loadTerrainData(city,controller.signal),{name:'AbortError'});
});
