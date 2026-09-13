import test from 'node:test';
import assert from 'node:assert/strict';
import {nextLightingMode,legacyLightingMode,lightingLabel} from '../src/city/lighting-mode.ts';
test('night day dusk cycle returns to the initial state after three changes',()=>{assert.equal(nextLightingMode('night'),'day');assert.equal(nextLightingMode('day'),'dusk');assert.equal(nextLightingMode('dusk'),'night');});
test('legacy vehicle lamps remain lit during night',()=>{assert.equal(legacyLightingMode('night'),'dusk');assert.equal(legacyLightingMode('dusk'),'dusk');assert.equal(legacyLightingMode('day'),'day');});
test('the displayed night label explicitly identifies the requested style',()=>{assert.equal(lightingLabel('night'),'赛博夜景');assert.equal(lightingLabel('day'),'白天');assert.equal(lightingLabel('dusk'),'黄昏');});
