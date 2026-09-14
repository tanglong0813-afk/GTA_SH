import type {Scene} from '@babylonjs/core/scene.js';
import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Texture} from '@babylonjs/core/Materials/Textures/texture.js';
import {Constants} from '@babylonjs/core/Engines/constants.js';
import type {TerrainData} from './terrain-types.ts';

/** One independent grass PBR and bounded geometry. No custom shader or new light. */
export function createTerrainVisual(scene:Scene,data:TerrainData,greenMaterial:PBRMaterial){
 const meshes:Mesh[]=[];const material=greenMaterial.clone('terrain-relief-grass');
 if(!material)throw Error('地形草地材质创建失败');
 let grass:RawTexture|null=null;let disposed=false;
 try{
  const size=128,pixels=new Uint8Array(size*size*4);let seed=310121;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/4294967296,blade=((x*7+y*3)%19)<2?-.08:0,tone=.8+noise*.18+blade,index=(y*size+x)*4;pixels[index]=Math.round(tone*255);pixels[index+1]=Math.round(Math.min(1,tone+.015)*255);pixels[index+2]=Math.round(tone*.96*255);pixels[index+3]=255;}
  grass=new RawTexture(pixels,size,size,Constants.TEXTUREFORMAT_RGBA,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_UNSIGNED_BYTE);
  grass.name='terrain-relief-grass-grain';grass.gammaSpace=true;grass.wrapU=grass.wrapV=Texture.WRAP_ADDRESSMODE;grass.anisotropicFilteringLevel=4;
  material.albedoTexture=grass;material.roughness=.97;material.metallic=0;material.useLogarithmicDepth=true;material.backFaceCulling=true;
  for(const tile of data.tiles){const mesh=new Mesh('terrain-relief:'+tile.id,scene);meshes.push(mesh);const vertex=new VertexData(),positions=tile.positions.slice(),uvs:number[]=[],colors:number[]=[];
   for(let i=0;i<positions.length;i+=3){const x=positions[i],z=positions[i+2],delta=positions[i+1];positions[i+1]+=.03;uvs.push(x/3,z/3);const tint=.91+Math.min(.08,delta*.045);colors.push(tint,tint+.025,tint-.02,1);}
   const indices=tile.indices.slice(),normals:number[]=[];VertexData.ComputeNormals(positions,indices,normals);
   // Vertices use the same left-handed upward winding as buildCityGeometry.
   vertex.positions=positions;vertex.indices=indices;vertex.normals=normals;vertex.uvs=uvs;vertex.colors=colors;vertex.applyToMesh(mesh,false);mesh.material=material;mesh.receiveShadows=true;mesh.isPickable=false;mesh.freezeWorldMatrix();
  }
 }catch(error){for(const mesh of meshes)mesh.dispose(false,false);material.dispose(false,false);grass?.dispose();throw error;}
 return{meshes,get stats(){return{...data.stats,loaded:!disposed};},dispose(){if(disposed)return;disposed=true;for(const mesh of meshes)mesh.dispose(false,false);material.dispose(false,false);grass?.dispose();}};
}
