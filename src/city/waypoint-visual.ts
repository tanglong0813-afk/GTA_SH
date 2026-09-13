import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

export interface WaypointVisual {
  setTarget(point: { x: number; z: number } | null): void;
  dispose(): void;
  stats: { meshes: number; triangles: number };
}

/** An abstract gameplay marker, not a representation of surveyed street furniture. */
export function createWaypointVisual(scene: Scene): WaypointVisual {
  const root = new TransformNode('exploration-gameplay-marker', scene);
  root.position.y = 0.18;
  const materials: StandardMaterial[] = [], meshes: Mesh[] = [];
  const material = (name: string, color: string, glow: number) => {
    const mat = new StandardMaterial(`exploration-${name}`, scene);
    mat.diffuseColor = Color3.FromHexString(color);
    mat.emissiveColor = mat.diffuseColor.scale(glow);
    mat.specularColor.set(0.06, 0.06, 0.06);
    mat.useLogarithmicDepth = true;
    materials.push(mat);
    return mat;
  };
  const gold = material('gold-marker', '#F1C768', 0.22);
  const teal = material('teal-marker', '#62C9B7', 0.25);
  const own = (mesh: Mesh, mat: StandardMaterial) => {
    mesh.parent = root; mesh.material = mat; mesh.isPickable = false; meshes.push(mesh);
    return mesh;
  };
  const ring = own(new Mesh('exploration-ground-ring', scene), gold);
  const ringData = new VertexData(), positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const segments = 48;
  for (let index = 0; index <= segments; index++) {
    const angle = index * Math.PI * 2 / segments, x = Math.cos(angle), z = Math.sin(angle);
    positions.push(x * 2.16, 0, z * 2.16, x * 2.3, 0, z * 2.3);
    normals.push(0, 1, 0, 0, 1, 0);
    if (index < segments) {
      const start = index * 2;
      indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
    }
  }
  ringData.positions = positions; ringData.normals = normals; ringData.indices = indices;
  ringData.applyToMesh(ring);
  // The flat ring remains legible from either side of its shallow raised gameplay plane.
  gold.backFaceCulling = false;
  const stem = own(MeshBuilder.CreateCylinder('exploration-beacon-stem', {
    height: 0.72, diameter: 0.035, tessellation: 6,
  }, scene), teal);
  stem.position.y = 0.36;
  const beacon = own(new Mesh('exploration-beacon-diamond', scene), gold);
  const beaconData = new VertexData();
  beaconData.positions = [0, 1.12, 0, -0.17, 0.9, 0, 0, 0.9, 0.17, 0.17, 0.9, 0, 0, 0.9, -0.17, 0, 0.68, 0];
  beaconData.indices = [0, 2, 1, 0, 3, 2, 0, 4, 3, 0, 1, 4, 5, 1, 2, 5, 2, 3, 5, 3, 4, 5, 4, 1];
  const beaconNormals: number[] = [];
  VertexData.ComputeNormals(beaconData.positions, beaconData.indices, beaconNormals);
  beaconData.normals = beaconNormals; beaconData.applyToMesh(beacon);
  for (const mat of materials) mat.freeze();
  root.setEnabled(false);
  const stats = { meshes: meshes.length, triangles: meshes.reduce((sum, mesh) => sum + mesh.getTotalIndices() / 3, 0) };
  let disposed = false;
  return {
    stats,
    setTarget(point) {
      if (disposed) return;
      const visible = point !== null && Number.isFinite(point.x) && Number.isFinite(point.z);
      if (visible && point) { root.position.x = point.x; root.position.z = point.z; }
      root.setEnabled(visible);
    },
    dispose() {
      if (disposed) return;
      disposed = true; root.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}
