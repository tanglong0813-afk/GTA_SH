import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {createServer as createProbe} from 'node:net';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),output=resolve(root,'artifacts/v091');await mkdir(output,{recursive:true});
const config=JSON.parse((await readFile(resolve(root,'.local/toolchain.json'),'utf8')).replace(/^\uFEFF/,''));process.env.PLAYWRIGHT_BROWSERS_PATH=config.playwrightBrowsers;
const {chromium}=await import('playwright');
const probe=createProbe();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=await createServer({root,cacheDir:resolve(root,'.cache/vite-shader-checks'),server:{host:'127.0.0.1',port,strictPort:true}});let browser;
const results=[];
try{
 await server.listen();browser=await chromium.launch({headless:true});
 for(const mode of ['html-reproduction','webgl2-fallback','webgl1-fallback']){
  const context=await browser.newContext({viewport:{width:1200,height:850}}),page=await context.newPage(),requests=[],errors=[];
  page.on('request',request=>{if(/\.fx(?:\?|$)/.test(request.url()))requests.push(request.url());});
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&errors.length<24)errors.push(message.text().slice(0,1200));});
  if(mode.startsWith('webgl1'))await page.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:get.call(this,type,...args);};});
  // Simulate a missing runtime entry after the library has already been imported.
  // Babylon's later cached import cannot re-run its registration side effect.
  await page.route(/\/src\/city\/shader-library\.ts(?:\?.*)?$/,async route=>{
   const response=await route.fetch(),source=await response.text();
   const patched=source.replace(/Object\.assign\(includes,\s*bundledIncludes\);/,'$&\n delete shaders.pbrVertexShader; window.__missingShaderInjected=true;');
   assert.notEqual(patched,source,'Fault injection must target the real registration');await route.fulfill({response,body:patched});
  });
  if(mode==='html-reproduction')await page.route(/\/src\/Shaders\/pbr\.vertex\.fx(?:\?.*)?$/,route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><head><title>Shanghai</title></head><body>SPA fallback</body></html>'}));
  console.log('Checking '+mode);
  try{
   await page.goto(`http://127.0.0.1:${port}`,{waitUntil:'domcontentloaded',timeout:120000});
   await page.waitForFunction(()=>window.__GTA_SH__?.state?.graphics.status==='failed'||window.__GTA_SH__?.ready,null,{timeout:120000});
   const state=await page.evaluate(()=>({injected:window.__missingShaderInjected,graphics:window.__GTA_SH__.state.graphics,landmarks:window.__GTA_SH__.state.landmarks.loaded}));
   assert(state.injected);assert(requests.some(url=>url.includes('/pbr.vertex.fx')),'Real Babylon .fx fallback was requested');
   if(mode==='html-reproduction'){
    assert.equal(state.graphics.status,'failed');assert(state.graphics.shaderErrors.some(error=>error.includes('<')&&/syntax error/i.test(error)),'Reproduce the reported HTML/vertex syntax failure');
   }else{
    assert.equal(state.graphics.status,'ready');assert(state.graphics.buildingDraws>0&&state.graphics.objectDraws>0);assert.equal(state.landmarks,4);assert.deepEqual(errors,[]);
    assert.equal(state.graphics.webGLVersion,mode.startsWith('webgl1')?1:2);
    const response=await page.request.get(`http://127.0.0.1:${port}/src/Shaders/pbr.vertex.fx`);assert.equal(response.status(),200);assert.match(response.headers()['content-type'],/text\/plain/);assert((await response.text()).includes('void main'));
    const absent=await page.request.get(`http://127.0.0.1:${port}/src/Shaders/not-a-real-shader.vertex.fx`);assert.equal(absent.status(),404);assert(!/<!doctype|<html/i.test(await absent.text()));
    await page.screenshot({path:resolve(output,`${mode}.png`),fullPage:true});
   }
   const result={mode,...state,requests,errors};results.push(result);console.log(JSON.stringify({mode,graphics:state.graphics,requests}));
   await writeFile(resolve(output,`${mode}.json`),JSON.stringify(result,null,2)+'\n');
  }finally{await context.close();}
 }
 await writeFile(resolve(output,'shader-startup-verification.json'),JSON.stringify({status:'passed',checkedAt:new Date().toISOString(),htmlSyntaxReproduced:true,missingRegistryRecoveredWebGL1:true,missingRegistryRecoveredWebGL2:true,unknownShaderNeverReturnsHtml:true,results},null,2)+'\n');
 console.log('Shader startup reproduction and both repaired renderers passed.');
}finally{await browser?.close();await server.close();}
