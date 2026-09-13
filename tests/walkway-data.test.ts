import test from 'node:test';
import assert from 'node:assert/strict';
import type {CityData} from '../src/city/types.ts';
import {validateWalkwayData,loadWalkwayData} from '../src/city/walkway-data.ts';

const sha='a'.repeat(64);
const city={meta:{source:{sha256:sha},projection:'EPSG:32651',originWgs84:[121.49,31.23],bounds:{minX:-100,maxX:100,minZ:-100,maxZ:100}}} as CityData;
function fixture(){const path={id:'way/1:0',sourceId:'way/1',name:'',kind:'footway',footway:'',surface:'paving_stones',width:2.4,widthSource:'estimate',points:[[0,0],[20,0]]};return {schemaVersion:1,meta:{citySourceSha256:sha,projection:'EPSG:32651',originWgs84:[121.49,31.23],source:{url:'https://example.org/source.pbf',sha256:sha,snapshot:'2026-09-11',attribution:'OSM',license:'ODbL'},counts:{paths:1,surfaces:1,props:1},limitations:[]},paths:[path],routes:[{...path,id:'way/1:route/0'}],surfaces:[{id:'surface/0',name:'',rings:[[[0,0],[20,0],[0,2],[0,0]]],triangles:[[[0,0],[20,0],[0,2]]]}],props:[{id:'authored/1',kind:'tree',x:10,z:5,yaw:0,source:'authored',sourceId:'way/1'}]};}

test('accepts a complete matching source layer without mutation',()=>{const value=fixture(),before=JSON.stringify(value);validateWalkwayData(value,city);assert.equal(JSON.stringify(value),before);});
test('rejects different city source and coordinate origin',()=>{for(const field of ['hash','origin','projection']){const value=fixture();if(field==='hash')value.meta.source.sha256='b'.repeat(64);if(field==='origin')value.meta.originWgs84[0]+=1;if(field==='projection')value.meta.projection='EPSG:4326';assert.throws(()=>validateWalkwayData(value,city));}});
test('rejects invalid geometry and props before rendering',()=>{for(const mutate of [(v:ReturnType<typeof fixture>)=>{v.paths[0].points[0][0]=NaN;},(v:ReturnType<typeof fixture>)=>{v.surfaces[0].triangles[0][0][0]=500;},(v:ReturnType<typeof fixture>)=>{v.props[0].yaw=Infinity;},(v:ReturnType<typeof fixture>)=>{v.paths[0].width=100;}]){const value=fixture();mutate(value);assert.throws(()=>validateWalkwayData(value,city));}});
test('rejects missing fields, duplicate ids and incorrect source relationships',()=>{for(const mutate of [(v:any)=>{delete v.routes;},(v:any)=>{v.paths.push({...v.paths[0]});v.meta.counts.paths=2;},(v:any)=>{v.routes[0].sourceId='way/999';},(v:any)=>{v.props[0].source='photogrammetry';},(v:any)=>{v.meta.counts.paths=8;}]){const value=fixture();mutate(value);assert.throws(()=>validateWalkwayData(value,city));}});
test('permits empty optional city-life content when source is valid',()=>{const value=fixture();value.paths=[];value.routes=[];value.props=[];value.surfaces=[];value.meta.counts={paths:0,surfaces:0,props:0};validateWalkwayData(value,city);});

for(const phase of ['request','body'])test(`a stalled walkway ${phase} cannot indefinitely block the base city`,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let release:()=>void=()=>{};
  const stalled=new Promise<void>(resolve=>{release=resolve;});
  t.mock.method(globalThis,'fetch',async()=>{if(phase==='request')await stalled;return {ok:true,json:async()=>{if(phase==='body')await stalled;return fixture();}};});
  let result:Awaited<ReturnType<typeof loadWalkwayData>>|undefined;
  const pending=loadWalkwayData(city).then(value=>{result=value;});
  try{await Promise.resolve();t.mock.timers.tick(15000);for(let i=0;i<8;i++)await Promise.resolve();assert(result,'The optional layer should settle at its deadline');assert.equal(result.data,null);assert.match(result.error??'',/超时/);}
  finally{release();await pending;}
});
test('aborting city startup cancels the optional layer instead of reporting a content failure',async t=>{
  const parent=new AbortController();parent.abort();
  await assert.rejects(()=>loadWalkwayData(city,parent.signal),{name:'AbortError'});
});
