import test from 'node:test';
import assert from 'node:assert/strict';
import {createShoreDistanceField,shoreDistanceAt} from '../src/city/water-shore.ts';
import type {CityArea,Point2} from '../src/city/types.ts';
const square=(a:number,b:number,c:number,d:number):Point2[]=>[[a,b],[c,b],[c,d],[a,d],[a,b]];
const area=(rings:Point2[][]):CityArea=>({id:'water',name:'',rings,triangles:[]});
test('shore distance preserves islands and clamps deep water without mutating source rings',()=>{
 const source=[area([square(0,0,600,600),square(250,250,350,350)])],old=structuredClone(source);
 const field=createShoreDistanceField(source,256);
 assert(shoreDistanceAt(field,2,100)<6);assert(shoreDistanceAt(field,245,300)<9);
 assert(shoreDistanceAt(field,120,120)>110);assert(shoreDistanceAt(field,500,500)>95);
 assert.deepEqual(source,old);assert.equal(field.pixels.length,256*256*4);
 assert(field.pixels.every(Number.isFinite));
});
test('empty and invalid shore input produces a finite bounded fallback',()=>{
 const empty=createShoreDistanceField([],32);assert.equal(shoreDistanceAt(empty,0,0),120);
 assert.equal(empty.ready,false);assert.deepEqual(empty.extent,[0,0,1,1]);
 assert.throws(()=>createShoreDistanceField([],4096),/resolution/);
 assert.throws(()=>createShoreDistanceField([area([[[NaN,0],[1,0],[0,1]]])],32),/finite/);
});
