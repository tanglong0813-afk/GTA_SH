import {ShaderStore} from '@babylonjs/core/Engines/shaderStore.js';
import {pbrVertexShader} from '@babylonjs/core/Shaders/pbr.vertex.js';
import {pbrPixelShader} from '@babylonjs/core/Shaders/pbr.fragment.js';
import {defaultVertexShader} from '@babylonjs/core/Shaders/default.vertex.js';
import {defaultPixelShader} from '@babylonjs/core/Shaders/default.fragment.js';
import {backgroundVertexShader} from '@babylonjs/core/Shaders/background.vertex.js';
import {backgroundPixelShader} from '@babylonjs/core/Shaders/background.fragment.js';
import {shadowMapVertexShader} from '@babylonjs/core/Shaders/shadowMap.vertex.js';
import {shadowMapPixelShader} from '@babylonjs/core/Shaders/shadowMap.fragment.js';
import {layerVertexShader} from '@babylonjs/core/Shaders/layer.vertex.js';
import {layerPixelShader} from '@babylonjs/core/Shaders/layer.fragment.js';
import {hdrFilteringVertexShader} from '@babylonjs/core/Shaders/hdrFiltering.vertex.js';
import {hdrFilteringPixelShader} from '@babylonjs/core/Shaders/hdrFiltering.fragment.js';
import {depthBoxBlurPixelShader} from '@babylonjs/core/Shaders/depthBoxBlur.fragment.js';
import {kernelBlurVertexShader} from '@babylonjs/core/Shaders/kernelBlur.vertex.js';
import {kernelBlurPixelShader} from '@babylonjs/core/Shaders/kernelBlur.fragment.js';
import {postprocessVertexShader} from '@babylonjs/core/Shaders/postprocess.vertex.js';
import {passPixelShader} from '@babylonjs/core/Shaders/pass.fragment.js';
import '@babylonjs/core/Shaders/ShadersInclude/shadowMapFragmentSoftTransparentShadow.js';

const definitions=[pbrVertexShader,pbrPixelShader,defaultVertexShader,defaultPixelShader,
 backgroundVertexShader,backgroundPixelShader,shadowMapVertexShader,shadowMapPixelShader,
 layerVertexShader,layerPixelShader,hdrFilteringVertexShader,hdrFilteringPixelShader,depthBoxBlurPixelShader,
 kernelBlurVertexShader,kernelBlurPixelShader,postprocessVertexShader,passPixelShader];
const bundledShaders=Object.freeze(Object.fromEntries(definitions.map(({name,shader})=>[name,shader])));
const bundledIncludes=Object.freeze({...ShaderStore.IncludesShadersStore});
/** A real GLSL fallback for Babylon's default src/Shaders/*.fx URLs, also emitted in production. */
export const CITY_SHADER_SOURCES:Readonly<Record<string,string>>=Object.freeze({
 ...Object.fromEntries(definitions.map(({name,shader})=>[name.replace(/VertexShader$/,'.vertex.fx').replace(/PixelShader$/,'.fragment.fx'),shader])),
 ...Object.fromEntries(Object.entries(bundledIncludes).map(([name,shader])=>[`ShadersInclude/${name}.fx`,shader])),
});

/** Register before any material is created; restore missing entries from immutable bundled code. */
export function registerCityShaders(shaders:Record<string,string>=ShaderStore.ShadersStore,includes:Record<string,string>=ShaderStore.IncludesShadersStore):void{
 Object.assign(shaders,bundledShaders);Object.assign(includes,bundledIncludes);
}
