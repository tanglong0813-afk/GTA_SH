import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type {CityBuilding} from '../src/city/types.ts';
const urban=await import('../src/city/urban-facades.ts').catch(()=>null);
const source=(patch:Partial<CityBuilding>={}):CityBuilding=>({id:'way/1',name:'',kind:'commercial',height:30,minHeight:0,heightSource:'osm_height',rings:[[[0,0],[24,0],[24,20],[0,20],[0,0]]],roof:[],...patch});

test('family classification uses source roles, height and form with stable whole-building tint',()=>{
  assert.ok(urban,'Urban facade API is missing');
  const cases:[Partial<CityBuilding>,string][]=[
    [{kind:'office',height:120},'curtain'],[{kind:'office',height:40},'ribbon'],[{kind:'residential',height:25},'warm-residential'],
    [{kind:'apartments',height:70},'slab-residential'],[{name:'江海关大楼',height:40},'stone-mixed'],[{kind:'house',height:10},'brick-lowrise'],
    [{kind:'warehouse',height:16},'industrial'],[{kind:'apartments',height:24},'balcony-residential'],
  ];
  for(const [patch,want] of cases){const item=source(patch),before=JSON.stringify(item);assert.equal(urban.classifyFacade(item),want);assert.deepEqual(urban.buildingTint(item),urban.buildingTint(structuredClone(item)));const tint=urban.buildingTint(item);assert.ok(tint.every(n=>n>=.72&&n<=1));assert.ok(Math.max(...tint)-Math.min(...tint)<.24);assert.equal(JSON.stringify(item),before);}
  for(const metric of Object.values(urban.FAMILY_METRICS)){assert.ok(metric.bayWidth>=2.8&&metric.bayWidth<=6);assert.ok(metric.floorHeight>=2.8&&metric.floorHeight<=5);assert.ok(metric.columns>=3&&metric.rows>=4);}
});

test('eight independently drawn maps distinguish glazing, wall, recess, AO and sparse grouped lights',()=>{
  assert.ok(urban);
  const patterns=new Set<string>();
  for(const family of Object.keys(urban.FAMILY_METRICS) as Array<keyof typeof urban.FAMILY_METRICS>){
    const maps=urban.createUrbanFacadePixels(family);assert.equal(maps.size,512);
    for(const map of [maps.albedo,maps.normal,maps.orm,maps.emission])assert.equal(map.length,512*512*4);
    patterns.add(createHash('sha256').update(maps.albedo).digest('hex'));
    let glazing=0,wall=0,lit=0,relief=0,ao=0;
    for(let i=0;i<maps.orm.length;i+=4){
      const roughness=maps.orm[i+1]/255;
      assert.equal(maps.orm[i+2],0,'facades are dielectric, never whole-wall metal');
      assert.equal(maps.albedo[i+3],255);assert.equal(maps.normal[i+3],255);assert.equal(maps.orm[i+3],255);
      if(roughness<.35){glazing++;assert.ok(roughness>=.18&&roughness<=.28);}else{wall++;assert.ok(roughness>=.7&&roughness<=.85);}
      if(maps.emission[i]+maps.emission[i+1]+maps.emission[i+2]>0){lit++;assert.ok(roughness<.35,'only glass may emit');assert.ok(maps.emission[i]>140&&maps.emission[i+1]>140&&maps.emission[i+2]>120,'white room lighting, no neon-primary cells');}
      if(Math.abs(maps.normal[i]-128)>4||Math.abs(maps.normal[i+1]-128)>4)relief++;
      if(maps.orm[i]<230)ao++;
    }
    assert.ok(glazing>10000&&wall>10000);assert.ok(lit>500&&lit<glazing*.7,'sparse suites and dark rooms');assert.ok(relief>1000&&ao>1000);
    const again=urban.createUrbanFacadePixels(family);assert.deepEqual(again.emission,maps.emission,'deterministic room groups');
  }
  assert.equal(patterns.size,8);
});

test('stone and housing panes have thin opaque mullions with glazing and room light retained beside them',()=>{
  assert.ok(urban);
  for(const family of ['stone-mixed','warm-residential','slab-residential','balcony-residential'] as const){
    const maps=urban.createUrbanFacadePixels(family),metric=urban.FAMILY_METRICS[family];
    const sample=(u:number,v:number)=>4*(Math.floor(v*512/metric.rows)*512+Math.floor(u*512/metric.columns));
    const middle=sample(.5,.47),beside=sample(.5+.11/metric.bayWidth,.47);
    assert.ok(maps.orm[middle+1]>=178,`${family}: centre mullion has a solid-frame roughness`);
    assert.equal(maps.emission[middle]+maps.emission[middle+1]+maps.emission[middle+2],0);
    assert.ok(maps.albedo[middle]>=150,'frames are pale metal/paint, not black outlines');
    assert.ok(maps.orm[beside+1]<90,'the divider remains narrow in real metres');
  }
  const stone=urban.createUrbanFacadePixels('stone-mixed'),at=(u:number,v:number)=>4*(Math.floor(v*512/6)*512+Math.floor(u*512/4));
  assert.ok(stone.orm[at(.37,.621)+1]>=178,'selected panes receive an upper transom');
  assert.ok(stone.orm[at(.37,.68)+1]<90,'glass continues above the small transom');
});

test('same-family IDs select several low-chroma themes rather than scaling one shared hue',()=>{
  assert.ok(urban);
  for(const patch of [{kind:'commercial',height:30},{kind:'residential',height:25},{kind:'office',height:100}]){
    const samples=Array.from({length:120},(_,i)=>urban.buildingTint(source({...patch,id:`way/theme-${i}`})));
    const themes=new Set(samples.map(rgb=>rgb.map(n=>n.toFixed(5)).join(',')));
    const hues=new Set(samples.map(([r,g,b])=>`${(r/g).toFixed(3)},${(b/g).toFixed(3)}`));
    assert.ok(themes.size>=4&&themes.size<=6);assert.ok(hues.size>=4,'theme variation includes restrained temperature, not brightness alone');
    assert.ok(samples.every(rgb=>rgb.every(n=>n>=.72&&n<=1)&&Math.max(...rgb)-Math.min(...rgb)<.24));
    assert.deepEqual(urban.buildingTint(source({...patch,id:'way/theme-17'})),samples[17]);
  }
});

test('PBR channels, metre scales, daylight emission and resource ownership remain stable',()=>{
  assert.ok(urban);
  const engine=new NullEngine(),scene=new Scene(engine),external=new PBRMaterial('unrelated',scene);
  const baseline={materials:scene.materials.length,textures:scene.textures.length};
  const result=urban.createUrbanFacadeMaterials(scene);
  assert.deepEqual(result.stats,{families:8,textures:32,materials:9});
  assert.equal(scene.materials.length,baseline.materials+9);assert.equal(scene.textures.length,baseline.textures+32);
  for(const [family,material] of Object.entries(result.families)){
    const metric=urban.FAMILY_METRICS[family as keyof typeof urban.FAMILY_METRICS];
    assert.ok(material instanceof PBRMaterial);assert.equal(material.metallic,0);assert.equal(material.alpha,1);assert.equal(material.isFrozen,false);
    assert.equal(material.useRoughnessFromMetallicTextureGreen,true);assert.equal(material.useRoughnessFromMetallicTextureAlpha,false);assert.equal(material.useAmbientOcclusionFromMetallicTextureRed,true);
    assert.equal(material.albedoTexture!.gammaSpace,true);assert.equal(material.bumpTexture!.gammaSpace,false);assert.equal(material.metallicTexture!.gammaSpace,false);
    assert.equal(material.albedoTexture!.uScale,1/(metric.bayWidth*metric.columns));assert.equal(material.albedoTexture!.vScale,1/(metric.floorHeight*metric.rows));
    assert.equal(material.emissiveIntensity,0);
  }
  assert.equal(result.roof.roughness,.88);assert.equal(result.roof.emissiveTexture,null);assert.equal(result.roof.emissiveIntensity,0);
  const textures=[...scene.textures],materials=[...scene.materials];
  for(let i=0;i<100;i++)for(const mode of ['night','dusk','day'] as const)result.setMode(mode);
  assert.deepEqual(scene.textures,textures);assert.deepEqual(scene.materials,materials);
  result.setMode('night');assert.ok(result.families.curtain.emissiveIntensity>0);result.setMode('day');assert.equal(result.families.curtain.emissiveIntensity,0);
  result.dispose();result.dispose();result.setMode('night');assert.equal(scene.materials.length,baseline.materials);assert.equal(scene.textures.length,baseline.textures);assert.ok(scene.materials.includes(external));
  scene.dispose();engine.dispose();
});
