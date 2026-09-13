import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';

export interface CharacterVisual {
  /** Feet at local y=0; faces local +z. Position and heading belong to the caller. */
  root: TransformNode;
  update(distanceDelta: number, speed: number, dt: number): void;
  setVisible(visible: boolean): void;
  dispose(): void;
  stats: { meshes: number; triangles: number; height: number };
}

type Point3 = [number, number, number];
interface Limb {
  shoulder: TransformNode;
  elbow: TransformNode;
  hip: TransformNode;
  knee: TransformNode;
  ankle: TransformNode;
}

/** Original procedural adult, with authored proportions and no external assets. */
export function createCharacterVisual(scene: Scene): CharacterVisual {
  const root = new TransformNode('original-city-walker', scene);
  const meshes: Mesh[] = [], materials: StandardMaterial[] = [];
  const pivot = (name: string, parent: TransformNode, at: Point3) => {
    const node = new TransformNode(`walker-${name}`, scene);
    node.parent = parent; node.position.set(...at);
    return node;
  };
  const hips = pivot('hips', root, [0, 0.88, 0]);
  const upperBody = pivot('upper-body', hips, [0, 0, 0]);
  const material = (name: string, color: string) => {
    const mat = new StandardMaterial(`walker-${name}`, scene);
    mat.diffuseColor = Color3.FromHexString(color);
    mat.specularColor.set(0.065, 0.065, 0.065);
    mat.useLogarithmicDepth = true;
    materials.push(mat);
    return mat;
  };
  const skin = material('warm-skin', '#C88B67');
  const shirt = material('teal-shirt', '#328D87');
  const coral = material('coral-detail', '#DE845B');
  const trousers = material('navy-trousers', '#293E4B');
  const hair = material('dark-hair', '#302C2A');
  const face = material('face-details', '#31272A');
  const shoe = material('cream-shoes', '#E6DECB');
  const sole = material('shoe-soles', '#536365');
  const own = (mesh: Mesh, mat: StandardMaterial, parent: TransformNode, at: Point3) => {
    mesh.parent = parent; mesh.position.set(...at); mesh.material = mat;
    mesh.isPickable = false; meshes.push(mesh);
    return mesh;
  };
  const box = (name: string, size: Point3, at: Point3, mat: StandardMaterial, parent = upperBody) =>
    own(MeshBuilder.CreateBox(`walker-${name}`, { width: size[0], height: size[1], depth: size[2] }, scene), mat, parent, at);
  const round = (name: string, size: Point3, at: Point3, mat: StandardMaterial, parent = upperBody, segments = 4) =>
    own(MeshBuilder.CreateSphere(`walker-${name}`, { diameterX: size[0], diameterY: size[1], diameterZ: size[2], segments }, scene), mat, parent, at);
  const tapered = (name: string, height: number, top: number, bottom: number, depthScale: number,
    at: Point3, mat: StandardMaterial, parent = upperBody) => {
    const mesh = own(MeshBuilder.CreateCylinder(`walker-${name}`, {
      height, diameterTop: top, diameterBottom: bottom, tessellation: 8, subdivisions: 1,
    }, scene), mat, parent, at);
    mesh.scaling.z = depthScale;
    return mesh;
  };

  tapered('pelvis', 0.17, 0.32, 0.29, 0.68, [0, 0.055, 0], trousers, hips);
  tapered('shirt-body', 0.43, 0.43, 0.33, 0.57, [0, 0.29, 0], shirt);
  tapered('collar', 0.035, 0.13, 0.15, 0.8, [0, 0.515, 0], coral);
  tapered('neck', 0.09, 0.09, 0.095, 0.9, [0, 0.56, 0], skin);
  round('head', [0.215, 0.245, 0.215], [0, 0.71, 0], skin, upperBody, 6);
  round('hair-cap', [0.222, 0.13, 0.222], [0, 0.805, -0.006], hair);
  const fringe = box('swept-fringe', [0.182, 0.042, 0.046], [-0.009, 0.764, 0.084], hair);
  fringe.rotation.z = -0.075;
  for (const side of [-1, 1]) {
    round(`ear-${side}`, [0.038, 0.05, 0.038], [side * 0.109, 0.704, 0], skin, upperBody, 3);
    box(`eye-${side}`, [0.021, 0.014, 0.013], [side * 0.043, 0.723, 0.102], face);
  }
  box('nose', [0.026, 0.034, 0.037], [0, 0.688, 0.105], skin);
  box('mouth', [0.043, 0.009, 0.009], [0, 0.655, 0.099], face);
  box('shirt-seam', [0.033, 0.22, 0.012], [-0.072, 0.325, 0.115], coral);

  const limbs: Limb[] = [];
  for (const side of [-1, 1]) {
    const shoulder = pivot(`shoulder-${side}`, upperBody, [side * 0.215, 0.49, 0]);
    shoulder.rotation.z = side * 0.075;
    tapered(`sleeve-${side}`, 0.18, 0.15, 0.125, 0.88, [0, -0.075, 0], shirt, shoulder);
    tapered(`upper-arm-${side}`, 0.135, 0.098, 0.083, 0.95, [0, -0.2075, 0], skin, shoulder);
    const elbow = pivot(`elbow-${side}`, shoulder, [0, -0.27, 0]);
    tapered(`forearm-${side}`, 0.24, 0.086, 0.062, 0.95, [0, -0.12, 0], skin, elbow);
    round(`hand-${side}`, [0.068, 0.115, 0.073], [0, -0.28, 0], skin, elbow, 3);
    const hip = pivot(`hip-${side}`, hips, [side * 0.09, 0, 0]);
    tapered(`thigh-${side}`, 0.405, 0.175, 0.127, 0.91, [0, -0.1975, 0], trousers, hip);
    const knee = pivot(`knee-${side}`, hip, [0, -0.4, 0]);
    tapered(`shin-${side}`, 0.375, 0.126, 0.096, 0.93, [0, -0.1875, 0], trousers, knee);
    const ankle = pivot(`ankle-${side}`, knee, [0, -0.395, 0]);
    box(`shoe-${side}`, [0.131, 0.075, 0.25], [0, -0.0225, 0.045], shoe, ankle);
    box(`sole-${side}`, [0.139, 0.025, 0.26], [0, -0.0725, 0.045], sole, ankle);
    limbs.push({ shoulder, elbow, hip, knee, ankle });
  }
  for (const mat of materials) mat.freeze();
  const stats = {
    meshes: meshes.length,
    triangles: meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0),
    height: 1.75,
  };
  let phase = 0, gait = 0, running = 0, idleTime = 0, disposed = false;
  return {
    root, stats,
    setVisible(visible) { if (!disposed) root.setEnabled(visible); },
    update(distanceDelta, speed, dt) {
      if (disposed || !Number.isFinite(distanceDelta) || !Number.isFinite(speed) || !Number.isFinite(dt)) return;
      const elapsed = Math.max(0, Math.min(dt, 0.1));
      const travelled = Math.abs(distanceDelta), velocity = Math.abs(speed);
      const moving = travelled > 0.00001 && velocity > 0.025;
      const blend = 1 - Math.exp(-elapsed * 14);
      gait += ((moving ? Math.min(velocity / 2.2, 1) : 0) - gait) * blend;
      running += ((moving ? Math.max(0, Math.min((velocity - 2.2) / 2.3, 1)) : 0) - running) * blend;
      // Phase advances only with actual ground travel, so pushing into a wall cannot walk in place.
      if (moving) phase = (phase + travelled * Math.PI * 2 / (1.85 + running)) % (Math.PI * 2);
      idleTime = (idleTime + elapsed) % (Math.PI * 200);
      const stride = (0.44 + running * 0.27) * gait;
      let minimumLift = Infinity;
      for (let index = 0; index < limbs.length; index++) {
        const limb = limbs[index], swing = Math.sin(phase + index * Math.PI);
        limb.hip.rotation.x = swing * stride;
        limb.knee.rotation.x = Math.max(0, -swing) * (0.6 + running * 0.58) * gait;
        // Counter-rotation keeps shoe soles horizontal; the lower planted foot stays on the ground.
        limb.ankle.rotation.x = -limb.hip.rotation.x - limb.knee.rotation.x;
        const lift = 0.795 - 0.4 * Math.cos(limb.hip.rotation.x)
          - 0.395 * Math.cos(limb.hip.rotation.x + limb.knee.rotation.x);
        minimumLift = Math.min(minimumLift, lift);
        limb.shoulder.rotation.x = -swing * (0.34 + running * 0.22) * gait;
        limb.elbow.rotation.x = -0.065 - running * 0.6 - Math.max(0, swing) * 0.17 * gait;
      }
      hips.position.y = 0.88 - minimumLift;
      upperBody.rotation.y = Math.sin(phase) * 0.035 * gait;
      // Breathing moves the upper body only; feet retain the caller's ground plane.
      upperBody.position.y = Math.sin(idleTime * 1.8) * 0.0025 * (1 - gait);
    },
    dispose() {
      if (disposed) return;
      disposed = true; root.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}
