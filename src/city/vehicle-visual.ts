import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { LightingMode } from './look.ts';

export interface VehicleVisual {
  root: TransformNode;
  /** Signed metres travelled since the previous frame; speed is metres/second. */
  update(distance: number, speed: number): void;
  setMode(mode: LightingMode): void;
  dispose(): void;
  stats: { meshes: number; triangles: number };
}
type Point3 = [number, number, number];

/** Original unbranded coupe. All dimensions and styling are authored estimates. */
export function createCityVehicle(scene: Scene): VehicleVisual {
  const root = new TransformNode('original-city-coupe', scene);
  const coachwork = new TransformNode('coupe-coachwork', scene);
  coachwork.parent = root;
  const meshes: Mesh[] = [], ownedMaterials: StandardMaterial[] = [];
  const material = (name: string, color: string, shine = 0.15) => {
    const mat = new StandardMaterial(`coupe-${name}`, scene);
    mat.diffuseColor = Color3.FromHexString(color);
    mat.specularColor = new Color3(shine, shine, shine);
    mat.specularPower = 64;
    mat.useLogarithmicDepth = true;
    ownedMaterials.push(mat);
    return mat;
  };
  const paint = material('copper-paint', '#C96D48', 0.65);
  const glass = material('smoked-glass', '#344E5B', 0.9);
  const trim = material('graphite-trim', '#263239', 0.2);
  const rubber = material('rubber', '#202329', 0.035);
  const alloy = material('alloy', '#A2AAA8', 0.75);
  const head = material('headlamps', '#DDDCC5', 0.7);
  const tail = material('taillamps', '#9F302A', 0.4);
  for (const mat of [paint, glass]) {
    mat.reflectionTexture = scene.environmentTexture;
    mat.reflectionFresnelParameters = new FresnelParameters({ bias: 0.02, power: 3,
      leftColor: Color3.White().scale(mat === glass ? 0.55 : 0.24), rightColor: Color3.White().scale(0.025) });
  }
  const own = (mesh: Mesh, mat: StandardMaterial, parent = coachwork) => {
    mesh.parent = parent; mesh.material = mat; mesh.isPickable = false; meshes.push(mesh);
    return mesh;
  };
  const box = (name: string, size: Point3, at: Point3, mat: StandardMaterial, parent = coachwork) => {
    const mesh = own(MeshBuilder.CreateBox(name, { width: size[0], height: size[1], depth: size[2] }, scene), mat, parent);
    mesh.position.set(...at);
    return mesh;
  };
  const panels = (name: string, faces: Point3[][], mat: StandardMaterial) => {
    const mesh = own(new Mesh(name, scene), mat), data = new VertexData();
    const positions: number[] = [], indices: number[] = [], normals: number[] = [];
    for (const face of faces) {
      const offset = positions.length / 3;
      for (const vertex of face) positions.push(...vertex);
      for (let i = 1; i < face.length - 1; i++) indices.push(offset, offset + i, offset + i + 1);
    }
    VertexData.ComputeNormals(positions, indices, normals);
    data.positions = positions; data.normals = normals; data.indices = indices; data.applyToMesh(mesh);
    return mesh;
  };
  // Clockwise outward panels form a bevelled body, sloping hood and rear deck.
  const sections = [
    { z: -2.1, w: 0.75, y: 0.66 }, { z: -1.55, w: 0.87, y: 0.81 },
    { z: -0.85, w: 0.88, y: 0.83 }, { z: 0.78, w: 0.87, y: 0.8 },
    { z: 1.55, w: 0.83, y: 0.72 }, { z: 2.1, w: 0.73, y: 0.59 },
  ];
  const bodyFaces: Point3[][] = [];
  for (let i = 0; i < sections.length - 1; i++) {
    const a = sections[i], b = sections[i + 1];
    bodyFaces.push([[-a.w, a.y, a.z], [a.w, a.y, a.z], [b.w, b.y, b.z], [-b.w, b.y, b.z]]);
    for (const side of [-1, 1]) {
      const face: Point3[] = [[side * a.w, a.y, a.z], [side * a.w * 0.94, 0.23, a.z], [side * b.w * 0.94, 0.23, b.z], [side * b.w, b.y, b.z]];
      bodyFaces.push(side === 1 ? face : face.reverse());
    }
  }
  for (const i of [0, sections.length - 1]) {
    const a = sections[i], face: Point3[] = [[-a.w, a.y, a.z], [a.w, a.y, a.z], [a.w * 0.94, 0.23, a.z], [-a.w * 0.94, 0.23, a.z]];
    bodyFaces.push(i === 0 ? face.reverse() : face);
  }
  panels('coupe-sculpted-body', bodyFaces, paint);
  box('coupe-lower-sill', [1.57, 0.16, 3.65], [0, 0.28, -0.05], trim);
  const rearBase: Point3[] = [[-0.76, 0.84, -1.25], [0.76, 0.84, -1.25]];
  const rearTop: Point3[] = [[-0.64, 1.34, -0.65], [0.64, 1.34, -0.65]];
  const frontTop: Point3[] = [[-0.62, 1.36, 0.23], [0.62, 1.36, 0.23]];
  const frontBase: Point3[] = [[-0.76, 0.82, 0.94], [0.76, 0.82, 0.94]];
  panels('coupe-windshield', [[frontTop[0], frontTop[1], frontBase[1], frontBase[0]]], glass);
  panels('coupe-rear-window', [[rearBase[0], rearBase[1], rearTop[1], rearTop[0]]], glass);
  panels('coupe-roof', [[rearTop[0], rearTop[1], frontTop[1], frontTop[0]]], paint);
  const sideFaces: Point3[][] = [];
  for (const side of [0, 1]) {
    const face = [rearBase[side], rearTop[side], frontTop[side], frontBase[side]];
    sideFaces.push(side === 0 ? face : face.reverse());
    const x = side === 0 ? -0.77 : 0.77;
    box(`coupe-window-pillar-${side}`, [0.065, 0.47, 0.055], [x * 0.91, 1.08, -0.44], paint);
    box(`coupe-door-handle-${side}`, [0.045, 0.035, 0.2], [x * 1.14, 0.7, -0.4], alloy);
    box(`coupe-mirror-${side}`, [0.11, 0.095, 0.16], [side === 0 ? -0.845 : 0.845, 0.91, 0.57], paint);
  }
  panels('coupe-side-glass', sideFaces, glass);
  // Double-sided panels avoid missing narrow pillars at close chase-camera angles.
  paint.backFaceCulling = glass.backFaceCulling = false;
  box('coupe-front-grille', [0.81, 0.13, 0.045], [0, 0.37, 2.08], trim);
  box('coupe-rear-inset', [1.3, 0.14, 0.025], [0, 0.4, -2.105], trim);
  for (const side of [-1, 1]) {
    box(`coupe-headlamp-${side}`, [0.38, 0.105, 0.055], [side * 0.47, 0.535, 2.085], head);
    box(`coupe-taillamp-${side}`, [0.38, 0.105, 0.045], [side * 0.48, 0.595, -2.105], tail);
  }
  const wheels: TransformNode[] = [];
  for (const x of [-0.79, 0.79]) for (const z of [-1.32, 1.32]) {
    const pivot = new TransformNode(`coupe-wheel-pivot-${x}-${z}`, scene);
    pivot.parent = root; pivot.position.set(x, 0.24, z); wheels.push(pivot);
    const tire = own(MeshBuilder.CreateCylinder('coupe-round-tire', { diameter: 0.62, height: 0.22, tessellation: 16 }, scene), rubber, pivot);
    tire.rotation.z = Math.PI / 2;
    const rim = own(MeshBuilder.CreateCylinder('coupe-alloy-rim', { diameter: 0.4, height: 0.225, tessellation: 12 }, scene), alloy, pivot);
    rim.rotation.z = Math.PI / 2;
    // Asymmetric spoke accents make the real wheel rotation readable.
    for (const spoke of [0, 1, 2]) {
      const accent = box('coupe-rim-spoke', [0.23, 0.31, 0.045], [0, 0, 0], trim, pivot);
      accent.rotation.x = spoke * Math.PI / 3;
    }
  }
  let mode: LightingMode = 'day', angle = 0, disposed = false;
  const setMode = (next: LightingMode) => {
    if (disposed) return;
    mode = next;
    head.unfreeze(); tail.unfreeze();
    head.emissiveColor.set(mode === 'dusk' ? 0.82 : 0.12, mode === 'dusk' ? 0.73 : 0.11, mode === 'dusk' ? 0.47 : 0.08);
    tail.emissiveColor.set(mode === 'dusk' ? 0.46 : 0.12, 0.02, 0.012);
    // These lens colours change with lighting; keep their GPU uniforms live.
  };
  setMode(mode);
  for (const mat of ownedMaterials) if(mat!==head&&mat!==tail)mat.freeze();
  const stats = { meshes: meshes.length, triangles: meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0) };
  return {
    root, stats, setMode,
    update(distance, speed) {
      if (disposed || !Number.isFinite(distance) || !Number.isFinite(speed)) return;
      angle = (angle + distance / 0.31) % (Math.PI * 2);
      for (const wheel of wheels) wheel.rotation.x = angle;
      coachwork.position.y = Math.sin(angle * 2) * 0.006 * Math.min(Math.abs(speed) / 12, 1);
    },
    dispose() {
      if (disposed) return;
      disposed = true; root.dispose();
      for (const mat of ownedMaterials) mat.dispose();
    },
  };
}
