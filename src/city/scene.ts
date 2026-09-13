import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { buildCityGeometry } from './geometry.ts';
import type { GeometryKind } from './geometry.ts';
import { createCityCollision, createVehicle, stepVehicle } from './driving.ts';
import type { CityData } from './types.ts';

export type CityMode = 'observe' | 'drive';
export interface CityView {
  setMode(mode: CityMode): void;
  focus(x: number, z: number, radius?: number): void;
  resetVehicle(): void;
  getState(): { mode: CityMode; x: number; z: number; yaw: number; speed: number; roadName: string; ready: boolean };
  dispose(): void;
}
const CONTROL_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyR']);
const typingTarget = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,button,a,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');

export function createCityScene(canvas: HTMLCanvasElement, data: CityData): CityView {
  canvas.dataset.engineReady = 'false';
  if (!Engine.IsSupported) throw new Error('当前浏览器不支持 WebGL。');
  const engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, false);
  let scene: Scene | undefined;
  let removeListeners = () => {};
  try {
    scene = new Scene(engine);
    const cityScene = scene;
    scene.clearColor = Color4.FromHexString('#DDE6E8FF');
    scene.ambientColor = new Color3(0.12, 0.12, 0.12);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.000027;
    scene.fogColor = Color3.FromHexString('#DDE6E8');
    const ambient = new HemisphericLight('sky-light', new Vector3(0, 1, 0), scene);
    ambient.intensity = 0.5;
    ambient.groundColor = Color3.FromHexString('#7F898A');
    const sun = new DirectionalLight('daylight', new Vector3(-0.6, -1, 0.35), scene);
    sun.intensity = 0.48;
    sun.diffuse = new Color3(1, 0.97, 0.9);
    const material = (name: string, hex: string) => {
      const result = new StandardMaterial(name, cityScene);
      result.diffuseColor = Color3.FromHexString(hex);
      result.specularColor = Color3.Black();
      result.backFaceCulling = false;
      result.useLogarithmicDepth = true;
      result.freeze();
      return result;
    };
    const materials: Record<GeometryKind, StandardMaterial> = {
      building: material('building-whitebox', '#BDC2BC'),
      land: material('neutral-ground', '#77847F'),
      water: material('river-water', '#326F7B'),
      green: material('green-space', '#648368'),
      road: material('road-ribbons', '#3B4548'),
      bridge: material('schematic-bridges', '#56656B'),
    };
    const bounds = data.meta.bounds;
    const spanX = bounds.maxX - bounds.minX, spanZ = bounds.maxZ - bounds.minZ;
    const span = Math.max(spanX, spanZ);
    // Old fixtures may omit land; an explicit empty array means no land at all.
    // Never put a full plane beneath the supplied water/green cutouts.
    if (data.land === undefined) {
      const ground = MeshBuilder.CreateGround('study-area-ground', { width: spanX + 10, height: spanZ + 10, subdivisions: 1 }, scene);
      ground.position.set((bounds.minX + bounds.maxX) / 2, -0.04, (bounds.minZ + bounds.maxZ) / 2);
      ground.material = materials.land;
      ground.isPickable = false;
      ground.freezeWorldMatrix();
    }
    for (const tile of buildCityGeometry(data)) {
      const mesh = new Mesh(tile.key, scene);
      const vertices = new VertexData();
      vertices.positions = tile.positions;
      vertices.normals = tile.normals;
      vertices.indices = tile.indices;
      vertices.applyToMesh(mesh, false);
      mesh.position.set(tile.x, 0, tile.z);
      mesh.material = materials[tile.kind];
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
    }

    const center = new Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
    const observe = new ArcRotateCamera('city-observer', -Math.PI * 0.62, 0.67, Math.max(3000, span * 0.92), center, scene);
    observe.fov = 0.88;
    observe.lowerRadiusLimit = 12;
    observe.upperRadiusLimit = Math.max(24000, span * 3);
    observe.lowerBetaLimit = 0.05;
    observe.upperBetaLimit = Math.PI / 2 - 0.015;
    observe.wheelDeltaPercentage = 0.015;
    observe.panningSensibility = 30;
    observe.pinchDeltaPercentage = 0.005;
    observe.minZ = 0.5;
    observe.maxZ = 50000;
    observe.keysUp = []; observe.keysDown = []; observe.keysLeft = []; observe.keysRight = [];
    observe.attachControl(canvas, true);
    const chase = new FreeCamera('vehicle-chase', Vector3.Zero(), scene);
    chase.inputs.clear();
    chase.minZ = 0.12;
    chase.maxZ = 50000;
    chase.fov = 0.9;
    scene.activeCamera = observe;

    const car = new TransformNode('placeholder-car', scene);
    const orange = material('placeholder-orange', '#E28A43');
    const dark = material('placeholder-dark', '#384950');
    const part = (name: string, size: { width: number; height: number; depth: number }, x: number, y: number, z: number, mat: StandardMaterial) => {
      const mesh = MeshBuilder.CreateBox(name, size, cityScene);
      mesh.parent = car;
      mesh.position.set(x, y, z);
      mesh.material = mat;
      mesh.isPickable = false;
    };
    part('car-body', { width: 1.8, height: 0.75, depth: 4.2 }, 0, 0.7, 0, orange);
    part('car-cabin', { width: 1.55, height: 0.65, depth: 1.95 }, 0, 1.37, -0.2, dark);
    part('car-front-mark', { width: 1.3, height: 0.12, depth: 0.06 }, 0, 0.95, 2.13, material('car-lamps', '#F0E4BC'));
    for (const x of [-0.92, 0.92]) for (const z of [-1.32, 1.32]) part('car-wheel', { width: 0.3, height: 0.63, depth: 0.65 }, x, 0.39, z, dark);

    const collision = createCityCollision(data);
    let vehicle = createVehicle(data.spawn);
    let mode: CityMode = 'observe', ready = false, disposed = false;
    const keys = new Set<string>();
    let roadName = data.roads.find(road => road.id === data.spawn.roadId)?.name || '未命名道路';
    let nextRoadCheck = 0;
    const chasePosition = new Vector3(), chaseTarget = new Vector3();
    const updateCar = () => { car.position.set(vehicle.x, 0.1, vehicle.z); car.rotation.y = vehicle.yaw; };
    const updateCamera = (dt: number, snap = false) => {
      const sx = Math.sin(vehicle.yaw), cz = Math.cos(vehicle.yaw);
      const distance = 12 + Math.min(Math.abs(vehicle.speed) * 0.12, 4);
      chasePosition.set(vehicle.x - sx * distance, 6.4, vehicle.z - cz * distance);
      if (snap) chase.position.copyFrom(chasePosition);
      else Vector3.LerpToRef(chase.position, chasePosition, 1 - Math.exp(-dt * 6), chase.position);
      chaseTarget.set(vehicle.x + sx * 8, 1.3, vehicle.z + cz * 8);
      chase.setTarget(chaseTarget);
    };
    const resetVehicle = () => {
      if (disposed) return;
      vehicle = createVehicle(data.spawn); keys.clear(); updateCar(); updateCamera(0, true); nextRoadCheck = 0;
      roadName = data.roads.find(road => road.id === data.spawn.roadId)?.name || '未命名道路';
    };
    const setMode = (next: CityMode) => {
      if (disposed || next === mode) return;
      keys.clear(); mode = next; vehicle = { ...vehicle, speed: 0 };
      if (mode === 'drive') {
        observe.detachControl(); updateCamera(0, true); cityScene.activeCamera = chase;
        canvas.focus({ preventScroll: true });
      }
      else {
        observe.setTarget(new Vector3(vehicle.x, 20, vehicle.z)); observe.radius = 850;
        cityScene.activeCamera = observe; observe.attachControl(canvas, true);
      }
    };
    const keyDown = (event: KeyboardEvent) => {
      if (mode !== 'drive' || typingTarget(event.target) || !CONTROL_KEYS.has(event.code)) return;
      event.preventDefault();
      if (event.code === 'KeyR') { if (!event.repeat) resetVehicle(); return; }
      keys.add(event.code);
    };
    const keyUp = (event: KeyboardEvent) => { keys.delete(event.code); };
    const clearKeys = () => keys.clear();
    const onFocus = (event: FocusEvent) => { if (typingTarget(event.target)) keys.clear(); };
    const resize = () => { engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5)); engine.resize(); };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', clearKeys);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', clearKeys);
    document.addEventListener('focusin', onFocus);
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    resizeObserver?.observe(canvas);
    removeListeners = () => {
      window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', clearKeys); window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', clearKeys); document.removeEventListener('focusin', onFocus);
      resizeObserver?.disconnect(); keys.clear();
    };
    updateCar(); resize();
    scene.onAfterRenderObservable.addOnce(() => { if (!disposed) { ready = true; canvas.dataset.engineReady = 'true'; } });
    engine.runRenderLoop(() => {
      if (disposed || document.hidden) return;
      const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
      if (mode === 'drive') {
        const pressed = (a: string, b: string) => keys.has(a) || keys.has(b) ? 1 : 0;
        vehicle = stepVehicle(vehicle, { throttle: pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'), steer: pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'), brake: keys.has('Space') }, dt, collision.blocked);
        updateCar(); updateCamera(dt);
      }
      nextRoadCheck -= dt;
      if (nextRoadCheck <= 0) { roadName = collision.nearestRoad(vehicle.x, vehicle.z)?.road.name || '未命名道路'; nextRoadCheck = 0.25; }
      cityScene.render();
    });
    return {
      setMode, resetVehicle,
      focus(x, z, radius = 1000) {
        if (disposed || !Number.isFinite(x) || !Number.isFinite(z)) return;
        setMode('observe');
        observe.setTarget(new Vector3(x, 45, z));
        observe.radius = Math.max(30, Math.min(observe.upperRadiusLimit!, Number.isFinite(radius) ? radius : 1000));
        observe.beta = 0.85;
      },
      getState: () => ({ mode, x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw, speed: vehicle.speed, roadName, ready: ready && !disposed }),
      dispose() {
        if (disposed) return;
        disposed = true; ready = false; canvas.dataset.engineReady = 'false';
        removeListeners(); engine.stopRenderLoop(); observe.detachControl(); cityScene.dispose(); engine.dispose();
      },
    };
  } catch (error) {
    removeListeners(); scene?.dispose(); engine.dispose();
    throw error;
  }
}
