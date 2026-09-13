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
  console.log('Starting local city preview...');
  await server.listen();const address=server.httpServer.address();if(!address||typeof address==='string')throw Error('No server port');
  console.log('Launching Chromium...');
  browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  console.log('Opening city page...');
  const response=await page.goto(`http://127.0.0.1:${address.port}`,{waitUntil:'domcontentloaded',timeout:60000});assert.equal(response.status(),200);
  console.log('Waiting for city geometry and WebGL...');
  await page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});
  await page.locator('#loading-cover').waitFor({state:'hidden',timeout:15000});
  await page.locator('#light-day').click();await page.waitForTimeout(400);
  const baseline=await page.evaluate(()=>({state:window.__GTA_SH__.state,counts:window.__GTA_SH__.counts,source:window.__GTA_SH__.source,spawn:window.__GTA_SH__.spawn}));
  console.log('City ready:',JSON.stringify(baseline.counts));
  assert(baseline.counts.roads>0&&baseline.counts.buildings>0&&baseline.counts.water>0);
  assert.match(baseline.source.sha256,/^[a-f0-9]{64}$/i);assert.equal(baseline.state.mode,'observe');
  console.log('Landmarks:',JSON.stringify(baseline.state.landmarks));
  assert.equal(baseline.state.landmarks.loaded,4);assert.equal(baseline.state.landmarks.replacedWhiteboxes,82);
  assert(baseline.state.streets.markedRoads>0&&baseline.state.streets.visibleLamps<=96);
  const manifest=JSON.parse(await readFile(resolve(root,'public/landmarks/manifest.json'),'utf8'));
  for(const bounds of baseline.state.landmarks.bounds){const model=manifest.models.find(m=>m.id===bounds.id);assert(Math.abs(bounds.min[1])<.25);assert(Math.abs(bounds.max[1]-model.heightMetres)<.5);}
  await page.waitForTimeout(500);
  await page.screenshot({path:resolve(output,'shanghai-skyline-day.png'),fullPage:true});
  await page.locator('#lighting-button').click();assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.lighting),'dusk');await page.waitForTimeout(500);
  await page.screenshot({path:resolve(output,'shanghai-skyline-dusk.png'),fullPage:true});
  const resourcesBefore=await page.evaluate(()=>window.__GTA_SH__.state.render);
  for(let i=0;i<6;i++){await page.keyboard.press('l');await page.waitForTimeout(80);}
  const resourcesAfter=await page.evaluate(()=>window.__GTA_SH__.state.render);assert.equal(resourcesAfter.lights,2);assert.equal(resourcesAfter.materials,resourcesBefore.materials);assert.equal(resourcesAfter.meshes,resourcesBefore.meshes);
  await page.locator('#light-day').click();assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.lighting),'day');
  await page.getByRole('button',{name:'开始驾驶',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'drive');
  await page.keyboard.down('w');
  try{await page.waitForFunction(()=>{const s=window.__GTA_SH__.state,p=window.__GTA_SH__.spawn;return Math.hypot(s.x-p.x,s.z-p.z)>.8;},null,{timeout:20000});}
  finally{await page.keyboard.up('w');}
  const moved=await page.evaluate(()=>window.__GTA_SH__.state);
  const distance=Math.hypot(moved.x-baseline.spawn.x,moved.z-baseline.spawn.z);
  assert(distance>.5,`Vehicle did not move from safe spawn: ${distance}m`);
  await page.keyboard.down('Space');await page.waitForTimeout(1000);await page.keyboard.up('Space');
  const braked=await page.evaluate(()=>window.__GTA_SH__.state);assert(Math.abs(braked.speed)<Math.abs(moved.speed)+.01);
  await page.screenshot({path:resolve(output,'shanghai-driving-day.png'),fullPage:true});
  await page.locator('#lighting-button').click();await page.waitForTimeout(300);await page.screenshot({path:resolve(output,'shanghai-driving-dusk.png'),fullPage:true});
  await page.keyboard.down('w');try{await page.waitForFunction(()=>Math.abs(window.__GTA_SH__.state.speed)>.1,null,{timeout:15000});}finally{await page.keyboard.up('w');}
  await page.keyboard.press('r');await page.waitForTimeout(200);
  const reset=await page.evaluate(()=>window.__GTA_SH__.state);assert(Math.hypot(reset.x-baseline.spawn.x,reset.z-baseline.spawn.z)<.01);assert.equal(reset.speed,0);
  await page.keyboard.press('c');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'observe');
  const places=page.locator('#places .place-button');const placeCount=await places.count();
  if(placeCount){await places.first().click();assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'observe');await page.waitForTimeout(250);await page.screenshot({path:resolve(output,'oriental-pearl-dusk.png'),fullPage:true});await page.locator('#light-day').click();await page.waitForTimeout(250);await page.screenshot({path:resolve(output,'oriental-pearl-day.png'),fullPage:true});}
  await page.locator('#place-search').fill('路');await page.locator('#search-results').waitFor({state:'visible'});
  const queryMatches=await page.locator('#search-results .place-button').count();assert(queryMatches>0,'OSM road-name search should return results');
  await page.locator('#search-results .place-button').first().click();
  await page.locator('#details-button').click();assert(await page.locator('#data-dialog').isVisible());assert.match(await page.locator('#source-details').innerText(),/OSM|OpenStreetMap/);
  await page.locator('#close-dialog').click();
  const beforeResize=await page.locator('#render-canvas').boundingBox();await page.setViewportSize({width:1100,height:780});await page.waitForTimeout(250);
  const afterResize=await page.locator('#render-canvas').boundingBox();assert(afterResize.width>0&&afterResize.width!==beforeResize.width);
  assert.deepEqual(errors,[]);
  console.log('Checking safe vehicle exit and walking...');
  assert(Math.abs(baseline.state.character.height-1.75)<.02);
  await page.getByRole('button',{name:'开始驾驶',exact:true}).click();
  await page.keyboard.down('w');await page.waitForFunction(()=>window.__GTA_SH__.state.speed>1.2,null,{timeout:10000});
  await page.keyboard.press('f');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'drive','Cannot exit a moving car');
  await page.keyboard.up('w');await page.keyboard.down('Space');await page.waitForFunction(()=>Math.abs(window.__GTA_SH__.state.speed)<.05,null,{timeout:10000});await page.keyboard.up('Space');
  await page.keyboard.press('f');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'walk');
  const outside=await page.evaluate(()=>window.__GTA_SH__.state);assert(outside.character.visible);assert(outside.interaction.vehicleDistance>1);
  assert(Object.values(outside.walker.cameraPosition).every(Number.isFinite),'Walking camera must have finite world coordinates after exiting');
  const parked={...outside.vehiclePosition};
  await page.keyboard.down('w');await page.waitForTimeout(700);const walked=await page.evaluate(()=>window.__GTA_SH__.state);await page.keyboard.up('w');assert(walked.speed>1&&walked.speed<=2.21);
  await page.keyboard.down('Shift');await page.keyboard.down('w');await page.waitForFunction(()=>window.__GTA_SH__.state.interaction.vehicleDistance>5,null,{timeout:15000});const ran=await page.evaluate(()=>window.__GTA_SH__.state);await page.keyboard.up('w');await page.keyboard.up('Shift');assert(ran.speed>3.8&&ran.speed<=4.51);
  assert.deepEqual(ran.vehiclePosition,parked,'Walking must not move the parked car');
  await page.keyboard.press('f');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'walk','Distant entry must be denied');
  await page.getByRole('button',{name:'开始驾驶',exact:true}).click();assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'walk','The driving button must not remotely enter the car');
  const away=await page.evaluate(()=>window.__GTA_SH__.state);await page.keyboard.press('c');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'observe');
  await page.locator('#places .place-button').first().click();const observing=await page.evaluate(()=>window.__GTA_SH__.state);assert(Math.hypot(observing.x-away.x,observing.z-away.z)<.001,'Map focus does not teleport the walker');
  await page.getByRole('button',{name:'下车步行',exact:true}).first().click();assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'walk');
  await page.screenshot({path:resolve(output,'walking-character-day.png'),fullPage:true});
  await page.keyboard.press('r');await page.keyboard.press('f');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'drive');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.character.visible),false);
  await page.keyboard.press('f');assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.mode),'walk');
  console.log('Checking actual walking to the first exploration point...');
  await page.locator('#mission-start').click();
  const activity=await page.evaluate(()=>window.__GTA_SH__.exploration);assert(activity.plan&&activity.plan.stops.length===3);assert(activity.progress.started);assert.equal(activity.progress.completed.length,0);
  await page.keyboard.press('e');assert.equal(await page.evaluate(()=>window.__GTA_SH__.exploration.progress.completed.length),0,'Cannot record a distant point');
  // The first point is across the parked car. Walk past its nose before crossing.
  await page.keyboard.down('Shift');await page.keyboard.down('w');
  try{await page.waitForFunction(()=>{const s=window.__GTA_SH__.state,v=s.vehiclePosition;return (s.x-v.x)*Math.sin(v.yaw)+(s.z-v.z)*Math.cos(v.yaw)>4;},null,{timeout:20000});}
  finally{await page.keyboard.up('w');await page.keyboard.up('Shift');}
  const target=activity.next;const held=new Set();const deadline=Date.now()+60000;let reached=false;
  try{
    while(Date.now()<deadline){
      const actor=await page.evaluate(()=>window.__GTA_SH__.state);const dx=target.x-actor.x,dz=target.z-actor.z,d=Math.hypot(dx,dz);
      if(d<target.radius-1){reached=true;break;}
      const yaw=actor.walker.cameraYaw;const forward=dx*Math.sin(yaw)+dz*Math.cos(yaw),right=dx*Math.cos(yaw)-dz*Math.sin(yaw);
      const wanted=new Set(['Shift']);if(Math.abs(forward)>d*.22)wanted.add(forward>0?'w':'s');if(Math.abs(right)>d*.22)wanted.add(right>0?'d':'a');
      for(const key of held)if(!wanted.has(key)){await page.keyboard.up(key);held.delete(key);}
      for(const key of wanted)if(!held.has(key)){await page.keyboard.down(key);held.add(key);}
      await page.waitForTimeout(350);
    }
  }finally{for(const key of held)await page.keyboard.up(key);}
  if(!reached){console.log('Walking failure state:',JSON.stringify(await page.evaluate(()=>window.__GTA_SH__.state)),'Target:',JSON.stringify(target));await page.screenshot({path:resolve(output,'walking-route-failure.png'),fullPage:true});}
  assert(reached,'Could not physically walk to the first safe exploration point');
  await page.keyboard.press('c');await page.keyboard.press('e');assert.equal(await page.evaluate(()=>window.__GTA_SH__.exploration.progress.completed.length),0,'Observation mode cannot record a nearby point');
  await page.keyboard.press('c');await page.locator('#toast').waitFor({state:'hidden'});await page.screenshot({path:resolve(output,'exploration-first-point.png'),fullPage:true});
  await page.keyboard.press('e');await page.waitForTimeout(200);assert.equal(await page.evaluate(()=>window.__GTA_SH__.exploration.progress.completed.length),1);
  const completedBeforeReload=await page.evaluate(()=>window.__GTA_SH__.exploration.progress);
  await page.locator('#lighting-button').click();await page.setViewportSize({width:1440,height:1000});
  const beforeOrbit=await page.evaluate(()=>window.__GTA_SH__.state);
  await page.mouse.move(1200,350);await page.mouse.down();await page.mouse.move(700,350,{steps:20});await page.mouse.up();
  const afterOrbit=await page.evaluate(()=>window.__GTA_SH__.state);assert(Math.abs(afterOrbit.walker.cameraYaw-beforeOrbit.walker.cameraYaw-2)<.01,'Dragging rotates walking view');assert.equal(afterOrbit.x,beforeOrbit.x);assert.equal(afterOrbit.z,beforeOrbit.z);
  assert(Object.values(afterOrbit.walker.cameraPosition).every(Number.isFinite),'Walking camera must stay finite after movement, observation and dragging');
  await page.locator('#toast').waitFor({state:'hidden'});await page.waitForTimeout(500);await page.screenshot({path:resolve(output,'walking-exploration-dusk.png'),fullPage:true});
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});
  const restored=await page.evaluate(()=>window.__GTA_SH__.exploration.progress);assert.deepEqual(restored,completedBeforeReload,'Exploration progress must survive reload');
  assert.deepEqual(errors,[]);
  console.log('Checking individual landmark fallback...');
  const pearl=manifest.models.find(model=>model.id==='oriental-pearl');
  await page.route('**/oriental-pearl.glb',route=>route.fulfill({status:200,contentType:'model/gltf-binary',body:Buffer.alloc(pearl.bytes)}));
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});
  const fallback=await page.evaluate(()=>window.__GTA_SH__.state.landmarks);assert.equal(fallback.loaded,3);assert(fallback.failed.includes('oriental-pearl'));assert.equal(fallback.replacedWhiteboxes,82-pearl.baseBuildingIds.length);
  await page.unroute('**/oriental-pearl.glb');assert.deepEqual(errors,[]);
  console.log('Checking failed-load recovery...');
  const malformed=JSON.parse(await readFile(resolve(root,'public/city/shanghai.json'),'utf8'));delete malformed.meta.heightSources;
  await page.route('**/city/shanghai.json',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(malformed)}));
  await page.reload({waitUntil:'domcontentloaded'});await page.locator('#loading-cover.failed').waitFor({state:'visible',timeout:30000});await page.waitForTimeout(500);
  assert(await page.locator('#retry-button').isVisible(),'Failed-load retry must stay visible across HUD ticks');
  assert(errors.length>0&&errors.every(message=>message.includes('高度来源')),'Only the deliberately malformed data should produce a validation error');errors.length=0;
  await page.unroute('**/city/shanghai.json');await page.locator('#retry-button').click();await page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>window.__GTA_SH__.state.landmarks.loaded),4);
  console.log('Checking blocked-save fallback...');
  await page.evaluate(()=>localStorage.removeItem(window.__GTA_SH__.exploration.storageKey));
  await page.addInitScript(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='gta-shanghai-exploration-v1')throw new DOMException('Test blocked storage','QuotaExceededError');return original.call(this,key,value);};});
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});await page.locator('#mission-start').click();
  assert(await page.evaluate(()=>window.__GTA_SH__.exploration.progress.started));assert.equal(await page.evaluate(()=>window.__GTA_SH__.exploration.storageAvailable),false);assert.match(await page.locator('#mission-save').innerText(),/本次页面/);assert.deepEqual(errors,[]);
  const result={status:'passed',version:'0.7.0',checkedAt:new Date().toISOString(),counts:baseline.counts,source:baseline.source,spawn:baseline.spawn,landmarks:baseline.state.landmarks,streets:baseline.state.streets,vehicle:baseline.state.vehicle,character:baseline.state.character,exploration:{plan:activity.plan,persistedProgress:restored,blockedSaveHandled:true},walking:{walkSpeed:walked.speed,runSpeed:ran.speed,parkedVehicleUnchanged:true,firstPointReachedByKeyboard:true},stableResources:resourcesAfter,drivingDistanceMetres:distance,landmarkButtons:placeCount,roadSearchResults:queryMatches,checks:['real OSM city and four landmarks','day/dusk resource stability','drive/observe controls','moving exit denied','safe F exit and nearby entry','distant F and button entry denied','camera-relative walk and run','parked car stays stationary','observer focus does not teleport walker','first exploration point reached by real keyboard movement','observer and distant mission completion denied','progress survives reload','blocked localStorage degrades without crash','search/resize and load error recovery','no unexpected browser errors'],limitations:['Original procedural character and planar movement; no crowds, surveyed terrain, or full body physics benchmark.']};
  await writeFile(resolve(output,'browser-verification.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}finally{await browser?.close();await server.close();}
