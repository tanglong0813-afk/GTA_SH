import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {cityShaderAssets} from '../config/shader-assets.ts';

const sources = {
  'pbr.vertex.fx':'precision highp float;\nvoid main() { gl_Position = vec4(0.0); }',
  'ShadersInclude/bonesDeclaration.fx':'uniform mat4 mBones[4];',
};

async function withServer(kind:'configureServer'|'configurePreviewServer', run:(port:number)=>Promise<void>, base='/') {
  const plugin=cityShaderAssets(sources);
  let middleware;
  // Exercise the actual registered middleware over HTTP, with the SPA fallback behind it.
  plugin[kind]({config:{base},middlewares:{use(handler){middleware=handler;}}});
  assert.equal(typeof middleware,'function');
  const server=http.createServer((request,response)=>middleware(request,response,()=>{
    response.setHeader('Content-Type','text/html');response.end('<!doctype html><html>city</html>');
  }));
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {await run(server.address().port);} finally {await new Promise<void>(resolve=>server.close(()=>resolve()));}
}

async function request(port:number,path:string,method='GET') {
  return await new Promise<{status:number,headers:http.IncomingHttpHeaders,body:string}>((resolve,reject)=>{
    const req=http.request({hostname:'127.0.0.1',port,path,method},response=>{
      let body='';response.setEncoding('utf8');response.on('data',chunk=>body+=chunk);
      response.on('end',()=>resolve({status:response.statusCode!,headers:response.headers,body}));
    });req.on('error',reject);req.end();
  });
}

for (const kind of ['configureServer','configurePreviewServer'] as const) {
  test(`${kind} serves GLSL before SPA fallback, including shader includes and cache-busting queries`,()=>withServer(kind,async port=>{
    const shader=await request(port,'/src/Shaders/pbr.vertex.fx?t=123');
    assert.equal(shader.status,200);assert.match(shader.headers['content-type']!,/^text\/plain/);
    assert.match(shader.headers['cache-control']!,/no-cache/);assert.equal(shader.body,sources['pbr.vertex.fx']);
    const include=await request(port,'/src/Shaders/ShadersInclude/bonesDeclaration.fx');
    assert.equal(include.status,200);assert.equal(include.body,'uniform mat4 mBones[4];');
  }));
  test(`${kind} never returns HTML for missing, unsupported WGSL, or escaping shader paths`,()=>withServer(kind,async port=>{
    for (const path of ['/src/Shaders/unknown.vertex.fx','/src/ShadersWGSL/pbr.vertex.fx',
      '/src/Shaders/../pbr.vertex.fx','/src/Shaders/%2e%2e/pbr.vertex.fx',
      '/src/Shaders/ShadersInclude%5c..%5cpbr.vertex.fx','/src/Shaders/%GG.fx']) {
      const result=await request(port,path);
      assert.equal(result.status,404,path);assert.match(result.headers['content-type']!,/^text\/plain/);
      assert.doesNotMatch(result.body,/<html|<!doctype/i);
    }
    const ordinary=await request(port,'/explore');assert.equal(ordinary.status,200);assert.match(ordinary.body,/<html>/);
  }));
}

test('base-prefixed and root shader URLs both work; HEAD has no shader body',()=>withServer('configureServer',async port=>{
  for (const path of ['/gta/src/Shaders/pbr.vertex.fx','/src/Shaders/pbr.vertex.fx']) {
    const result=await request(port,path);assert.equal(result.status,200);assert.equal(result.body,sources['pbr.vertex.fx']);
  }
  const head=await request(port,'/gta/src/Shaders/pbr.vertex.fx','HEAD');assert.equal(head.status,200);assert.equal(head.body,'');
},'/gta/'));

test('build publishes exact GLSL and Babylon license as static files',async()=>{
  const plugin=cityShaderAssets(sources);const emitted=[];
  await plugin.generateBundle.call({emitFile(asset){emitted.push(asset);}}, {}, {});
  for(const [key,source] of Object.entries(sources)){
    const asset=emitted.find(item=>item.fileName===`src/Shaders/${key}`);
    assert.equal(asset?.type,'asset');assert.equal(asset?.source,source);
  }
  const license=emitted.find(item=>item.fileName==='src/Shaders/BABYLON-LICENSE.md');
  assert.match(String(license?.source),/Apache License/);
});
