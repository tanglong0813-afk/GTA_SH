import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Texture} from '@babylonjs/core/Materials/Textures/texture.js';
import {Color3} from '@babylonjs/core/Maths/math.color.js';
import type {Scene} from '@babylonjs/core/scene.js';
import type {CityBuilding} from './types.ts';

export type FacadeFamily='curtain'|'ribbon'|'warm-residential'|'slab-residential'|'stone-mixed'|'brick-lowrise'|'industrial'|'balcony-residential';
export const FAMILY_METRICS:Record<FacadeFamily,{bayWidth:number;floorHeight:number;columns:number;rows:number}>={
  curtain:{bayWidth:3.2,floorHeight:3.6,columns:6,rows:8},
  ribbon:{bayWidth:4.8,floorHeight:3.6,columns:4,rows:8},
  'warm-residential':{bayWidth:3.6,floorHeight:3.1,columns:5,rows:8},
  'slab-residential':{bayWidth:4.2,floorHeight:3.1,columns:4,rows:8},
  'stone-mixed':{bayWidth:4,floorHeight:3.8,columns:4,rows:6},
  'brick-lowrise':{bayWidth:3.1,floorHeight:3,columns:5,rows:8},
  industrial:{bayWidth:5.4,floorHeight:4.8,columns:4,rows:4},
  'balcony-residential':{bayWidth:4.2,floorHeight:3.1,columns:4,rows:8},
};
export interface UrbanFacadePixels {size:number;albedo:Uint8Array;normal:Uint8Array;orm:Uint8Array;emission:Uint8Array}
export interface UrbanFacadeMaterials {
  families:Record<FacadeFamily,PBRMaterial>;roof:PBRMaterial;
  setMode(mode:'day'|'dusk'|'night'):void;dispose():void;
  stats:{families:number;textures:number;materials:number};
}
const FAMILIES=Object.keys(FAMILY_METRICS) as FacadeFamily[];
function identity(text:string):number {let value=5381;for(const char of text)value=(Math.imul(value,33)^char.charCodeAt(0))>>>0;return value;}

/** Source-informed art families, never a claim about measured facade material. */
export function classifyFacade(building:CityBuilding):FacadeFamily {
  const kind=building.kind.toLowerCase(),name=building.name.toLowerCase(),height=building.height;
  if(/海关|和平饭店|外滩|汇丰|customs|heritage|historic/.test(name)&&height<100)return 'stone-mixed';
  if(['industrial','warehouse','manufacture','depot','shed','garage','garages'].includes(kind))return 'industrial';
  if(['house','detached','terrace','semidetached_house'].includes(kind)&&height<=18)return 'brick-lowrise';
  if(kind==='office'||/financial|金融|中心大厦|tower/.test(name))return height>=70?'curtain':'ribbon';
  if(['residential','apartments','dormitory','house','detached','terrace'].includes(kind)){
    const ring=building.rings[0]??[],xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);
    const width=Math.max(...xs)-Math.min(...xs),depth=Math.max(...zs)-Math.min(...zs);
    if(height>=55||Math.max(width,depth)/Math.max(1,Math.min(width,depth))>2.5)return 'slab-residential';
    return kind==='apartments'||kind==='dormitory'?'balcony-residential':'warm-residential';
  }
  if(['retail','hotel','commercial','civic','public','school','hospital','church'].includes(kind))return height>=65?(identity(building.id)%2?'curtain':'ribbon'):'stone-mixed';
  const options:FacadeFamily[]=height>=70?['curtain','ribbon','slab-residential']:height<=15?['brick-lowrise','industrial','stone-mixed']:['warm-residential','slab-residential','stone-mixed','balcony-residential'];
  return options[identity(building.id)%options.length];
}

type LinearTint=readonly [number,number,number];
// Six deliberately bounded material temperatures, not independent random RGB.
// Values are linear multipliers applied once to the neutral surface maps.
const STONE_THEMES:readonly LinearTint[]=[
  [.99,.96,.88],[.81,.86,.90],[.94,.89,.79],[.86,.88,.85],[.97,.97,.94],[.86,.82,.75],
];
const GLASS_THEMES:readonly LinearTint[]=[
  [.80,.89,.97],[.82,.95,.92],[.96,.97,.99],[.86,.90,.94],[.94,.92,.85],[.80,.85,.89],
];
const BRICK_THEMES:readonly LinearTint[]=[
  [.96,.87,.79],[.88,.87,.83],[.97,.93,.85],[.83,.87,.85],[.91,.82,.76],[.91,.93,.90],
];

/** A single restrained linear tint per building; neutral maps carry the detail. */
export function buildingTint(building:CityBuilding):[number,number,number] {
  const family=classifyFacade(building),seed=identity(building.id);
  const themes=family==='curtain'||family==='ribbon'?GLASS_THEMES:family==='brick-lowrise'?BRICK_THEMES:STONE_THEMES;
  return [...themes[seed%themes.length]];
}

type Pattern={wall:[number,number,number];glass:[number,number,number];opening:[number,number,number,number]};
const PATTERNS:Record<FacadeFamily,Pattern>={
  curtain:{wall:[184,196,203],glass:[103,130,146],opening:[.065,.94,.14,.94]},
  ribbon:{wall:[218,221,217],glass:[102,125,139],opening:[.04,.96,.25,.80]},
  'warm-residential':{wall:[222,216,201],glass:[109,131,139],opening:[.20,.80,.25,.83]},
  'slab-residential':{wall:[224,226,219],glass:[112,135,142],opening:[.14,.86,.28,.89]},
  'stone-mixed':{wall:[213,211,200],glass:[108,127,134],opening:[.25,.75,.20,.81]},
  'brick-lowrise':{wall:[206,197,184],glass:[114,132,139],opening:[.18,.73,.30,.82]},
  industrial:{wall:[210,215,210],glass:[114,137,142],opening:[.07,.93,.28,.71]},
  'balcony-residential':{wall:[210,215,205],glass:[107,129,137],opening:[.13,.87,.34,.90]},
};
const between=(value:number,low:number,high:number)=>value>low&&value<high;
const byte=(value:number)=>Math.max(0,Math.min(255,Math.round(value)));

/** Independently authored surface maps. No photos, source atlas pixels or noise
 * textures are copied. Coordinates are bays/floors; physical scale lives in the
 * public metrics so real geometry can align to the same grid. */
export function createUrbanFacadePixels(family:FacadeFamily):UrbanFacadePixels {
  const size=512,pixels=size*size,albedo=new Uint8Array(pixels*4),normal=new Uint8Array(pixels*4),orm=new Uint8Array(pixels*4),emission=new Uint8Array(pixels*4);
  const height=new Float32Array(pixels),metric=FAMILY_METRICS[family],pattern=PATTERNS[family],familyIndex=FAMILIES.indexOf(family);
  const [left,right,bottom,top]=pattern.opening;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const bay=(x+.5)/size*metric.columns,floor=(y+.5)/size*metric.rows,col=Math.floor(bay),row=Math.floor(floor),u=bay-col,v=floor-row;
    const inOpening=between(u,left,right)&&between(v,bottom,top);
    const divided=family==='stone-mixed'||family.includes('residential')||family==='brick-lowrise';
    // Intended frame width is 5 cm, sampled at the existing 512px resolution.
    // The fine bars sit within the recess and remain non-emissive solids in ORM.
    const centre=(left+right)/2,transom=bottom+(top-bottom)*.69;
    const innerBar=inOpening&&divided&&(Math.abs(u-centre)*metric.bayWidth<.025||
      (col+row)%3===0&&Math.abs(v-transom)*metric.floorHeight<.025);
    let glass=inOpening;
    if(innerBar||family==='industrial'&&Math.abs(u-.5)<.018)glass=false;
    if(family==='industrial'&&Math.abs(v-.5)<.015)glass=false;
    const reveal=!glass&&between(u,left-.025,right+.025)&&between(v,bottom-.025,top+.025);
    const tint=((col*13+row*7+familyIndex*3)%5-2)*1.4;
    let rgb:[number,number,number]=[...pattern.wall],level=0,roughness=family==='industrial'?.82:.78,ao=255;
    if(glass){
      const paneGradient=(v-bottom)/(top-bottom)*5;
      rgb=pattern.glass.map(channel=>channel+tint+paneGradient) as [number,number,number];
      roughness=.20+((col+row*3+familyIndex)%4)*.016;level=-.075;
      const edge=Math.min((u-left)*metric.bayWidth,(right-u)*metric.bayWidth,(v-bottom)*metric.floorHeight,(top-v)*metric.floorHeight);
      ao=byte(246-Math.max(0,1-edge/.2)*58);
    }else if(reveal){rgb=[160+tint,169+tint,170+tint];level=.018;ao=221;}
    if(!glass){
      if(family==='curtain'&&u<.035){rgb=[209,215,216];level=.022;}
      if(family==='curtain'&&v<.105){rgb=[154,173,184];level=.008;}
      if(family==='ribbon'&&v<.12){rgb=[197,204,203];level=.016;}
      if(family==='ribbon'&&between(v,.14,.19)){rgb=[234,235,228];level=.038;}
      if(family==='warm-residential'&&between(v,.17,.21)&&between(u,.16,.84)){rgb=[231,224,209];level=.042;ao=236;}
      if(family==='slab-residential'&&between(v,.12,.24)){rgb=[180,191,186];level=.048;ao=225;}
      if(family==='stone-mixed'&&(v<.025||u<.015)){rgb=[189,190,181];level=-.007;ao=222;}
      if(family==='brick-lowrise'){
        const brickRow=Math.floor(v*9),joint=(v*9)%1<.075||((u*4+(brickRow%2)*.5)%1)<.045;
        if(joint){rgb=[194,189,178];level=-.003;ao=236;}
        if(between(u,.79,.96)&&between(v,.33,.48)){rgb=[223,219,204];level=.045;}
      }
      if(family==='industrial'){
        if((u*8)%1<.08){rgb=[195,202,200];level=-.007;}
        if(v<.045){rgb=[164,180,183];level=.024;ao=229;}
      }
      if(family==='balcony-residential'&&between(v,.17,.30)&&between(u,.08,.92)){
        const rail=(u*5)%1<.09;
        rgb=rail?[149,163,164]:[183,194,186];level=rail?.068:.045;ao=220;
      }
    }
    if(innerBar){rgb=[172+tint,180+tint,178+tint];level=-.042;roughness=.78;ao=239;}
    const index=(y*size+x)*4;height[y*size+x]=level;
    albedo.set([byte(rgb[0]),byte(rgb[1]),byte(rgb[2]),255],index);
    orm.set([ao,byte(roughness*255),0,255],index);
    // Shared office suites span two bays and two floors; homes span two bays
    // on one floor. A bounded deterministic mask leaves most rooms unlit.
    const office=family==='curtain'||family==='ribbon',suite=Math.floor(col/2),storey=office?Math.floor(row/2):row;
    const occupied=((suite*19+storey*11+familyIndex*5+3)%13)<4;
    const cool=((suite+storey*2+familyIndex)%5)===0;
    emission.set(glass&&occupied?(cool?[218,232,248,255]:[255,237,209,255]):[0,0,0,255],index);
  }
  const dx=metric.bayWidth*metric.columns/size,dz=metric.floorHeight*metric.rows/size;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const nx=-(height[y*size+(x+1)%size]-height[y*size+(x+size-1)%size])/(2*dx);
    const ny=-(height[((y+1)%size)*size+x]-height[((y+size-1)%size)*size+x])/(2*dz),length=Math.hypot(nx,ny,1),index=(y*size+x)*4;
    normal.set([byte((nx/length*.5+.5)*255),byte((ny/length*.5+.5)*255),byte((1/length*.5+.5)*255),255],index);
  }
  return {size,albedo,normal,orm,emission};
}

export function createUrbanFacadeMaterials(scene:Scene):UrbanFacadeMaterials {
  const textures:RawTexture[]=[],materials:PBRMaterial[]=[];
  let disposed=false;
  function texture(data:Uint8Array,family:FacadeFamily,role:string,gamma:boolean):RawTexture {
    const result=RawTexture.CreateRGBATexture(data,512,512,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE);
    const metric=FAMILY_METRICS[family];result.name=`urban-${family}-${role}`;result.gammaSpace=gamma;
    result.uScale=1/(metric.bayWidth*metric.columns);result.vScale=1/(metric.floorHeight*metric.rows);
    result.wrapU=result.wrapV=Texture.WRAP_ADDRESSMODE;result.anisotropicFilteringLevel=4;textures.push(result);return result;
  }
  const families=Object.fromEntries(FAMILIES.map(family=>{
    const pixels=createUrbanFacadePixels(family),material=new PBRMaterial(`urban-${family}`,scene);
    material.albedoColor=Color3.White();material.albedoTexture=texture(pixels.albedo,family,'albedo',true);
    material.bumpTexture=texture(pixels.normal,family,'normal',false);material.bumpTexture.level=.45;
    material.metallicTexture=texture(pixels.orm,family,'orm',false);material.emissiveTexture=texture(pixels.emission,family,'rooms',true);
    material.metallic=0;material.roughness=1;material.useRoughnessFromMetallicTextureAlpha=false;material.useRoughnessFromMetallicTextureGreen=true;
    material.useMetallnessFromMetallicTextureBlue=true;material.useAmbientOcclusionFromMetallicTextureRed=true;material.useAmbientInGrayScale=true;
    material.emissiveColor=Color3.White();material.emissiveIntensity=0;material.alpha=1;material.transparencyMode=PBRMaterial.PBRMATERIAL_OPAQUE;
    material.useAlphaFromAlbedoTexture=false;material.enableSpecularAntiAliasing=true;material.indexOfRefraction=1.5;
    material.useLogarithmicDepth=true;material.backFaceCulling=false;materials.push(material);return [family,material];
  })) as Record<FacadeFamily,PBRMaterial>;
  const roof=new PBRMaterial('urban-roof',scene);roof.albedoColor=new Color3(.21,.235,.24);roof.metallic=0;roof.roughness=.88;roof.emissiveIntensity=0;roof.useLogarithmicDepth=true;roof.backFaceCulling=false;materials.push(roof);
  return {families,roof,stats:{families:FAMILIES.length,textures:textures.length,materials:materials.length},
    setMode(mode){if(disposed)return;const intensity=mode==='night'?.78:mode==='dusk'?.14:0;for(const material of Object.values(families))material.emissiveIntensity=intensity;},
    dispose(){if(disposed)return;disposed=true;for(const material of materials)material.dispose(false,false);for(const map of textures)map.dispose();},
  };
}
