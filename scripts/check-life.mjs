import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {createServer as createPortProbe} from 'node:net';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const tools=JSON.parse((await readFile(resolve(root,'.local/toolchain.json'),'utf8')).replace(/^\uFEFF/,''));
process.env.PLAYWRIGHT_BROWSERS_PATH=tools.playwrightBrowsers;
const {chromium}=await import('playwright');
const output=resolve(root,'artifacts/v07');await mkdir(output,{recursive:true});
const probe=createPortProbe();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const testPort=probe.address().port;await new Promise(resolve=>probe.close(resolve));
const server=await createServer({root,cacheDir:resolve(root,'.cache/vite-checks'),server:{host:'127.0.0.1',port:testPort,strictPort:true},clearScreen:false});
let browser;
try{
  await server.listen();const address=server.httpServer.address();
  browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const ready=()=>page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});
  console.log('Loading v0.7 walkways and city life at isolated port',address.port);
  page.on('requestfailed',request=>console.log('Request failure:',request.url(),request.failure()?.errorText));
  await page.goto(`http://127.0.0.1:${address.port}`,{waitUntil:'domcontentloaded',timeout:120000});await ready();
  await page.locator('#light-day').click();
  const initial=await page.evaluate(()=>window.__GTA_SH__.state);
  console.log('Walkway layer:',JSON.stringify(initial.walkways));console.log('People:',JSON.stringify(initial.pedestrians));
  assert(initial.walkways.available,initial.walkways.error??'Walkways missing');assert(initial.walkways.stats.paths>0);assert(initial.walkways.stats.pavingTriangles>0);
  assert(initial.pedestrians.total>0&&initial.pedestrians.total<=8);
  await page.locator('#promenade-focus').click();await page.waitForTimeout(600);
  const near=await page.evaluate(()=>window.__GTA_SH__.state);assert.equal(near.mode,'observe');assert.equal(near.x,initial.x);assert.equal(near.z,initial.z);
  assert(near.pedestrians.visible>0);assert(near.walkways.stats.visibleTrees>0&&near.walkways.stats.visibleTrees<=64);assert(near.walkways.stats.visibleBenches>0&&near.walkways.stats.visibleBenches<=40);
  await page.waitForFunction(before=>window.__GTA_SH__.state.pedestrians.positions.some(p=>{const b=before.find(a=>a.id===p.id);return b&&Math.hypot(p.x-b.x,p.z-b.z)>.3;}),near.pedestrians.positions,{timeout:15000});
  await page.screenshot({path:resolve(output,'bund-walkways-day.png'),fullPage:true});
  console.log('Checking pedestrian pause and stable render resources...');
  await page.locator('#city-life').click();const paused=await page.evaluate(()=>window.__GTA_SH__.state);assert.equal(paused.pedestrians.enabled,false);assert.equal(paused.pedestrians.visible,0);
  await page.waitForTimeout(700);assert.deepEqual(await page.evaluate(()=>window.__GTA_SH__.state.pedestrians.positions),paused.pedestrians.positions);
  for(let i=0;i<6;i++){await page.locator('#city-life').click();await page.waitForTimeout(100);}
  const toggled=await page.evaluate(()=>window.__GTA_SH__.state);assert.deepEqual(toggled.render,paused.render);assert.equal(toggled.pedestrians.total,initial.pedestrians.total);
  await page.locator('#city-life').click();await page.locator('#light-dusk').click();await page.waitForTimeout(700);
  await page.screenshot({path:resolve(output,'bund-walkways-dusk.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('Walking to the actual mapped promenade...');
  await page.locator('#city-life').click();await page.keyboard.press('f');
  assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'walk');
  await page.keyboard.down('Shift');await page.keyboard.down('w');
  try{await page.waitForFunction(()=>{const s=window.__GTA_SH__.state,v=s.vehiclePosition;return (s.x-v.x)*Math.sin(v.yaw)+(s.z-v.z)*Math.cos(v.yaw)>4;},null,{timeout:20000});}
  finally{await page.keyboard.up('w');await page.keyboard.up('Shift');}
  const target=initial.walkways.focus,held=new Set();let reached=false;const deadline=Date.now()+90000;
  try{while(Date.now()<deadline){
    const actor=await page.evaluate(()=>window.__GTA_SH__.state),dx=target.x-actor.x,dz=target.z-actor.z,d=Math.hypot(dx,dz);
    if(d<2){reached=true;break;}const yaw=actor.walker.cameraYaw,forward=dx*Math.sin(yaw)+dz*Math.cos(yaw),right=dx*Math.cos(yaw)-dz*Math.sin(yaw);
    const wanted=new Set(['Shift']);if(Math.abs(forward)>d*.22)wanted.add(forward>0?'w':'s');if(Math.abs(right)>d*.22)wanted.add(right>0?'d':'a');
    for(const key of held)if(!wanted.has(key)){await page.keyboard.up(key);held.delete(key);}for(const key of wanted)if(!held.has(key)){await page.keyboard.down(key);held.add(key);}await page.waitForTimeout(300);
  }}finally{for(const key of held)await page.keyboard.up(key);}
  if(!reached){console.log('Route failure:',JSON.stringify(await page.evaluate(()=>window.__GTA_SH__.state)));await page.screenshot({path:resolve(output,'promenade-walk-failure.png'),fullPage:true});}
  assert(reached,'Player must reach promenade using keyboard, without teleport');
  await page.locator('#city-life').click();await page.locator('#light-day').click();await page.waitForTimeout(700);
  const arrival=await page.evaluate(()=>window.__GTA_SH__.state);assert(Object.values(arrival.walker.cameraPosition).every(Number.isFinite));
  await page.screenshot({path:resolve(output,'walking-promenade-day.png'),fullPage:true});
  console.log('Checking optional walkway failure and recovery...');
  const invalid=JSON.parse(await readFile(resolve(root,'public/city/walkways.json'),'utf8'));invalid.meta.citySourceSha256='0'.repeat(64);
  await page.route('**/city/walkways.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(invalid)}));
  await page.reload({waitUntil:'domcontentloaded'});await ready();const fallback=await page.evaluate(()=>window.__GTA_SH__.state);
  assert.equal(fallback.walkways.available,false);assert.equal(fallback.pedestrians.total,0);assert.equal(fallback.landmarks.loaded,4);assert(await page.locator('#promenade-focus').isDisabled());assert.deepEqual(errors,[]);
  await page.unroute('**/city/walkways.json');await page.reload({waitUntil:'domcontentloaded'});await ready();assert(await page.evaluate(()=>window.__GTA_SH__.state.walkways.available));assert.deepEqual(errors,[]);
  const report={status:'passed',version:'0.7.0',checkedAt:new Date().toISOString(),walkways:near.walkways,pedestrians:{total:initial.pedestrians.total,visibleNearBund:near.pedestrians.visible,moved:true,pausedWithoutChangingPosition:true,resourcesStable:true},realWalking:{reached:true,arrival:{x:arrival.x,z:arrival.z},target},optionalLayerFailureHandled:true,unexpectedErrors:errors};
  await writeFile(resolve(output,'life-verification.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{await browser?.close();await server.close();}
