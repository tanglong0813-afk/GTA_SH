import test from 'node:test';
import assert from 'node:assert/strict';
import {ShaderStore} from '@babylonjs/core/Engines/shaderStore.js';
import {CITY_SHADER_SOURCES,registerCityShaders} from '../src/city/shader-library.ts';

test('every city material and environment shader ships actual GLSL for fallback requests',()=>{
 for(const name of ['pbr','default','background','shadowMap','layer','hdrFiltering'])for(const stage of ['vertex','fragment']){
  const source=CITY_SHADER_SOURCES[`${name}.${stage}.fx`];assert(source?.includes('void main'),`${name}.${stage}`);assert(!/^\s*</.test(source));
 }
 assert(Object.keys(CITY_SHADER_SOURCES).some(path=>path.startsWith('ShadersInclude/')));
});
test('registration repairs a missing or HTML-corrupted store from the bundled sources',()=>{
 const shaders:Record<string,string>={pbrVertexShader:'<!doctype html>'},includes:Record<string,string>={};
 registerCityShaders(shaders,includes);
 assert(shaders.pbrVertexShader.includes('void main'));assert.equal(shaders.pbrVertexShader,CITY_SHADER_SOURCES['pbr.vertex.fx']);
 assert(includes.helperFunctions?.length>0);assert.equal(includes.helperFunctions,CITY_SHADER_SOURCES['ShadersInclude/helperFunctions.fx']);
});
test('default registration restores the actual shared Babylon store',()=>{
 const previous=ShaderStore.ShadersStore.layerVertexShader;
 try{delete ShaderStore.ShadersStore.layerVertexShader;registerCityShaders();assert.equal(ShaderStore.ShadersStore.layerVertexShader,CITY_SHADER_SOURCES['layer.vertex.fx']);assert(ShaderStore.ShadersStore.layerVertexShader?.length>0);}
 finally{if(previous===undefined)delete ShaderStore.ShadersStore.layerVertexShader;else ShaderStore.ShadersStore.layerVertexShader=previous;}
});
