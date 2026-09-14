import assert from 'node:assert/strict';
import {startKeyboardRoute} from './elevation-keyboard-driver.mjs';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {createServer as createProbe} from 'node:net';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),output=resolve(root,'artifacts/v09');
await mkdir(output,{recursive:true});
const config=JSON.parse((await readFile(resolve(root,'.local/toolchain.json'),'utf8')).replace(/^\uFEFF/,''));
process.env.PLAYWRIGHT_BROWSERS_PATH=config.playwrightBrowsers;
const {chromium}=await import('playwright');
const probe=createProbe();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=await createServer({root,cacheDir:resolve(root,'.cache/vite-checks'),server:{host:'127.0.0.1',port,strictPort:true}});
let browser;
try{
  await server.listen();browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());else if(m.text().startsWith('Driving '))console.log(m.text());});
  const state=()=>page.evaluate(()=>window.__GTA_SH__.state);
  await page.goto(`http://127.0.0.1:${port}`,{waitUntil:'domcontentloaded',timeout:120000});
  await page.waitForFunction(()=>window.__GTA_SH__?.ready,null,{timeout:120000});
  const initial=await state();assert(initial.elevation.demo);assert.equal(initial.elevation.stats.roads,240);assert(initial.elevation.visual.triangles<160000);
  console.log('Elevation ready:',JSON.stringify(initial.elevation.stats),JSON.stringify(initial.elevation.visual));
  await page.locator('#elevation-focus').click();await page.waitForTimeout(600);
  assert.deepEqual((await state()).vehiclePosition,initial.vehiclePosition);
  await page.screenshot({path:resolve(output,'elevated-road-overview.png'),fullPage:true});
  await page.locator('#mission-start').click();const progress=await page.evaluate(()=>window.__GTA_SH__.exploration.progress);
  await page.locator('#ramp-arrive').click();await page.waitForTimeout(300);
  const arrived=await state(),demo=arrived.elevation.demo;assert.equal(arrived.mode,'drive');assert.equal(arrived.vehiclePosition.surfaceId,null);
  assert(Math.hypot(arrived.x-demo.start.x,arrived.z-demo.start.z)<.01);
  await page.screenshot({path:resolve(output,'elevated-ramp-start.png'),fullPage:true});
  // DOM keyboard events enter the normal controls; no actor state is assigned by the test.
  await page.setViewportSize({width:850,height:640});
  await startKeyboardRoute(page,demo.route);
  const stop=async()=>{await page.evaluate(()=>window.__elevationDriver.stop());await page.keyboard.down('Space');await page.waitForFunction(()=>Math.abs(window.__GTA_SH__.state.speed)<.05,null,{timeout:20000});await page.keyboard.up('Space');};
  let plateauChecked=false,movingDenied=false;const started=Date.now();
  while(Date.now()-started<900000){
    const current=await state(),driver=await page.evaluate(()=>({done:window.__elevationDriver.done,error:window.__elevationDriver.error})),v=current.vehiclePosition;
    if(driver.error){await page.screenshot({path:resolve(output,'elevation-stuck.png'),fullPage:true});throw Error(driver.error);}
    if(driver.done)break;
    if(!movingDenied&&v.speed>2){
      await page.evaluate(()=>window.__elevationDriver.stop());await page.locator('#ramp-arrive').click();assert(Math.hypot((await state()).x-demo.start.x,(await state()).z-demo.start.z)>1);movingDenied=true;
      await page.evaluate(()=>{document.querySelector('#render-canvas').focus();window.__elevationDriver.resume();});
    }
    if(!plateauChecked&&v.y>11.9&&Math.abs(v.pitch)<.005){
      await stop();await page.screenshot({path:resolve(output,'elevated-road-driving.png'),fullPage:true});const parked=await state();
      assert(parked.interaction.canExit,'Bridge has a safe same-level exit');await page.keyboard.press('f');await page.waitForTimeout(200);const foot=await state();
      assert.equal(foot.mode,'walk');assert(Math.abs(foot.walker.y-parked.vehiclePosition.y)<.4);assert(foot.walker.cameraPosition.y>foot.walker.y);
      await page.screenshot({path:resolve(output,'elevated-road-walking.png'),fullPage:true});await page.keyboard.press('f');assert.equal((await state()).mode,'drive');plateauChecked=true;
      await page.evaluate(()=>window.__elevationDriver.resume());
    }
    await page.waitForTimeout(500);
  }
  await stop();const finished=await state(),driven=await page.evaluate(()=>window.__elevationDriver);
  const {along:previousAlong,maxY,minPitch,maxPitch,samples}=driven;
  assert(driven.done,'Completed source route');assert(maxY>11.9&&maxPitch>.04&&minPitch<-.04);assert.equal(finished.vehiclePosition.surfaceId,null);assert.equal(finished.vehiclePosition.y,.075);assert(plateauChecked&&movingDenied);
  await page.screenshot({path:resolve(output,'elevated-ramp-finish.png'),fullPage:true});
  await page.locator('#light-dusk').click();await page.locator('#elevation-focus').click();await page.waitForTimeout(300);await page.screenshot({path:resolve(output,'elevated-road-dusk.png'),fullPage:true});
  const resources=(await state()).render;for(let i=0;i<3;i++){await page.keyboard.press('l');await page.waitForTimeout(100);}assert.deepEqual((await state()).render,resources);
  await page.keyboard.press('c');await page.keyboard.press('r');const reset=await state();assert.equal(reset.vehiclePosition.y,.075);assert.equal(reset.vehiclePosition.surfaceId,null);assert(Math.hypot(reset.vehiclePosition.x-initial.vehiclePosition.x,reset.vehiclePosition.z-initial.vehiclePosition.z)<.01);assert.deepEqual(await page.evaluate(()=>window.__GTA_SH__.exploration.progress),progress);
  await page.locator('#park-arrive').click();assert.equal((await state()).walker.y,.075);assert.equal((await state()).walker.surfaceId,null);
  assert.deepEqual(errors,[]);
  const result={status:'passed',checkedAt:new Date().toISOString(),elevation:initial.elevation.stats,visual:initial.elevation.visual,keyboardDrivenMetres:previousAlong,maxY,minPitch,maxPitch,movingTravelDenied:movingDenied,sameLevelVehicleExit:plateauChecked,groundReset:true,parkReset:true,progressPreserved:true,resources,samples,unexpectedErrors:errors};
  await writeFile(resolve(output,'elevation-verification.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}finally{await browser?.close();await server.close();}
