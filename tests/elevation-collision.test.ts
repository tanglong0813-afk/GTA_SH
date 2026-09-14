import test from 'node:test';
import assert from 'node:assert/strict';
import {createElevationCollision} from '../src/city/elevation-collision.ts';
import type {CityData,Point2} from '../src/city/types.ts';
const ring=(a:number,b:number,c:number,d:number):Point2[]=>[[a,b],[c,b],[c,d],[a,d],[a,b]];
const city={meta:{bounds:{minX:-100,maxX:100,minZ:-100,maxZ:100}},buildings:[{rings:[ring(10,10,20,20)],minHeight:8,height:15}],water:[{rings:[ring(-20,-20,0,0),ring(-15,-15,-12,-12)]}],roads:[]} as unknown as CityData;
test('elevated structure blocks only intersecting actor height, including its underside',()=>{
  const c=createElevationCollision(city);
  assert.equal(c.blocked(15,15,.075,null),false);
  assert.equal(c.blocked(15,15,7,'bridge'),true);
  assert.equal(c.blocked(15,15,12,'bridge'),true);
  assert.equal(c.blocked(15,15,15.1,'bridge'),false);
});
test('water requires actual road support; high y alone does not create a bridge',()=>{
  const c=createElevationCollision(city);
  assert.equal(c.blocked(-5,-5,.075,null),true);
  assert.equal(c.blocked(-5,-5,8,null),true);
  assert.equal(c.blocked(-5,-5,8,'bridge'),false);
  assert.equal(c.blocked(-13,-13,.075,null),false);
});
test('bounds and nonfinite positions fail closed at every level',()=>{
  const c=createElevationCollision(city);
  assert.equal(c.blocked(101,0,10,'bridge'),true);
  assert.equal(c.blocked(0,0,NaN,null),true);
  assert.equal(c.blocked(Infinity,0,.075,null),true);
  assert.equal(c.blocked(90,90,.075,null),false);
});

test('an upper bridge underside blocks actors whose bodies do not fit beneath it',()=>{
  const c=createElevationCollision(city,(_x,_z,above)=>above<5?5:null);
  assert.equal(c.blocked(90,90,4,'lower-bridge'),true);
  assert.equal(c.blocked(90,90,3,'lower-bridge'),false);
  assert.equal(c.blocked(90,90,6,'upper-bridge'),false);
});
