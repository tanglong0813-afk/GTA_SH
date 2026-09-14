import test from 'node:test';
import assert from 'node:assert/strict';
import {createTerrainSampler} from '../src/city/terrain-sampler.ts';
import type {TerrainData} from '../src/city/terrain-types.ts';

const fixture=():TerrainData=>({schemaVersion:1,meta:{} as TerrainData['meta'],replacedGreen:[],tiles:[{id:'0',positions:[0,0,0,10,1,0,10,0,10,0,0,10],indices:[0,2,1,0,3,2],bounds:[0,0,10,10]}],stats:{tiles:1,triangles:2,vertices:4,maxDelta:1,areaSquareMetres:100,raisedAreaSquareMetres:50}});

test('height follows the actual mesh triangle rather than bilinear interpolation',()=>{
 const sampler=createTerrainSampler(fixture());
 assert.equal(sampler.deltaAt(5,5),0);
 assert.ok(Math.abs(sampler.deltaAt(8,2)-.6)<1e-10);
 assert.equal(sampler.deltaAt(2,8),0);
 assert.equal(sampler.deltaAt(20,20),0);
 assert.equal(sampler.deltaAt(NaN,3),0);
});
test('triangle lookup is stable across negative cell coordinates and releases lookup storage',()=>{
 const data=fixture();for(let i=0;i<data.tiles[0].positions.length;i+=3){data.tiles[0].positions[i]-=64;data.tiles[0].positions[i+2]-=64;}data.tiles[0].bounds=[-64,-64,-54,-54];
 const sampler=createTerrainSampler(data);assert.ok(Math.abs(sampler.deltaAt(-56,-62)-.6)<1e-10);assert.ok(sampler.cellCount>0);sampler.dispose();assert.equal(sampler.deltaAt(-56,-62),0);assert.equal(sampler.cellCount,0);
});
