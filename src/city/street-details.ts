import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { CityCollision } from './driving.ts';
import type { CityData } from './types.ts';
import { buildStreetPlan, createLampCollision, MAX_VISIBLE_LAMPS, selectVisibleLamps } from './street-plan.ts';
import type { LampSite, MarkingColor, StreetMarking } from './street-plan.ts';

export interface StreetDetails {
  update(focus: { x: number; z: number }, mode: 'day' | 'dusk'): void;
  blocked(x: number, z: number): boolean;
  dispose(): void;
  readonly stats: { markedRoads: number; markingTriangles: number; lampSites: number; visibleLamps: number };
}

type Geometry = { positions: number[]; normals: number[]; indices: number[] };
type MarkingTile = Geometry & { x: number; z: number; color: MarkingColor };
const TILE_SIZE = 512;
const emptyGeometry = (): Geometry => ({ positions: [], normals: [], indices: [] });

function createMesh(name: string, geometry: Geometry, material: PBRMaterial, scene: Scene): Mesh {
  const mesh = new Mesh(name, scene);
  const vertices = new VertexData();
  vertices.positions = geometry.positions;
  vertices.normals = geometry.normals;
  vertices.indices = geometry.indices;
  vertices.applyToMesh(mesh, false);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  return mesh;
}

function addMarking(tile: MarkingTile, mark: StreetMarking): void {
  const dx = mark.b[0] - mark.a[0], dz = mark.b[1] - mark.a[1], length = Math.hypot(dx, dz);
  const nx = -dz / length * mark.width / 2, nz = dx / length * mark.width / 2;
  const offset = tile.positions.length / 3;
  for (const [x, z] of [
    [mark.a[0] + nx, mark.a[1] + nz], [mark.a[0] - nx, mark.a[1] - nz],
    [mark.b[0] - nx, mark.b[1] - nz], [mark.b[0] + nx, mark.b[1] + nz],
  ]) {
    tile.positions.push(x - tile.x, mark.y, z - tile.z);
    tile.normals.push(0, 1, 0);
  }
  tile.indices.push(offset, offset + 2, offset + 1, offset, offset + 3, offset + 2);
}

function addBox(geometry: Geometry, width: number, height: number, depth: number, centre: Vector3, tilt = 0): void {
  const x = width / 2, y = height / 2, z = depth / 2;
  const vertices = [
    [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]],
    [[x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]],
    [[x, -y, z], [x, -y, -z], [x, y, -z], [x, y, z]],
    [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]],
    [[-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z]],
    [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]],
  ];
  const normals = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
  const transform = Matrix.RotationX(tilt);
  vertices.forEach((face, faceIndex) => {
    const offset = geometry.positions.length / 3;
    const normal = Vector3.TransformNormal(Vector3.FromArray(normals[faceIndex]), transform);
    for (const vertex of face) {
      const point = Vector3.TransformCoordinates(Vector3.FromArray(vertex), transform).add(centre);
      geometry.positions.push(point.x, point.y, point.z);
      geometry.normals.push(normal.x, normal.y, normal.z);
    }
    geometry.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  });
}

function addPole(geometry: Geometry): void {
  const sides = 8, bottom = 0.32, height = 7.48, lowerRadius = 0.12, upperRadius = 0.065;
  for (let i = 0; i < sides; i++) {
    const a = i * Math.PI * 2 / sides, b = (i + 1) * Math.PI * 2 / sides;
    const offset = geometry.positions.length / 3;
    const normal = new Vector3(Math.cos((a + b) / 2), (lowerRadius - upperRadius) / height, Math.sin((a + b) / 2)).normalize();
    for (const [angle, radius, y] of [[a, lowerRadius, bottom], [a, upperRadius, bottom + height], [b, upperRadius, bottom + height], [b, lowerRadius, bottom]]) {
      geometry.positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      geometry.normals.push(normal.x, normal.y, normal.z);
    }
    geometry.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3);
  }
}

/** Two shared low-poly meshes: painted steel and a luminous inset under the housing. */
function lampGeometry(): { metal: Geometry; cap: Geometry } {
  const metal = emptyGeometry(), cap = emptyGeometry();
  addBox(metal, 0.56, 0.32, 0.56, new Vector3(0, 0.16, 0));
  addPole(metal);
  addBox(metal, 0.12, 0.12, 1.95, new Vector3(0, 7.82, 0.88), -0.22);
  addBox(metal, 0.54, 0.18, 0.92, new Vector3(0, 8.01, 1.81));
  addBox(cap, 0.44, 0.055, 0.77, new Vector3(0, 7.915, 1.81));
  return { metal, cap };
}

export function createStreetDetails(scene: Scene, data: CityData, collision: CityCollision): StreetDetails {
  const plan = buildStreetPlan(data, collision);
  const blockedByLamp = createLampCollision(plan.lamps);
  const ownedMeshes: Mesh[] = [];
  const material = (name: string, hex: string) => {
    const result = new PBRMaterial(name, scene);
    result.albedoColor = Color3.FromHexString(hex).toLinearSpace();
    result.metallic = 0; result.roughness = .88; result.maxSimultaneousLights = 2;
    result.backFaceCulling = false;
    result.useLogarithmicDepth = true;
    // HDR and shadow uniform updates remain live.
    return result;
  };
  const white = material('street-paint-white', '#DFDFCC');
  const yellow = material('street-paint-yellow', '#D9A83D');
  const steel = material('street-lamp-steel', '#566065');
  const cap = material('street-lamp-lens', '#E1D7B6');
  cap.unfreeze(); // Lens emission changes at runtime; its uniforms must stay live.
  const tiles = new Map<string, MarkingTile>();
  for (const mark of plan.markings) {
    const x = Math.floor((mark.a[0] + mark.b[0]) / 2 / TILE_SIZE) * TILE_SIZE;
    const z = Math.floor((mark.a[1] + mark.b[1]) / 2 / TILE_SIZE) * TILE_SIZE;
    const key = `${mark.color}:${x}:${z}`;
    let tile = tiles.get(key);
    if (!tile) { tile = { ...emptyGeometry(), x, z, color: mark.color }; tiles.set(key, tile); }
    addMarking(tile, mark);
  }
  let markingTriangles = 0;
  for (const [key, tile] of tiles) {
    const mesh = createMesh(`street-markings:${key}`, tile, tile.color === 'white' ? white : yellow, scene);
    mesh.position.set(tile.x, 0, tile.z);
    mesh.freezeWorldMatrix();
    markingTriangles += mesh.getTotalIndices() / 3;
    ownedMeshes.push(mesh);
  }

  const geometry = lampGeometry();
  const lampMeshes = [createMesh('street-lamps:steel', geometry.metal, steel, scene), createMesh('street-lamps:lens', geometry.cap, cap, scene)];
  const matrices = new Float32Array(MAX_VISIBLE_LAMPS * 16);
  for (const mesh of lampMeshes) {
    // Thin instances require an enabled source mesh with real prototype geometry.
    // Hide only while count is zero, otherwise Babylon would draw the origin prototype.
    mesh.setEnabled(false);
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.freezeWorldMatrix();
    ownedMeshes.push(mesh);
  }
  const markedRoads = new Set(plan.markings.map(mark => mark.roadId)).size;
  let visible: LampSite[] = [];
  let currentMode: 'day' | 'dusk' = 'day';
  let lastFocus = { x: Infinity, z: Infinity };
  let disposed = false;

  const details: StreetDetails = {
    update(focus, mode) {
      if (disposed) return;
      if (mode !== currentMode) {
        cap.unfreeze();
        cap.emissiveColor = mode === 'dusk' ? new Color3(1, 0.64, 0.25) : Color3.Black();
        currentMode = mode;
      }
      if (focus.x === lastFocus.x && focus.z === lastFocus.z) return;
      lastFocus = { x: focus.x, z: focus.z };
      const next = selectVisibleLamps(plan.lamps, focus);
      if (next.length === visible.length && next.every((lamp, index) => lamp.id === visible[index].id)) return;
      visible = next;
      for (let i = 0; i < visible.length; i++) {
        const lamp = visible[i];
        Matrix.Compose(Vector3.OneReadOnly, Quaternion.RotationYawPitchRoll(lamp.yaw, 0, 0), new Vector3(lamp.x, 0.075, lamp.z)).copyToArray(matrices, i * 16);
      }
      for (const mesh of lampMeshes) {
        mesh.thinInstanceCount = visible.length;
        mesh.setEnabled(visible.length > 0);
        if (visible.length) {
          mesh.thinInstanceBufferUpdated('matrix');
          mesh.thinInstanceRefreshBoundingInfo();
        }
      }
    },
    blocked: (x, z) => !disposed && blockedByLamp(x, z),
    dispose() {
      if (disposed) return;
      disposed = true;
      visible = [];
      for (const mesh of ownedMeshes) mesh.dispose();
      for (const ownedMaterial of [white, yellow, steel, cap]) ownedMaterial.dispose();
    },
    get stats() { return { markedRoads, markingTriangles, lampSites: plan.lamps.length, visibleLamps: visible.length }; },
  };
  details.update(data.spawn, 'day');
  return details;
}
