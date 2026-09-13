import type {LightingMode} from './look.ts';
export const nextLightingMode=(mode:LightingMode):LightingMode=>mode==='night'?'day':mode==='day'?'dusk':'night';
export const legacyLightingMode=(mode:LightingMode):'day'|'dusk'=>mode==='day'?'day':'dusk';
export const lightingLabel=(mode:LightingMode):string=>({day:'白天',dusk:'黄昏',night:'赛博夜景'})[mode];
