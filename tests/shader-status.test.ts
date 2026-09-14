import assert from 'node:assert/strict';
import test from 'node:test';
import {Effect} from '@babylonjs/core/Materials/effect.js';
import {Logger} from '@babylonjs/core/Misc/logger.js';
import {Observable} from '@babylonjs/core/Misc/observable.js';
import {getTerminalShaderError} from '../src/city/shader-status.ts';
import {createRenderReadiness} from '../src/city/render-readiness.ts';

const effectState=(error:string,fallbacksProcessed:boolean,ready:boolean)=>({
  getCompilationError:()=>error,allFallbacksProcessed:()=>fallbacksProcessed,isReady:()=>ready,
});

test('a pending compilation without an error is not a failure',()=>{
  assert.equal(getTerminalShaderError(effectState('',false,false)),null);
});

test('a shader retry keeps the last driver error without becoming terminal',()=>{
  assert.equal(getTerminalShaderError(effectState('driver rejected the first variant',false,false)),null);
});

test('a previously compiled pipeline remains usable after a rejected update',()=>{
  assert.equal(getTerminalShaderError(effectState('new variant failed',true,true)),null);
});

test('an exhausted shader failure retains the exact diagnostic',()=>{
  const error="VERTEX SHADER ERROR: 0:60: '<' : syntax error\n";
  assert.equal(getTerminalShaderError(effectState(error,true,false)),error);
});

test('a successful final shader cannot retain a stale failure',()=>{
  assert.equal(getTerminalShaderError(effectState('',true,true)),null);
});

test('Babylon pending fallback can recover without latching render readiness failed',()=>{
  const oldLogging=Logger.LogLevels;
  let attempts=0,errors=0;
  // Exercise the installed Babylon error transition without a GPU. Only the
  // async compilation and engine notifications are substituted.
  const effect=Object.assign(Object.create(Effect.prototype),{
    _compilationError:'',_allFallbacksProcessed:false,_isReady:false,
    _attributesNames:[],_uniformsNames:[],defines:'',_pipelineContext:null,
    _engine:{isDisposed:false,onEffectErrorObservable:{notifyObservers(){errors++;}}},
    _fallbacks:{hasMoreFallbacks:true,reduce:()=>'',unBindMesh(){}},
    _prepareEffect(){attempts++;},onErrorObservable:new Observable(),
  });
  try{
    Logger.LogLevels=0;
    effect._processCompilationErrors(new Error('first shader variant failed'));
    assert.equal(attempts,1);assert.equal(errors,0);
    assert.equal(effect.getCompilationError(),'first shader variant failed');
    assert.equal(effect.allFallbacksProcessed(),false);
    const monitor=createRenderReadiness();
    const error=getTerminalShaderError(effect);
    assert.equal(monitor.observe({buildingDraws:0,objectDraws:0,elapsedMs:1,contextLost:false,shaderErrors:error?[error]:[]}).status,'loading');
    // These are the fields Babylon clears in _onRenderingStateCompiled.
    effect._compilationError='';effect._isReady=true;
    assert.equal(getTerminalShaderError(effect),null);
    assert.equal(monitor.observe({buildingDraws:2,objectDraws:3,elapsedMs:2,contextLost:false,shaderErrors:[]}).status,'ready');
    effect._isReady=false;effect._fallbacks.hasMoreFallbacks=false;
    effect._processCompilationErrors(new Error('all shader variants failed'));
    assert.equal(effect.allFallbacksProcessed(),true);assert.equal(errors,1);
    assert.equal(getTerminalShaderError(effect),'all shader variants failed');
  }finally{Logger.LogLevels=oldLogging;}
});
