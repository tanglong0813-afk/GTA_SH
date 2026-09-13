import { Constants } from '@babylonjs/core/Engines/constants.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { BuildingDetailPlan } from './building-detail-types.ts';
import { buildDetailGeometry, SIGN_COLORS, SIGN_WORDS } from './detail-geometry.ts';
import type { DetailMaterial } from './detail-geometry.ts';

export interface BuildingDetails {
  setMode(mode: 'day' | 'dusk' | 'night'): void;
  dispose(): void;
  readonly stats: { buildings: number; facades: number; windows: number; signs: number; triangles: number; meshes: number };
  readonly emissiveMeshes: Mesh[];
}
function signPixels(): Uint8Array | Uint8ClampedArray {
  const size = 1024;
  let pixels: Uint8Array | Uint8ClampedArray;
  // The production browser draws real local-font glyphs; NullEngine needs no DOM.
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (canvas) canvas.width = canvas.height = size;
  const context = canvas?.getContext('2d');
  if (context) {
    context.fillStyle = '#07131C'; context.fillRect(0, 0, size, size);
    context.textBaseline = 'middle';
    SIGN_WORDS.forEach(([chinese, english], index) => {
      const y = index * 128, color = SIGN_COLORS[index];
      context.strokeStyle = color; context.lineWidth = 2;
      context.beginPath(); context.moveTo(18, y + 17); context.lineTo(34, y + 17); context.lineTo(34, y + 111); context.lineTo(18, y + 111); context.stroke();
      context.fillStyle = color; context.textAlign = 'center';
      context.font = '700 59px "Microsoft YaHei", "PingFang SC", sans-serif';
      context.fillText(chinese, 198, y + 63, 300);
      context.font = '700 34px "Segoe UI", sans-serif';
      context.fillText(english, 555, y + 49, 374);
      context.font = '500 18px "Segoe UI", sans-serif';
      context.fillText('SHANGHAI  /  AFTER HOURS', 555, y + 87, 360);
      context.fillRect(385, y + 28, 2, 72);
      context.fillRect(737, y + 22, 8, 8); context.fillRect(737, y + 36, 8, 8);
    });
    ['夜航旅社', '沪上电讯', '霓虹食堂'].forEach((label, index) => {
      const x = 768 + index * 80;
      context.fillStyle = SIGN_COLORS[index]; context.textAlign = 'center';
      context.font = '700 57px "Microsoft YaHei", "PingFang SC", sans-serif';
      [...label].forEach((glyph, row) => context.fillText(glyph, x + 40, 66 + row * 108, 65));
      context.font = '700 15px "Segoe UI", sans-serif'; context.fillText('OPEN', x + 40, 479, 66);
      context.fillRect(x + 9, 17, 62, 3); context.fillRect(x + 9, 496, 62, 3);
    });
    pixels = context.getImageData(0, 0, size, size).data;
  } else {
    pixels = new Uint8Array(size * size * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([7, 19, 28, 255], i);
  }
  SIGN_COLORS.forEach((hex, index) => {
    const color = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
    for (let y = 768; y < 832; y++) for (let x = index * 64; x < (index + 1) * 64; x++) pixels.set(color, (y * size + x) * 4);
  });
  // Neutral window interiors share the otherwise unused band beside the neon swatches.
  for (let variant = 0; variant < 8; variant++) for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    let value = .86 + .10 * (1 - y / 63);
    if (variant % 3 === 0 && (x < 12 || x > 52)) value *= .44 + .15 * Math.cos(x * .8);
    if (variant % 3 === 1 && y > 8 && y < 24) value *= y % 5 < 2 ? .50 : .88;
    if (y > 45) value *= variant < 4 ? .58 : .42;
    if (variant >= 4 && y > 32 && y < 46 && ((x > 7 && x < 19) || (x > 43 && x < 54))) value *= .24;
    const level = Math.round(value * 255);
    pixels.set([level, level, level, 255], ((768 + y) * size + 512 + variant * 64 + x) * 4);
  }
  // One reserved atlas patch describes a soft cone; geometry applies the sign tint.
  for (let y = 832; y < size; y++) for (let x = 0; x < 512; x++) {
    const u = (x - 255.5) / 255.5, v = (y - 856) / 167;
    const glow = Math.max(0, 1 - Math.hypot(u, v)) ** 2;
    const level = Math.round(glow * 255), offset = (y * size + x) * 4;
    pixels.set([level, level, level, 255], offset);
  }
  return pixels;
}

export function createBuildingDetails(scene: Scene, plan: BuildingDetailPlan, groundBlocked: (x: number, z: number) => boolean): BuildingDetails {
  const geometry = buildDetailGeometry(plan, groundBlocked);
  const stats = Object.freeze({ buildings: geometry.buildings, facades: geometry.facades, windows: geometry.windows,
    signs: geometry.signs, triangles: geometry.triangles, meshes: geometry.batches.length });
  if (!geometry.batches.length) return { setMode() {}, dispose() {}, stats, emissiveMeshes: [] };
  const ownedMeshes: Mesh[] = [], emissiveMeshes: Mesh[] = [], spillMeshes: Mesh[] = [];
  const material = (name: DetailMaterial, hex: string) => {
    const result = new StandardMaterial(`architecture-${name}`, scene);
    result.diffuseColor = Color3.FromHexString(hex);
    result.specularColor.set(.065, .08, .09);
    result.specularPower = 40;
    result.useLogarithmicDepth = true;
    result.backFaceCulling = false;
    return result;
  };
  const materials: Record<DetailMaterial, StandardMaterial> = {
    body: material('body', '#FFFFFF'), glass: material('glass', '#2F4B5B'),
    warm: material('warm', '#3E5862'), cool: material('cool', '#375465'),
    neon: material('neon', '#FFFFFF'), spill: material('spill', '#FFFFFF'),
  };
  for (const glass of [materials.glass, materials.warm, materials.cool]) { glass.specularColor.set(.34, .43, .49); glass.specularPower = 96; }
  const pixels = signPixels();
  // Separate diffuse/emission wrappers let daytime text remain readable without glowing.
  const atlases = ['architecture-sign-atlas', 'architecture-sign-emission'].map(name => {
    const texture = new RawTexture(pixels, 1024, 1024, Constants.TEXTUREFORMAT_RGBA, scene, true, false,
      Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
    texture.name = name; texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
    texture.anisotropicFilteringLevel = 8; texture.hasAlpha = false;
    return texture;
  });
  materials.neon.diffuseTexture = atlases[0]; materials.neon.emissiveTexture = atlases[1];
  for (const glass of [materials.glass, materials.warm, materials.cool]) glass.diffuseTexture = atlases[0];
  materials.neon.specularColor.set(0, 0, 0);
  materials.spill.diffuseTexture = atlases[0];
  materials.spill.specularColor.set(0, 0, 0);
  materials.spill.disableLighting = true;
  materials.spill.disableDepthWrite = true;
  materials.spill.alphaMode = Constants.ALPHA_ADD;
  materials.spill.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  materials.spill.emissiveColor.set(.65, .65, .65);
  for (const batch of geometry.batches) {
    const mesh = new Mesh(`architecture:${batch.material}:${batch.x}:${batch.z}`, scene), vertices = new VertexData();
    vertices.positions = batch.positions; vertices.normals = batch.normals; vertices.indices = batch.indices;
    vertices.colors = batch.colors; vertices.uvs = batch.uvs; vertices.applyToMesh(mesh, false);
    mesh.position.set(batch.x, 0, batch.z); mesh.material = materials[batch.material];
    mesh.isPickable = false; mesh.receiveShadows = false; mesh.freezeWorldMatrix();
    ownedMeshes.push(mesh);
    if (batch.material === 'warm' || batch.material === 'cool' || batch.material === 'neon') emissiveMeshes.push(mesh);
    if (batch.material === 'spill') spillMeshes.push(mesh);
  }
  materials.body.freeze(); materials.glass.freeze();
  // Animated emission stays unfrozen: immediately unfreezing/refreezing a synced
  // Babylon UBO leaves the previous GPU colours even though the CPU Color3 changed.
  let disposed = false, current: 'day' | 'dusk' | 'night' | null = null;
  const setMode: BuildingDetails['setMode'] = mode => {
    if (disposed || mode === current) return;
    current = mode;
    const warm = mode === 'night' ? .62 : mode === 'dusk' ? .19 : .005;
    const cool = mode === 'night' ? .48 : mode === 'dusk' ? .12 : .003;
    const neon = mode === 'night' ? .90 : mode === 'dusk' ? .28 : .012;
    materials.warm.emissiveColor.set(warm, warm * .61, warm * .28);
    materials.cool.emissiveColor.set(cool * .23, cool * .76, cool);
    materials.neon.emissiveColor.set(neon, neon, neon); atlases[1].level = neon;
    materials.spill.alpha = mode === 'night' ? .32 : mode === 'dusk' ? .075 : 0;
    for (const mesh of spillMeshes) mesh.setEnabled(mode !== 'day');
  };
  setMode('night');
  return { setMode, stats, emissiveMeshes, dispose() {
    if (disposed) return; disposed = true;
    for (const mesh of ownedMeshes) mesh.dispose();
    for (const owned of Object.values(materials)) owned.dispose();
    for (const texture of atlases) texture.dispose();
  } };
}
