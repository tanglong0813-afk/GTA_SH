import {readFile} from 'node:fs/promises';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Plugin} from 'vite';
import {CITY_SHADER_SOURCES} from '../src/city/shader-library.ts';

function assetKey(key:string):boolean {
  return key.endsWith('.fx') && key.split('/').every(part=>
    part!=='.' && part!=='..' && /^[A-Za-z0-9_.-]+$/.test(part));
}

function shaderMiddleware(sources:Readonly<Record<string,string>>,base:string) {
  const prefix=base.startsWith('/')?`${base.replace(/\/$/,'')}/`:'/';
  const roots=[...new Set(['/src/Shaders','/src/ShadersWGSL',`${prefix}src/Shaders`,`${prefix}src/ShadersWGSL`])];
  const namespace=(path:string)=>roots.find(root=>path===root || path.startsWith(`${root}/`));
  return (request:IncomingMessage,response:ServerResponse,next:()=>void):void=>{
    // Do not use URL here: URL normalizes ../ before we can reject it.
    const raw=(request.url??'').split(/[?#]/,1)[0];
    let path=raw;
    try {path=decodeURIComponent(raw);} catch {
      if(!namespace(raw)){next();return;}
    }
    const root=namespace(path)??namespace(raw);
    if(!root){next();return;}
    const key=path.slice(root.length+1);
    const source=!root.endsWith('WGSL') && assetKey(key) && Object.hasOwn(sources,key)?sources[key]:undefined;
    response.setHeader('Content-Type','text/plain; charset=utf-8');
    response.setHeader('Cache-Control','no-cache');
    response.setHeader('X-Content-Type-Options','nosniff');
    if(request.method!=='GET' && request.method!=='HEAD'){
      response.statusCode=405;response.setHeader('Allow','GET, HEAD');response.end('Method not allowed');return;
    }
    response.statusCode=source===undefined?404:200;
    response.end(request.method==='HEAD'?undefined:(source??'Shader source not found'));
  };
}

/** Keep Babylon's optional .fx fetches out of Vite's HTML history fallback. */
export function cityShaderAssets(sources:Readonly<Record<string,string>>=CITY_SHADER_SOURCES):Plugin {
  return {
    name:'gta-sh-city-shader-assets',
    configureServer(server){server.middlewares.use(shaderMiddleware(sources,server.config.base));},
    configurePreviewServer(server){server.middlewares.use(shaderMiddleware(sources,server.config.base));},
    async generateBundle(){
      for(const [key,source] of Object.entries(sources)){
        if(!assetKey(key))throw new Error(`Invalid city shader asset key: ${key}`);
        this.emitFile({type:'asset',fileName:`src/Shaders/${key}`,source});
      }
      // These GLSL files come from the installed, pinned Babylon package.
      try {
        const source=await readFile(new URL('./license.md',import.meta.resolve('@babylonjs/core/package.json')),'utf8');
        this.emitFile({type:'asset',fileName:'src/Shaders/BABYLON-LICENSE.md',source});
      } catch(error){
        this.warn(`Could not copy the Babylon shader license: ${String(error)}`);
      }
    },
  };
}
