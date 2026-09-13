import { Constants } from '@babylonjs/core/Engines/constants';
import { Layer } from '@babylonjs/core/Layers/layer';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import '@babylonjs/core/Materials/Textures/baseTexture.polynomial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { SphericalPolynomial } from '@babylonjs/core/Maths/sphericalPolynomial';
import { Scene } from '@babylonjs/core/scene';
import type { GeometryKind } from './geometry.ts';

export type LightingMode = 'day' | 'dusk';
export interface CityLook {
  materials: Record<GeometryKind, StandardMaterial>;
  setMode(mode: LightingMode): void;
  getMode(): LightingMode;
  applyImportedMaterial(material: Material): void;
  dispose(): void;
}
const rgb = (hex: string) => Color3.FromHexString(hex);
const palettes: Record<LightingMode, Record<GeometryKind, string>> = {
  day: { building: '#FFFFFF', land: '#8D9388', water: '#517F8B', green: '#768A66', road: '#454C50', bridge: '#69747A' },
  dusk: { building: '#FFFFFF', land: '#777F7B', water: '#375F72', green: '#596F60', road: '#414A53', bridge: '#646E7B' },
};

/** Authored generic facade, not photography or a surveyed record of real windows. */
function facadeTexture(scene: Scene, emission: boolean): RawTexture {
  const size = 256, pixels = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const col = Math.floor(x / 32), row = Math.floor(y / 32), u = x % 32, v = y % 32;
    const hash = (col * 17 + row * 31 + col * row * 7) % 23;
    const window = u >= 6 && u < 26 && v >= 7 && v < 25 && u !== 15 && u !== 16;
    const lit = window && hash < 6;
    const color = emission ? (lit ? [238, 207, 151] : [0, 0, 0])
      : window ? [124 + hash % 9, 145 + hash % 8, 151 + hash % 7] : [190, 193, 185];
    pixels.set(color, (y * size + x) * 3);
  }
  const texture = RawTexture.CreateRGBTexture(pixels, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  texture.name = emission ? 'authored-window-emission' : 'authored-generic-facade';
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  // Geometry gives one bay per 4m and one floor per 3.4m; atlas contains 8x8 bays.
  texture.uScale = texture.vScale = 1 / 8;
  texture.anisotropicFilteringLevel = 4;
  texture.gammaSpace = !emission;
  return texture;
}

function skyPixels(mode: LightingMode): Uint8Array {
  const pixels = new Uint8Array(2 * 128 * 3);
  const horizon = rgb(mode === 'day' ? '#DCE6E6' : '#A09A9A');
  const zenith = rgb(mode === 'day' ? '#8AB8D2' : '#3E5578');
  for (let y = 0; y < 128; y++) {
    const shade = Color3.Lerp(horizon, zenith, Math.pow(y / 127, 0.8));
    for (let x = 0; x < 2; x++) pixels.set([shade.r * 255, shade.g * 255, shade.b * 255], (y * 2 + x) * 3);
  }
  return pixels;
}

function environmentPixels(mode: LightingMode): Uint8Array[] {
  const sky = rgb(mode === 'day' ? '#AECADA' : '#727D98');
  const floor = rgb(mode === 'day' ? '#777F7D' : '#505867');
  const horizon = rgb(mode === 'day' ? '#D2D9D4' : '#B0A08C');
  return Array.from({ length: 6 }, (_, face) => {
    const data = new Uint8Array(16 * 16 * 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const altitude = face === 2 ? 1 : face === 3 ? -1 : 1 - y / 7.5;
      const color = Color3.Lerp(horizon, altitude >= 0 ? sky : floor, Math.abs(altitude));
      data.set([color.r * 255, color.g * 255, color.b * 255, 255], (y * 16 + x) * 4);
    }
    return data;
  });
}

export function createCityLook(scene: Scene): CityLook {
  let mode: LightingMode = 'day', disposed = false;
  const ambient = new HemisphericLight('city-sky-light', Vector3.Up(), scene);
  const sun = new DirectionalLight('city-sun', new Vector3(-0.6, -0.75, 0.35), scene);
  const previousEnvironment = scene.environmentTexture;
  const environment = new RawCubeTexture(scene, environmentPixels(mode), 16, Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE, true, false, Texture.TRILINEAR_SAMPLINGMODE);
  environment.name = 'authored-sky-reflection';
  environment.gammaSpace = true;
  const irradiance = new SphericalPolynomial();
  irradiance.addAmbient(new Color3(0.22, 0.24, 0.27));
  environment.sphericalPolynomial = irradiance;
  scene.environmentTexture = environment;
  const skyTexture = RawTexture.CreateRGBTexture(skyPixels(mode), 2, 128, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
  skyTexture.wrapU = skyTexture.wrapV = Texture.CLAMP_ADDRESSMODE;
  // Background Layer renders before 3D with depth testing disabled: no sky depth buffer writes.
  const sky = new Layer('city-sky-gradient', null, scene, true);
  sky.texture = skyTexture;
  sky.alphaBlendingMode = Constants.ALPHA_DISABLE;
  const diffuse = facadeTexture(scene, false), emission = facadeTexture(scene, true);
  const makeMaterial = (kind: GeometryKind) => {
    const material = new StandardMaterial(`city-${kind}`, scene);
    material.diffuseColor = rgb(palettes.day[kind]);
    material.specularColor = kind === 'water' ? new Color3(0.22, 0.26, 0.28) : new Color3(0.04, 0.04, 0.04);
    material.specularPower = kind === 'water' ? 64 : 24;
    material.backFaceCulling = false;
    material.useLogarithmicDepth = true;
    if (kind === 'building') { material.diffuseTexture = diffuse; material.emissiveTexture = emission; }
    return material;
  };
  const materials = Object.fromEntries(Object.keys(palettes.day).map(kind => [kind, makeMaterial(kind as GeometryKind)])) as CityLook['materials'];
  const imported = new Map<StandardMaterial | PBRMaterial, { emission: Color3; glass: boolean }>();
  const applyImportedMode = (material: StandardMaterial | PBRMaterial) => {
    const original = imported.get(material)!;
    material.unfreeze();
    material.emissiveColor.copyFrom(original.emission);
    if (mode === 'dusk' && original.glass) material.emissiveColor.addInPlace(new Color3(0.025, 0.023, 0.018));
    if (material instanceof PBRMaterial) {
      material.reflectionTexture ??= environment;
      material.environmentIntensity = mode === 'day' ? 0.48 : 0.4;
    }
    material.useLogarithmicDepth = true;
    material.freeze();
  };
  const setMode = (next: LightingMode) => {
    if (disposed) return;
    mode = next;
    const dusk = mode === 'dusk';
    scene.clearColor = Color4.FromHexString(dusk ? '#A09A9AFF' : '#DCE6E6FF');
    scene.ambientColor = new Color3(0.12, 0.12, 0.12);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = dusk ? 0.000038 : 0.000027;
    scene.fogColor = rgb(dusk ? '#A09A9A' : '#DCE6E6');
    ambient.intensity = dusk ? 0.66 : 0.62;
    ambient.diffuse = rgb(dusk ? '#B1BFE2' : '#E3EDF4');
    ambient.groundColor = rgb(dusk ? '#5E626F' : '#969C98');
    sun.intensity = dusk ? 0.4 : 0.48;
    sun.diffuse = rgb(dusk ? '#FFC58C' : '#FFF4DE');
    sun.direction.set(-0.6, dusk ? -0.25 : -0.75, 0.35);
    skyTexture.update(skyPixels(mode));
    environment.update(environmentPixels(mode), Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE, false);
    for (const kind of Object.keys(materials) as GeometryKind[]) {
      const material = materials[kind];
      material.unfreeze();
      material.diffuseColor.copyFrom(rgb(palettes[mode][kind]));
      material.emissiveColor.set(kind === 'building' && dusk ? 0.29 : 0, kind === 'building' && dusk ? 0.24 : 0, kind === 'building' && dusk ? 0.17 : 0);
      material.freeze();
    }
    for (const material of imported.keys()) applyImportedMode(material);
  };
  setMode(mode);
  return {
    materials, setMode, getMode: () => mode,
    applyImportedMaterial(material) {
      if (disposed || !(material instanceof StandardMaterial || material instanceof PBRMaterial)) return;
      if (!imported.has(material)) imported.set(material, { emission: material.emissiveColor.clone(), glass: /glass|window/i.test(material.name) });
      applyImportedMode(material);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (scene.environmentTexture === environment) scene.environmentTexture = previousEnvironment;
      for (const material of imported.keys()) if (material instanceof PBRMaterial && material.reflectionTexture === environment) material.reflectionTexture = null;
      imported.clear();
      for (const material of Object.values(materials)) material.dispose();
      diffuse.dispose(); emission.dispose(); sky.dispose(); environment.dispose(); ambient.dispose(); sun.dispose();
    },
  };
}
