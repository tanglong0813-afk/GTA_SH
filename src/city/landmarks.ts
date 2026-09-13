import '@babylonjs/loaders/glTF';
import {LoadAssetContainerAsync} from '@babylonjs/core/Loading/sceneLoader';
import type {AssetContainer} from '@babylonjs/core/assetContainer';
import {Quaternion} from '@babylonjs/core/Maths/math.vector';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import type {Material} from '@babylonjs/core/Materials/material';
import type {Scene} from '@babylonjs/core/scene';
import type {CityData} from './types.ts';
import {selectLandmarkReplacements,validateLandmarkManifest,type LandmarkManifest,type LandmarkModel} from './landmark-state.ts';

export interface LandmarkAssets {
  renderData:CityData;
  loaded:LandmarkModel[];
  failed:string[];
  excludedIds:Set<string>;
  worldBounds:Array<{id:string;min:number[];max:number[]}>;
  dispose():void;
}

async function fetchBytes(url:string,signal?:AbortSignal) {
  const timeout=new AbortController();const timer=setTimeout(()=>timeout.abort(),20000);
  const abort=()=>timeout.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)timeout.abort();
  try{const response=await fetch(url,{signal:timeout.signal});if(!response.ok)throw new Error(`Asset HTTP ${response.status}: ${url}`);return await response.arrayBuffer();}
  finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
const checksum=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');

export async function loadLandmarkAssets(scene:Scene,data:CityData,applyMaterial:(material:Material)=>void,signal?:AbortSignal):Promise<LandmarkAssets> {
  const containers:AssetContainer[]=[];const anchors:TransformNode[]=[];
  const loaded:LandmarkModel[]=[];const failed:string[]=[];const worldBounds:LandmarkAssets['worldBounds']=[];
  let manifest:LandmarkManifest;
  const empty=():LandmarkAssets=>({renderData:data,loaded,failed,excludedIds:new Set(),worldBounds,dispose(){containers.forEach(c=>c.dispose());anchors.forEach(a=>a.dispose());}});
  try {
    const bytes=await fetchBytes('/landmarks/manifest.json',signal);
    manifest=validateLandmarkManifest(JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/,'')),data);
  } catch(error) {
    if(signal?.aborted)throw error;
    failed.push('manifest');console.warn('参考地标暂未载入，保留城市白模。',error);return empty();
  }
  for(const model of manifest.models){
    let container:AssetContainer|undefined;let anchor:TransformNode|undefined;
    try{
      const bytes=await fetchBytes((manifest.assetBase??'/landmarks/')+model.file,signal);
      if(bytes.byteLength!==model.bytes||await checksum(bytes)!==model.sha256)throw new Error('Asset integrity mismatch: '+model.id);
      const header=new DataView(bytes);if(header.getUint32(0,true)!==0x46546c67||header.getUint32(4,true)!==2||header.getUint32(8,true)!==bytes.byteLength)throw new Error('Invalid GLB: '+model.id);
      container=await LoadAssetContainerAsync(new Uint8Array(bytes),scene,{pluginExtension:'.glb'});
      if(signal?.aborted)throw new DOMException('Aborted','AbortError');
      const root=container.meshes.find(mesh=>mesh.name==='__root__'&&!mesh.parent);
      if(!root)throw new Error('Expected GLTF coordinate root missing');
      // glTF loader adds a Y half-turn and handedness flip. Removing only the
      // half-turn maps Blender east/north/up to this city's +X/+Z/+Y convention.
      root.rotationQuaternion=Quaternion.Identity();
      anchor=new TransformNode('landmark-'+model.id,scene);anchor.position.set(model.anchor.x,0,model.anchor.z);anchor.rotation.y=model.rotationY;root.parent=anchor;
      for(const material of container.materials)applyMaterial(material);
      for(const mesh of container.meshes){mesh.isPickable=false;mesh.computeWorldMatrix(true);}
      const bounds=anchor.getHierarchyBoundingVectors(true);
      if(Math.abs(bounds.min.y)>.25||Math.abs(bounds.max.y-model.heightMetres)>.5||bounds.max.x-bounds.min.x>300||bounds.max.z-bounds.min.z>300)throw new Error('Imported landmark scale or axis mismatch: '+model.id);
      container.addAllToScene();for(const mesh of container.meshes)if(mesh.getTotalVertices())mesh.freezeWorldMatrix();
      containers.push(container);anchors.push(anchor);loaded.push(model);worldBounds.push({id:model.id,min:bounds.min.asArray(),max:bounds.max.asArray()});
    }catch(error){container?.dispose();anchor?.dispose();if(signal?.aborted){containers.forEach(c=>c.dispose());anchors.forEach(a=>a.dispose());throw error;}failed.push(model.id);console.warn('地标保留白模：'+model.name,error);}
  }
  return {...empty(),...selectLandmarkReplacements(data,manifest,new Set(loaded.map(m=>m.id)))};
}
