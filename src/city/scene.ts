import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { buildCityGeometry } from './geometry.ts';
import { createCityCollision, createVehicle, stepVehicle } from './driving.ts';
import type { CityData } from './types.ts';
import {createCityLook,type CityLook,type LightingMode} from './look.ts';
import {createCityVehicle,type VehicleVisual} from './vehicle-visual.ts';
import {createStreetDetails,type StreetDetails} from './street-details.ts';
import {loadLandmarkAssets,type LandmarkAssets} from './landmarks.ts';

export type CityMode = 'observe' | 'drive';
export interface CityView {
  setMode(mode: CityMode): void;
  setLighting(mode: LightingMode): void;
  focus(x: number, z: number, radius?: number): void;
  resetVehicle(): void;
  getState(): { mode: CityMode; x: number; z: number; yaw: number; speed: number; roadName: string; viewName:string; ready: boolean; lighting:LightingMode; landmarks:{loaded:number;total:number;failed:string[];replacedWhiteboxes:number;ids:string[];bounds:LandmarkAssets['worldBounds']};streets:StreetDetails['stats'];vehicle:VehicleVisual['stats'];render:{meshes:number;lights:number;materials:number;textures:number} };
  dispose(): void;
}
const CONTROL_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyR']);
const typingTarget = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,button,a,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');

export async function createCityScene(canvas: HTMLCanvasElement, data: CityData, signal?:AbortSignal): Promise<CityView> {
  canvas.dataset.engineReady = 'false';
  if (!Engine.IsSupported) throw new Error('当前浏览器不支持 WebGL。');
  const engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, false);
  let scene: Scene | undefined;
  let look:CityLook|undefined,assets:LandmarkAssets|undefined,streets:StreetDetails|undefined,visual:VehicleVisual|undefined;
  let removeListeners = () => {};
  try {
    scene = new Scene(engine);
    const cityScene = scene;
    const cityLook=createCityLook(scene);look=cityLook;
    const landmarkAssets=await loadLandmarkAssets(scene,data,material=>cityLook.applyImportedMaterial(material),signal);assets=landmarkAssets;
    if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    const materials=cityLook.materials;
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
    for (const tile of buildCityGeometry(landmarkAssets.renderData)) {
      const mesh = new Mesh(tile.key, scene);
      const vertices = new VertexData();
      vertices.positions = tile.positions;
      vertices.normals = tile.normals;
      vertices.indices = tile.indices;
      vertices.uvs=tile.uvs;
      vertices.applyToMesh(mesh, false);
      mesh.position.set(tile.x, 0, tile.z);
      mesh.material = materials[tile.kind];
      mesh.isPickable = false;
      mesh.freezeWorldMatrix();
    }

    const center = new Vector3(950,180,900);
    const observe = new ArcRotateCamera('city-observer', -2.5, 1.02, 2500, center, scene);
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

    const collision = createCityCollision(data);
    const streetDetails=createStreetDetails(scene,data,collision);streets=streetDetails;
    const vehicleVisual=createCityVehicle(scene);visual=vehicleVisual;const car=vehicleVisual.root;
    let vehicle = createVehicle(data.spawn);
    let mode: CityMode = 'observe', ready = false, disposed = false;
    const keys = new Set<string>();
    let roadName = data.roads.find(road => road.id === data.spawn.roadId)?.name || '未命名道路';
    let viewName='陆家嘴天际线';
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
      vehicleVisual.update(0,0);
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
        viewName=roadName+'周边';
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
        const before=vehicle;
        vehicle = stepVehicle(vehicle, { throttle: pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'), steer: pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'), brake: keys.has('Space') }, dt, (x,z)=>collision.blocked(x,z)||streetDetails.blocked(x,z));
        vehicleVisual.update((vehicle.distance-before.distance)*Math.sign(vehicle.speed||before.speed),vehicle.speed);
        updateCar(); updateCamera(dt);
      }
      streetDetails.update(mode==='drive'?vehicle:{x:observe.target.x,z:observe.target.z},cityLook.getMode());
      nextRoadCheck -= dt;
      if (nextRoadCheck <= 0) { roadName = collision.nearestRoad(vehicle.x, vehicle.z)?.road.name || '未命名道路'; nextRoadCheck = 0.25; }
      cityScene.render();
    });
    return {
      setMode, resetVehicle,
      setLighting(next){if(!disposed){cityLook.setMode(next);vehicleVisual.setMode(next);streetDetails.update(mode==='drive'?vehicle:{x:observe.target.x,z:observe.target.z},next);}},
      focus(x, z, radius = 1000) {
        if (disposed || !Number.isFinite(x) || !Number.isFinite(z)) return;
        setMode('observe');
        const landmark=landmarkAssets.loaded.find(model=>Math.hypot(model.anchor.x-x,model.anchor.z-z)<100);
        const named=[...data.landmarks].sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
        viewName=named&&Math.hypot(named.x-x,named.z-z)<160?named.name:'黄浦江两岸';
        observe.setTarget(new Vector3(landmark?.anchor.x??x,landmark?.view.targetHeight??45,landmark?.anchor.z??z));
        if(landmark?.view.alpha!==undefined)observe.alpha=landmark.view.alpha;
        observe.radius = Math.max(30, Math.min(observe.upperRadiusLimit!,landmark?.view.radius??(Number.isFinite(radius)?radius:1000)));
        observe.beta = landmark?1.02:.85;
      },
      getState: () => ({ mode, x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw, speed: vehicle.speed, roadName,viewName, ready: ready && !disposed,lighting:cityLook.getMode(),landmarks:{loaded:landmarkAssets.loaded.length,total:4,failed:[...landmarkAssets.failed],replacedWhiteboxes:landmarkAssets.excludedIds.size,ids:landmarkAssets.loaded.map(model=>model.id),bounds:landmarkAssets.worldBounds},streets:streetDetails.stats,vehicle:vehicleVisual.stats,render:{meshes:cityScene.meshes.length,lights:cityScene.lights.length,materials:cityScene.materials.length,textures:cityScene.textures.length} }),
      dispose() {
        if (disposed) return;
        disposed = true; ready = false; canvas.dataset.engineReady = 'false';
        removeListeners(); engine.stopRenderLoop(); observe.detachControl();streetDetails.dispose();vehicleVisual.dispose();landmarkAssets.dispose();cityLook.dispose();cityScene.dispose(); engine.dispose();
      },
    };
  } catch (error) {
    removeListeners();streets?.dispose();visual?.dispose();assets?.dispose();look?.dispose();scene?.dispose(); engine.dispose();
    throw error;
  }
}
