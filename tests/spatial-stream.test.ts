import test from 'node:test';
import assert from 'node:assert/strict';
import {createSpatialStream} from '../src/city/spatial-stream.ts';
const tile=(id:string,x:number,z=0)=>({id,x,z,bytes:100});
const turn=()=>new Promise(r=>setTimeout(r,0));
function asset(){return{visible:true,disposed:0,setEnabled(value:boolean){this.visible=value;},dispose(){this.disposed++;}};}

test('loads visible and prefetched tiles sequentially and retains a wider unload margin',async()=>{
 const calls:string[]=[],assets=new Map<string,ReturnType<typeof asset>>();let active=0,peak=0;
 const stream=createSpatialStream([tile('near',0),tile('prefetch',900),tile('far',2000)],async t=>{active++;peak=Math.max(peak,active);calls.push(t.id);await turn();active--;const a=asset();assets.set(t.id,a);return a;});
 stream.update({x:0,z:0});await stream.whenIdle();assert.deepEqual(calls,['near','prefetch']);assert.equal(peak,1);assert.equal(stream.stats.visible,1);assert.equal(assets.get('prefetch')!.visible,false);
 stream.update({x:900,z:0});await stream.whenIdle();assert.equal(assets.get('near')!.disposed,0);assert.equal(assets.get('near')!.visible,false);assert.equal(assets.get('prefetch')!.visible,true);
 stream.update({x:2100,z:0});await stream.whenIdle();assert.equal(assets.get('near')!.disposed,1);assert.equal(stream.stats.residentBytes,200);stream.dispose();
});
test('a cancelled late decode is disposed and cannot reappear after the focus moves',async()=>{
 let finish!:(value:ReturnType<typeof asset>)=>void;let signal!:AbortSignal;
 const stream=createSpatialStream([tile('a',0)],async(_tile,s)=>{signal=s;return new Promise(r=>{finish=r;});});
 stream.update({x:0,z:0});await turn();stream.update({x:3000,z:0});assert.equal(signal.aborted,true);const late=asset();finish(late);await stream.whenIdle();assert.equal(late.disposed,1);assert.equal(stream.stats.resident,0);assert.equal(stream.stats.discarded,1);stream.dispose();
});
test('failed tile stops retrying each frame and can explicitly retry while base city remains available',async()=>{
 let calls=0;const stream=createSpatialStream([tile('a',0)],async()=>{if(++calls===1)throw Error('bad hash');return asset();});
 stream.update({x:0,z:0});await stream.whenIdle();for(let i=0;i<10;i++)stream.update({x:0,z:0});await stream.whenIdle();assert.equal(calls,1);assert.equal(stream.stats.failed,1);
 stream.retryFailures();await stream.whenIdle();assert.equal(calls,2);assert.equal(stream.stats.failed,0);assert.equal(stream.stats.visible,1);stream.dispose();
});
test('disposing with a load in flight releases late resources once and resolves idle waiters',async()=>{
 let finish!:(value:ReturnType<typeof asset>)=>void,removed=0;
 const stream=createSpatialStream([tile('a',0)],async()=>new Promise(r=>{finish=r;}),{onRemoved:()=>removed++});
 stream.update({x:0,z:0});await turn();const idle=stream.whenIdle();stream.dispose();stream.dispose();const late=asset();finish(late);await idle;assert.equal(late.disposed,1);assert.equal(stream.stats.resident,0);assert.equal(removed,0);
});
test('resident cap evicts distant nonvisible tiles and preserves current visible content',async()=>{
 const disposed:string[]=[];const stream=createSpatialStream([tile('a',0),tile('b',1000),tile('c',2000)],async t=>({setEnabled(){},dispose(){disposed.push(t.id);}}),{showRadius:400,prefetchRadius:1050,unloadRadius:3000,maxResident:2});
 stream.update({x:0,z:0});await stream.whenIdle();stream.update({x:1200,z:0});await stream.whenIdle();assert.equal(stream.stats.resident,2);assert.equal(stream.entries.get('b')?.visible,true);assert.deepEqual(disposed,['a']);stream.dispose();
});
test('invalid focus cannot flush a healthy stream and disabled detail pauses new work',async()=>{
 let calls=0;const stream=createSpatialStream([tile('a',0),tile('b',2500)],async()=>{calls++;return asset();});
 stream.update({x:0,z:0});await stream.whenIdle();stream.update({x:NaN,z:0});assert.equal(stream.stats.visible,1);
 stream.update({x:2500,z:0},false);await stream.whenIdle();assert.equal(calls,1);assert.equal(stream.stats.visible,0);stream.update({x:2500,z:0});await stream.whenIdle();assert.equal(calls,2);stream.dispose();
});
