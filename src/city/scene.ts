import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { buildCityGeometry } from './geometry.ts';
import { createCityCollision, createVehicle } from './driving.ts';
import type { CityData } from './types.ts';
import {createCityLook,type CityLook,type LightingMode} from './look.ts';
import {createCityVehicle,type VehicleVisual} from './vehicle-visual.ts';
import {createStreetDetails,type StreetDetails} from './street-details.ts';
import {loadLandmarkAssets,type LandmarkAssets} from './landmarks.ts';
import {createWalker,findVehicleExit,canEnterVehicle,isWalkerPositionClear,isParkedVehicleBlocking} from './walking.ts';
import {createCharacterVisual} from './character-visual.ts';
import {createWaypointVisual} from './waypoint-visual.ts';
import {clipCameraPosition} from './walking-camera.ts';
import {loadWalkwayData} from './walkway-data.ts';
import {createWalkwayVisual} from './walkway-visual.ts';
import {createPedestrianRoutes,createPedestrians,stepPedestrians,isPedestrianBlocking} from './pedestrians.ts';
import {createPedestrianVisual} from './pedestrian-visual.ts';
import {planBuildingDetails} from './building-detail-plan.ts';
import {createModernBuildingDetails} from './modern-building-details.ts';
import {legacyLightingMode} from './lighting-mode.ts';
import {createRenderReadiness} from './render-readiness.ts';
import{loadParkData,parkRenderData,parkWaterData}from'./park-data.ts';
import{createFuxingParkVisual}from'./fuxing-park-visual.ts';
import{planParkTravel}from'./park-travel.ts';
import type{ParkData}from'./park-types.ts';
import {buildElevationPlan} from './elevation-plan.ts';
import {createRoadSurface,groundPose} from './road-surface.ts';
import {stepSupportedVehicle,stepSupportedWalker,type SupportedVehicle,type SupportedWalker} from './supported-motion.ts';
import {createElevationCollision} from './elevation-collision.ts';
import {clipElevatedCamera} from './bridge-camera.ts';
import {createElevatedRoadVisual} from './elevated-road-visual.ts';
import {GROUND_ROAD_Y,type ElevationDemo,type ElevationPlan} from './elevation-types.ts';
import {registerCityShaders} from './shader-library.ts';
import {getTerminalShaderError} from './shader-status.ts';
import {loadArchitectureManifest,createArchitectureStream} from './architecture-stream.ts';
import {loadTerrainData,terrainRenderData} from './terrain-data.ts';
import {createTerrainSampler} from './terrain-sampler.ts';
import {createTerrainVisual} from './terrain-visual.ts';
import {createLivingWater} from './living-water.ts';
import {createRainPuddles} from './rain-puddles.ts';
import {loadStreetManifest} from './street-sites.ts';
import {createCityStreetStream} from './street-stream.ts';

export type CityMode = 'observe' | 'drive' | 'walk';
export interface CityState {
  mode:CityMode;controlMode:'drive'|'walk';x:number;z:number;yaw:number;speed:number;roadName:string;viewName:string;ready:boolean;lighting:LightingMode;
  vehiclePosition:{x:number;z:number;y:number;pitch:number;surfaceId:string|null;yaw:number;speed:number};
  walker:{x:number;z:number;y:number;surfaceId:string|null;yaw:number;speed:number;distance:number;cameraYaw:number;cameraPosition:{x:number;y:number;z:number}};
  interaction:{canExit:boolean;canEnter:boolean;vehicleDistance:number};
  landmarks:{loaded:number;total:number;failed:string[];replacedWhiteboxes:number;ids:string[];bounds:LandmarkAssets['worldBounds']};
  streets:StreetDetails['stats'];vehicle:VehicleVisual['stats'];character:{meshes:number;triangles:number;height:number;visible:boolean};
  walkways:{available:boolean;error:string|null;focus:{x:number;z:number}|null;stats:ReturnType<typeof createWalkwayVisual>['stats']|null};
  pedestrians:{enabled:boolean;total:number;visible:number;moving:number;positions:Array<{id:string;x:number;z:number;speed:number;distance:number;waiting:number}>};
  architecture:ReturnType<typeof createModernBuildingDetails>['stats']&{focus:ReturnType<typeof planBuildingDetails>['focus']};
  effects:CityLook['stats'];
  render:{meshes:number;lights:number;materials:number;textures:number};
  graphics:{status:'loading'|'ready'|'lost'|'failed';message:string;buildingDraws:number;objectDraws:number;webGLVersion:number;shaderErrors:string[]};
  park:{available:boolean;error:string|null;stats:ReturnType<typeof createFuxingParkVisual>['stats']|null};
  elevation:{stats:ElevationPlan['stats'];visual:ReturnType<typeof createElevatedRoadVisual>['stats'];demo:ElevationDemo|null};
  streaming:{enabled:boolean;available:boolean;error:string|null;stats:ReturnType<typeof createArchitectureStream>['stats']|null};
  terrain:{available:boolean;error:string|null;stats:ReturnType<typeof createTerrainVisual>['stats']|null};
  water:ReturnType<typeof createLivingWater>['stats'];wetRoads:ReturnType<typeof createRainPuddles>['stats'];
  streetLife:{available:boolean;error:string|null;stats:ReturnType<typeof createCityStreetStream>['stats']|null};
}
export interface CityView {
  setMode(mode: CityMode): boolean;
  toggleVehicle():boolean;
  canStand(x:number,z:number):boolean;
  setDestination(point:{x:number;z:number}|null):void;
  setLighting(mode: LightingMode): void;
  setCityLife(enabled:boolean):void;
  focusWalkways():boolean;
  focusArchitecture():boolean;
  getPark():ParkData|null;
  travelToPark():boolean;
  focusElevatedRoad():boolean;
  focusWaterfront():boolean;
  focusTerrain():boolean;
  setDistrictDetails(enabled:boolean):void;
  retryDistrictDetails():void;
  travelToRamp():boolean;
  focus(x: number, z: number, radius?: number): void;
  resetVehicle(): void;
  getState():CityState;
  dispose(): void;
}
const CONTROL_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyR','KeyF','ShiftLeft','ShiftRight']);
const typingTarget = (target: EventTarget | null) => target instanceof Element && !!target.closest('input,textarea,select,button,a,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');

export async function createCityScene(canvas: HTMLCanvasElement, data: CityData, signal?:AbortSignal,onMessage?:(message:string)=>void): Promise<CityView> {
  registerCityShaders();
  canvas.dataset.engineReady = 'false';
  if (!Engine.IsSupported) throw new Error('当前浏览器不支持 WebGL。');
  const engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance',doNotHandleContextLost:true }, false);
  let scene: Scene | undefined;
  let look:CityLook|undefined,assets:LandmarkAssets|undefined,streets:StreetDetails|undefined,visual:VehicleVisual|undefined;
  let character:ReturnType<typeof createCharacterVisual>|undefined,waypoint:ReturnType<typeof createWaypointVisual>|undefined;
  let walkways:ReturnType<typeof createWalkwayVisual>|undefined,population:ReturnType<typeof createPedestrianVisual>|undefined;
  let architecture:ReturnType<typeof createModernBuildingDetails>|undefined;
  let parkVisual:ReturnType<typeof createFuxingParkVisual>|undefined;
  let elevatedVisual:ReturnType<typeof createElevatedRoadVisual>|undefined;
  let districtStream:ReturnType<typeof createArchitectureStream>|undefined,terrainVisual:ReturnType<typeof createTerrainVisual>|undefined;
  let streetStream:ReturnType<typeof createCityStreetStream>|undefined;
  let terrainSampler:ReturnType<typeof createTerrainSampler>|undefined,livingWater:ReturnType<typeof createLivingWater>|undefined,wetRoads:ReturnType<typeof createRainPuddles>|undefined;
  let trackMeshes: (meshes:readonly Mesh[])=>void=()=>{},untrackMeshes:(meshes:readonly Mesh[])=>void=()=>{};
  let removeListeners = () => {};
  try {
    scene = new Scene(engine);
    const cityScene = scene;
    const cityLook=createCityLook(scene);look=cityLook;
    const landmarkAssets=await loadLandmarkAssets(scene,data,material=>cityLook.applyImportedMaterial(material),signal);assets=landmarkAssets;
    const [walkwayLayer,parkLayer,terrainLayer,architectureLayer,streetLayer]=await Promise.all([loadWalkwayData(data,signal),loadParkData(data,signal),loadTerrainData(data,signal),loadArchitectureManifest(data,signal),loadStreetManifest(data,signal)]);
    await cityLook.ready;
    if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    // Optional park graphics must exist before their old overlapping ground is removed.
    if(parkLayer.data){const priorMeshes=new Set(scene.meshes),priorMaterials=new Set(scene.materials),priorTextures=new Set(scene.textures);try{parkVisual=createFuxingParkVisual(scene,parkLayer.data);}catch(error){for(const mesh of [...scene.meshes])if(!priorMeshes.has(mesh))mesh.dispose();for(const material of [...scene.materials])if(!priorMaterials.has(material))material.dispose();for(const texture of [...scene.textures])if(!priorTextures.has(texture))texture.dispose();parkLayer.data=null;parkLayer.error=error instanceof Error?error.message:String(error);}}
    if(terrainLayer.data){try{terrainVisual=createTerrainVisual(scene,terrainLayer.data,cityLook.materials.green);}catch(error){terrainLayer.data=null;terrainLayer.error=error instanceof Error?error.message:String(error);}}
    const relief=createTerrainSampler(terrainLayer.data);terrainSampler=relief;
    const groundHeightAt=(x:number,z:number)=>GROUND_ROAD_Y+relief.deltaAt(x,z);
    const elevationPlan=buildElevationPlan(data),roadSurface=createRoadSurface(elevationPlan,groundHeightAt);
    const viaduct=createElevatedRoadVisual(scene,data,elevationPlan);elevatedVisual=viaduct;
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
    const renderedData=terrainRenderData(parkRenderData(landmarkAssets.renderData,parkLayer.data),terrainLayer.data);
    for (const tile of buildCityGeometry({...renderedData,roads:renderedData.roads.filter(road=>!elevationPlan.byRoadId.has(road.id))})) {
      const mesh = new Mesh(tile.key, scene);
      const vertices = new VertexData();
      vertices.positions = tile.positions;
      vertices.normals = tile.normals;
      vertices.indices = tile.indices;
      vertices.uvs=tile.uvs;
      if(tile.colors.length)vertices.colors=tile.colors;
      vertices.applyToMesh(mesh, false);
      mesh.position.set(tile.x, 0, tile.z);
      mesh.material = tile.kind==='building'?(tile.surface==='roof'?cityLook.roofMaterial:cityLook.facadeMaterials[tile.family??'stone-mixed']):materials[tile.kind];
      mesh.isPickable = false;
      mesh.receiveShadows=tile.kind!=='water';mesh.metadata={cityKind:tile.kind};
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
    const walkCamera=new FreeCamera('walking-camera',Vector3.Zero(),scene);walkCamera.inputs.clear();walkCamera.minZ=.08;walkCamera.maxZ=50000;walkCamera.fov=.9;
    scene.activeCamera = observe;
    cityLook.attachCameras([observe,chase,walkCamera]);

    const waterMeshes=scene.meshes.filter(mesh=>mesh.metadata?.cityKind==='water');
    const river=createLivingWater(scene,renderedData.water,waterMeshes);livingWater=river;
    const puddles=createRainPuddles(scene,data,relief.deltaAt,river.roadMirror);wetRoads=puddles;
    const collisionData={...data,water:parkWaterData(data,parkLayer.data)};
    const collision = createCityCollision(collisionData);
    const heightCollision=createElevationCollision(collisionData,roadSurface.ceilingAt);
    const detailPlan=planBuildingDetails(landmarkAssets.renderData);
    const buildingDetails=architectureLayer.data?{meshes:[] as Mesh[],stats:{buildings:0,facades:0,windows:0,signs:0,triangles:0,meshes:0},setMode(_mode:LightingMode){},dispose(){}}:createModernBuildingDetails(scene,data,detailPlan);architecture=buildingDetails;
    let detailsEnabled=true;
    const streamed=architectureLayer.data?createArchitectureStream(scene,architectureLayer.data,{
      onAdded:meshes=>{cityLook.registerShadowMeshes(meshes);trackMeshes(meshes);river.setReflectionMeshes(cityScene.meshes);},
      onRemoved:meshes=>{cityLook.unregisterShadowMeshes(meshes);untrackMeshes(meshes);},
      onChanged:()=>{cityLook.registerShadowMeshes([]);river.setReflectionMeshes(cityScene.meshes);},
    }):null;districtStream=streamed??undefined;
    const streetLife=streetLayer.data?createCityStreetStream(scene,streetLayer.data,relief.deltaAt,streamed?.materialPool,{onAdded:meshes=>{cityLook.registerShadowMeshes(meshes);trackMeshes(meshes);},onRemoved:meshes=>{cityLook.unregisterShadowMeshes(meshes);untrackMeshes(meshes);},onChanged:()=>{cityLook.registerShadowMeshes([]);river.setReflectionMeshes(cityScene.meshes);}}):null;streetStream=streetLife??undefined;
    buildingDetails.setMode(cityLook.getMode());
    const streetDetails=createStreetDetails(scene,{...data,roads:data.roads.filter(road=>!elevationPlan.byRoadId.has(road.id))},collision);streets=streetDetails;
    const walkwayVisual=walkwayLayer.data?createWalkwayVisual(scene,walkwayLayer.data):null;walkways=walkwayVisual??undefined;
    const vehicleVisual=createCityVehicle(scene);visual=vehicleVisual;const car=vehicleVisual.root;
    vehicleVisual.setMode(legacyLightingMode(cityLook.getMode()));
    const characterVisual=createCharacterVisual(scene);character=characterVisual;characterVisual.setVisible(false);
    const destinationVisual=createWaypointVisual(scene);waypoint=destinationVisual;
    let vehicle:SupportedVehicle = {...createVehicle(data.spawn),...groundPose(data.spawn.x,data.spawn.z,groundHeightAt)};
    let walker:SupportedWalker={...createWalker(data.spawn),...groundPose(data.spawn.x,data.spawn.z,groundHeightAt)};
    let controlMode:'drive'|'walk'='drive';
    let walkCameraYaw=vehicle.yaw,walkPitch=.29;
    // Elevated building parts should not become invisible walls at foot level.
    const explorationCollision=createCityCollision({...data,roads:data.roads.filter(road=>road.bridge),buildings:data.buildings.filter(building=>building.minHeight<2)});
    const staticAtHeight=(x:number,z:number,y:number,surfaceId:string|null)=>heightCollision.blocked(x,z,y,surfaceId)||viaduct.blocked(x,z,y)||(y<8.5&&streetDetails.blocked(x,z))||!!walkwayVisual?.blocked(x,z,y)||!!parkVisual?.blocked(x,z,y)||!!streetLife?.blocked(x,z,y);
    const staticPeopleBlocked=(x:number,z:number)=>staticAtHeight(x,z,groundHeightAt(x,z),null);
    const pedestrianRoutes=createPedestrianRoutes(walkwayLayer.data?.routes??[],data.spawn,staticPeopleBlocked);
    let people=createPedestrians(pedestrianRoutes,staticPeopleBlocked),lifeEnabled=true;
    const suppressedPeople=new Set<string>();
    const activePeople=()=>suppressedPeople.size?people.filter(person=>!suppressedPeople.has(person.id)):people;
    const peopleVisual=people.length?createPedestrianVisual(scene,pedestrianRoutes,people):null;population=peopleVisual??undefined;
    const walkAtHeight=(x:number,z:number,y:number,surfaceId:string|null)=>staticAtHeight(x,z,y,surfaceId)||(Math.abs(y-vehicle.y)<1.8&&isParkedVehicleBlocking(x,z,vehicle))||(y<2.1&&lifeEnabled&&isPedestrianBlocking(activePeople(),x,z));
    const safeExit=()=>findVehicleExit(vehicle,(x,z)=>{const support=roadSurface.atHeight(x,z,vehicle.y,vehicle.surfaceId);return !support||walkAtHeight(x,z,support.y,support.surfaceId);});
    const mayEnter=()=>Math.abs(walker.y-vehicle.y)<.45&&canEnterVehicle(walker,vehicle);
    let promenadeFocus:{x:number;z:number}|null=null,focusGap=Infinity;
    for(const path of walkwayLayer.data?.paths??[]){
      if(path.sourceId!=='way/909084827')continue;
      for(let i=1;i<path.points.length;i++){const[ax,az]=path.points[i-1],[bx,bz]=path.points[i];const dx=bx-ax,dz=bz-az,length=dx*dx+dz*dz;
        if(!length)continue;const t=Math.max(0,Math.min(1,((data.spawn.x-ax)*dx+(data.spawn.z-az)*dz)/length));const x=ax+dx*t,z=az+dz*t,gap=Math.hypot(x-data.spawn.x,z-data.spawn.z);
        if(gap<focusGap&&!staticPeopleBlocked(x,z)){promenadeFocus={x,z};focusGap=gap;}
      }
    }
    promenadeFocus??=walkwayVisual?.focus??null;
    let mode: CityMode = 'observe', ready = false, disposed = false,contextUnavailable=false;
    const keys = new Set<string>();
    let roadName = data.roads.find(road => road.id === data.spawn.roadId)?.name || '未命名道路';
    let viewName='陆家嘴天际线';
    let nextRoadCheck = 0;
    const chasePosition = new Vector3(), chaseTarget = new Vector3();
    const updateCar = () => { car.position.set(vehicle.x, vehicle.y+.025, vehicle.z); car.rotation.y = vehicle.yaw; car.rotation.x=-vehicle.pitch; };
    const updatePerson=()=>{characterVisual.root.position.set(walker.x,walker.y+.025,walker.z);characterVisual.root.rotation.y=walker.yaw;characterVisual.setVisible(controlMode==='walk');};
    const updateCamera = (dt: number, snap = false) => {
      const sx = Math.sin(vehicle.yaw), cz = Math.cos(vehicle.yaw);
      const distance = 12 + Math.min(Math.abs(vehicle.speed) * 0.12, 4);
      chasePosition.set(vehicle.x - sx * distance, vehicle.y+6.325-Math.tan(vehicle.pitch)*distance, vehicle.z - cz * distance);
      if (snap) chase.position.copyFrom(chasePosition);
      else Vector3.LerpToRef(chase.position, chasePosition, 1 - Math.exp(-dt * 6), chase.position);
      chaseTarget.set(vehicle.x + sx * 8, vehicle.y+1.225+Math.tan(vehicle.pitch)*8, vehicle.z + cz * 8);
      const safeEye=clipElevatedCamera({x:vehicle.x,y:vehicle.y+1.225,z:vehicle.z},chase.position,roadSurface,(x,y,z)=>groundHeightAt(x,z)>y-.15||heightCollision.blocked(x,z,y,'camera',.2)||viaduct.blocked(x,z,y));
      chase.position.set(safeEye.x,safeEye.y,safeEye.z);
      chase.setTarget(chaseTarget);
    };
    const walkingEye=new Vector3(),walkingTarget=new Vector3();
    const updateWalkingCamera=(dt:number,snap=false)=>{
      const sx=Math.sin(walkCameraYaw),cz=Math.cos(walkCameraYaw),distance=5*Math.cos(walkPitch);
      walkingEye.set(walker.x-sx*distance,walker.y+1.375+5*Math.sin(walkPitch),walker.z-cz*distance);
      if(!snap)Vector3.LerpToRef(walkCamera.position,walkingEye,1-Math.exp(-dt*12),walkingEye);
      // Clip the final smoothed eye: interpolation can cross a building corner.
      const safeEye=clipCameraPosition({x:walker.x,z:walker.z,y:walker.y+1.375},walkingEye,(x,z)=>heightCollision.blocked(x,z,walker.y+1.375,'camera',.25)||viaduct.blocked(x,z,walker.y+1.375)||(walker.y<8&&(!!walkwayVisual?.blocked(x,z)||!!parkVisual?.blocked(x,z))));
      const finalEye=clipElevatedCamera({x:walker.x,y:walker.y+1.375,z:walker.z},safeEye,roadSurface,(x,y,z)=>groundHeightAt(x,z)>y-.15||heightCollision.blocked(x,z,y,'camera',.2)||viaduct.blocked(x,z,y));
      walkCamera.position.set(finalEye.x,finalEye.y,finalEye.z);
      walkingTarget.set(walker.x+sx*1.2,walker.y+1.225,walker.z+cz*1.2);walkCamera.setTarget(walkingTarget);
    };
    const resetVehicle = () => {
      if (disposed) return;
      vehicle = {...createVehicle(data.spawn),...groundPose(data.spawn.x,data.spawn.z,groundHeightAt)}; keys.clear(); updateCar(); updateCamera(0, true); nextRoadCheck = 0;
      vehicleVisual.update(0,0);
      if(controlMode==='walk'){const exit=safeExit();if(exit){walker={...createWalker(exit),...groundPose(exit.x,exit.z,groundHeightAt)};walkCameraYaw=vehicle.yaw;updatePerson();updateWalkingCamera(0,true);}else{controlMode='drive';mode='drive';observe.detachControl();characterVisual.setVisible(false);cityScene.activeCamera=chase;}}
      roadName = data.roads.find(road => road.id === data.spawn.roadId)?.name || '未命名道路';
    };
    const setMode = (next: CityMode):boolean => {
      if(disposed||contextUnavailable)return false;if(next===mode)return true;
      if(next==='walk'&&controlMode==='drive'){
        if(Math.abs(vehicle.speed)>.6){onMessage?.('先停车，再按 F 下车步行。');return false;}
        const exit=safeExit();if(!exit){onMessage?.('车侧没有安全落脚点，请换个位置停车。');return false;}
        walker={...createWalker(exit),...roadSurface.atHeight(exit.x,exit.z,vehicle.y,vehicle.surfaceId)!,distance:walker.distance};controlMode='walk';walkCameraYaw=vehicle.yaw;vehicle={...vehicle,speed:0};
      }else if(next==='drive'&&controlMode==='walk'){
        if(!mayEnter()){onMessage?.(`车辆在 ${Math.round(Math.hypot(walker.x-vehicle.x,walker.z-vehicle.z))} 米外，请回到车旁上车。`);return false;}
        controlMode='drive';vehicle={...vehicle,speed:0};
      }
      keys.clear();mode=next;vehicle={...vehicle,speed:0};walker={...walker,speed:0};
      observe.detachControl();
      if(mode==='drive'){updateCamera(0,true);cityScene.activeCamera=chase;}
      else if(mode==='walk'){updateWalkingCamera(0,true);cityScene.activeCamera=walkCamera;}
      else{const actor=controlMode==='walk'?walker:vehicle;observe.setTarget(new Vector3(actor.x,actor.y+(controlMode==='walk'?1.925:19.925),actor.z));observe.radius=controlMode==='walk'?90:850;viewName=roadName+'周边';cityScene.activeCamera=observe;observe.attachControl(canvas,true);}
      updatePerson();if(next!=='observe')canvas.focus({preventScroll:true});return true;
    };
    const toggleVehicle=()=>setMode(controlMode==='drive'?'walk':'drive');
    const setLighting=(next:LightingMode)=>{
      if(disposed)return;cityLook.setMode(next);buildingDetails.setMode(next);streamed?.setMode(next);streetLife?.setMode(next);river.setMode(next);puddles.setMode(next);vehicleVisual.setMode(legacyLightingMode(next));
      const focus=mode==='observe'?{x:observe.target.x,z:observe.target.z}:controlMode==='walk'?walker:vehicle;
      streetDetails.update(focus,legacyLightingMode(next));walkwayVisual?.update(focus,legacyLightingMode(next));
      parkVisual?.update(focus,next);
    };
    const focusArchitecture=()=>{
      const focus=detailPlan.focus;if(disposed||!focus)return false;setMode('observe');viewName='中山东一路建筑';
      let dx=focus.x-focus.targetX,dz=focus.z-focus.targetZ;const originalDistance=Math.hypot(dx,dz),nx=dx/originalDistance,nz=dz/originalDistance;
      // Frame several street fronts at an angle; retain the verified street-side fallback.
      for(const along of [32,-32,20,-20]){
        const candidateX=focus.x+nz*along,candidateZ=focus.z-nx*along;
        const startX=focus.targetX+nx*.6,startZ=focus.targetZ+nz*.6,count=Math.ceil(Math.hypot(candidateX-startX,candidateZ-startZ));
        let clear=true;for(let i=0;i<=count;i++){const t=i/count;if(collision.blocked(startX+(candidateX-startX)*t,startZ+(candidateZ-startZ)*t)){clear=false;break;}}
        if(clear){dx=candidateX-focus.targetX;dz=candidateZ-focus.targetZ;break;}
      }
      const distance=Math.hypot(dx,dz);observe.setTarget(new Vector3(focus.targetX,Math.min(focus.targetY,7.4),focus.targetZ));observe.alpha=Math.atan2(dz,dx);observe.radius=Math.max(12,Math.hypot(distance,3));observe.beta=Math.atan2(distance,3);return true;
    };
    const keyDown = (event: KeyboardEvent) => {
      if(contextUnavailable)return;
      if (typingTarget(event.target) || !CONTROL_KEYS.has(event.code)) return;
      if(document.querySelector('dialog[open]'))return;
      if(event.code==='KeyF'){event.preventDefault();if(!event.repeat)toggleVehicle();return;}
      if(mode==='observe')return;
      event.preventDefault();
      if (event.code === 'KeyR') { if (!event.repeat) resetVehicle(); return; }
      keys.add(event.code);
    };
    const keyUp = (event: KeyboardEvent) => { keys.delete(event.code); };
    const clearKeys = () => keys.clear();
    let dragging=false,lastPointer={x:0,y:0};
    const pointerDown=(event:PointerEvent)=>{if(mode!=='walk'||![0,2].includes(event.button))return;dragging=true;lastPointer={x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);};
    const pointerMove=(event:PointerEvent)=>{if(!dragging||mode!=='walk')return;walkCameraYaw-=(event.clientX-lastPointer.x)*.004;walkPitch=Math.max(.08,Math.min(.7,walkPitch+(event.clientY-lastPointer.y)*.003));lastPointer={x:event.clientX,y:event.clientY};};
    const pointerEnd=()=>{dragging=false;};
    const contextMenu=(event:Event)=>{if(mode==='walk')event.preventDefault();};
    const onFocus = (event: FocusEvent) => { if (typingTarget(event.target)) keys.clear(); };
    const resize = () => { engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5)); engine.resize(); };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('keyup', keyUp);
    window.addEventListener('blur', clearKeys);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', clearKeys);
    document.addEventListener('focusin', onFocus);
    canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerEnd);canvas.addEventListener('pointercancel',pointerEnd);canvas.addEventListener('lostpointercapture',pointerEnd);canvas.addEventListener('contextmenu',contextMenu);window.addEventListener('blur',pointerEnd);
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    resizeObserver?.observe(canvas);
    removeListeners = () => {
      window.removeEventListener('keydown', keyDown); window.removeEventListener('keyup', keyUp);
      window.removeEventListener('blur', clearKeys); window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', clearKeys); document.removeEventListener('focusin', onFocus);
      canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointerup',pointerEnd);canvas.removeEventListener('pointercancel',pointerEnd);canvas.removeEventListener('lostpointercapture',pointerEnd);canvas.removeEventListener('contextmenu',contextMenu);window.removeEventListener('blur',pointerEnd);
      resizeObserver?.disconnect(); keys.clear();
    };
    updateCar(); resize();
    focusArchitecture();
    const shadowMeshes=cityScene.meshes.filter(mesh=>mesh.getTotalVertices()>0&&!/sky|waypoint|destination/i.test(mesh.name)) as Mesh[];
    for(const mesh of shadowMeshes)mesh.receiveShadows=!/water/i.test(mesh.name);
    cityLook.registerShadowMeshes(shadowMeshes);
    const readiness=createRenderReadiness();const renderStart=performance.now();
    let buildingDraws=0,objectDraws=0;
    let graphics:CityState['graphics']={status:'loading',message:'正在准备城市着色器…',buildingDraws:0,objectDraws:0,webGLVersion:engine.webGLVersion,shaderErrors:[]};
    const contextLost=()=>{contextUnavailable=true;keys.clear();engine.stopRenderLoop();const result=readiness.observe({buildingDraws:0,objectDraws:0,elapsedMs:performance.now()-renderStart,contextLost:true,shaderErrors:[]});graphics={...graphics,...result,buildingDraws:0,objectDraws:0};ready=false;canvas.dataset.engineReady='false';};
    canvas.addEventListener('webglcontextlost',contextLost);
    const previousRemoveListeners=removeListeners;removeListeners=()=>{canvas.removeEventListener('webglcontextlost',contextLost);previousRemoveListeners();};
    const trackedMeshes=new Set<Mesh>(),drawListeners=new Map<Mesh,()=>void>();
    trackMeshes=meshes=>{for(const mesh of meshes){
      if(trackedMeshes.has(mesh)||mesh.isDisposed()||!mesh.getTotalVertices()||mesh.metadata?.environmentSky||/sky/i.test(mesh.name))continue;
      const onDraw=()=>{if(engine._currentRenderTarget)return;if(mesh.metadata?.cityKind==='building')buildingDraws++;else objectDraws++;};
      trackedMeshes.add(mesh);drawListeners.set(mesh,onDraw);mesh.onAfterRenderObservable.add(onDraw);
    }};
    untrackMeshes=meshes=>{for(const mesh of meshes){const listener=drawListeners.get(mesh);if(listener)mesh.onAfterRenderObservable.removeCallback(listener);drawListeners.delete(mesh);trackedMeshes.delete(mesh);}};
    trackMeshes(cityScene.meshes.filter((mesh):mesh is Mesh=>mesh instanceof Mesh));
    const removedMesh=cityScene.onMeshRemovedObservable.add(mesh=>{if(mesh instanceof Mesh)untrackMeshes([mesh]);});
    const priorListeners=removeListeners;removeListeners=()=>{priorListeners();cityScene.onMeshRemovedObservable.remove(removedMesh);untrackMeshes([...trackedMeshes]);};
    streamed?.update({x:observe.target.x,z:observe.target.z});
    scene.onBeforeRenderObservable.add(()=>{buildingDraws=0;objectDraws=0;});
    scene.onAfterRenderObservable.add(()=>{
      if(disposed)return;
      const shaderErrors:string[]=[];
      if(!ready){for(const mesh of trackedMeshes){for(const sub of mesh.subMeshes??[]){const reason=sub.effect?getTerminalShaderError(sub.effect):null;if(reason){const diagnostic=`${mesh.material?.name??mesh.name}: ${reason}`;if(!shaderErrors.includes(diagnostic))shaderErrors.push(diagnostic);}}if(shaderErrors.length>=3)break;}}
      const result=readiness.observe({buildingDraws,objectDraws,elapsedMs:performance.now()-renderStart,contextLost:false,shaderErrors});
      graphics={...result,buildingDraws,objectDraws,webGLVersion:engine.webGLVersion,shaderErrors};ready=result.ready;canvas.dataset.engineReady=String(ready);
    });
    engine.runRenderLoop(() => {
      if (disposed || contextUnavailable || document.hidden) return;
      const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
      if (mode === 'drive') {
        const pressed = (a: string, b: string) => keys.has(a) || keys.has(b) ? 1 : 0;
        const before=vehicle;
        vehicle = stepSupportedVehicle(vehicle, { throttle: pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown'), steer: pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft'), brake: keys.has('Space') }, dt, roadSurface,(x,z,y,surfaceId)=>staticAtHeight(x,z,y,surfaceId)||(y<2.1&&lifeEnabled&&isPedestrianBlocking(activePeople(),x,z,2.8)));
        vehicleVisual.update((vehicle.distance-before.distance)*Math.sign(vehicle.speed||before.speed),vehicle.speed);
        updateCar(); updateCamera(dt);
      }
      if(mode==='walk'){
        const before=walker;const pressed=(a:string,b:string)=>keys.has(a)||keys.has(b)?1:0;
        walker=stepSupportedWalker(walker,{forward:pressed('KeyW','ArrowUp')-pressed('KeyS','ArrowDown'),right:pressed('KeyD','ArrowRight')-pressed('KeyA','ArrowLeft'),run:keys.has('ShiftLeft')||keys.has('ShiftRight')},dt,walkCameraYaw,roadSurface,walkAtHeight);
        characterVisual.update(walker.distance-before.distance,walker.speed,dt);updatePerson();updateWalkingCamera(dt);
      }else if(controlMode==='walk'){characterVisual.update(0,0,dt);}
      const actor=controlMode==='walk'?walker:vehicle;
      const detailFocus=mode==='observe'?{x:observe.target.x,z:observe.target.z}:actor;
      cityLook.updateFocus(detailFocus);
      streamed?.update(detailFocus,detailsEnabled&&(mode!=='observe'||observe.radius<1800));
      streetLife?.update(detailFocus,mode!=='observe'||observe.radius<1800);
      river.update(dt,detailFocus,cityLook.getMode());
      puddles.update(detailFocus,(cityScene.activeCamera?.globalPosition.y??0)-groundHeightAt(detailFocus.x,detailFocus.z));
      streetDetails.update(detailFocus,legacyLightingMode(cityLook.getMode()));walkwayVisual?.update(detailFocus,legacyLightingMode(cityLook.getMode()));
      parkVisual?.update(detailFocus,cityLook.getMode());
      if(lifeEnabled){
        people=stepPedestrians(people,pedestrianRoutes,dt,{player:controlMode==='walk'?walker:null,vehicle,blocked:staticPeopleBlocked});
        for(const person of people){if(suppressedPeople.has(person.id)&&(controlMode!=='walk'||Math.hypot(person.x-walker.x,person.z-walker.z)>1.5)&&Math.hypot(person.x-vehicle.x,person.z-vehicle.z)>4)suppressedPeople.delete(person.id);}
      }
      peopleVisual?.update(activePeople(),dt,detailFocus,lifeEnabled);
      nextRoadCheck -= dt;
      if (nextRoadCheck <= 0) { roadName = (actor.surfaceId?elevationPlan.byRoadId.get(actor.surfaceId)?.name:collision.nearestRoad(actor.x,actor.z)?.road.name) || '未命名道路'; nextRoadCheck = 0.25; }
      try{cityScene.render();}catch(error){ready=false;canvas.dataset.engineReady='false';graphics={...graphics,status:'failed',message:error instanceof Error?error.message:String(error)};engine.stopRenderLoop();}
    });
    return {
      setMode, resetVehicle,toggleVehicle,setLighting,focusArchitecture,
      canStand:(x,z)=>isWalkerPositionClear(x,z,(px,pz)=>explorationCollision.blocked(px,pz)||streetDetails.blocked(px,pz)),
      getPark:()=>parkLayer.data,
      travelToPark(){
        if(disposed||contextUnavailable||!ready||!parkLayer.data)return false;
        const result=planParkTravel(parkLayer.data,vehicle,walker,(x,z)=>staticPeopleBlocked(x,z)||(lifeEnabled&&isPedestrianBlocking(activePeople(),x,z,.75)));
        if(!result.ok){onMessage?.(result.message);return false;}
        vehicle={...result.vehicle,...groundPose(result.vehicle.x,result.vehicle.z,groundHeightAt)};walker={...result.walker,...groundPose(result.walker.x,result.walker.z,groundHeightAt)};mode=controlMode='walk';walkCameraYaw=walker.yaw;keys.clear();dragging=false;observe.detachControl();cityScene.activeCamera=walkCamera;
        updateCar();updatePerson();vehicleVisual.update(0,0);characterVisual.update(0,0,.1);updateWalkingCamera(0,true);nextRoadCheck=0;
        roadName=data.roads.find(r=>r.id===parkLayer.data!.arrival.roadId)?.name||'复兴公园入口';parkVisual?.update(walker,cityLook.getMode());cityLook.updateFocus(walker);canvas.focus({preventScroll:true});return true;
      },
      focusWaterfront(){
        if(disposed||contextUnavailable||!ready)return false;setMode('observe');viewName='黄浦江 · 陆家嘴倒影';
        observe.setTarget(new Vector3(data.spawn.x+600,2,data.spawn.z));observe.radius=600;observe.alpha=Math.PI;observe.beta=1.52;return true;
      },
      focusTerrain(){
        if(disposed||contextUnavailable||!ready||!terrainLayer.data)return false;
        let point:{x:number;y:number;z:number}|null=null;
        for(const tile of terrainLayer.data.tiles)for(let i=0;i<tile.positions.length;i+=3)if(tile.positions[i+1]>(point?.y??0))point={x:tile.positions[i],y:tile.positions[i+1],z:tile.positions[i+2]};
        if(!point)return false;setMode('observe');viewName='上海绿地 · 地势起伏';observe.setTarget(new Vector3(point.x,point.y,point.z));observe.radius=150;observe.alpha=-2.15;observe.beta=1.0;return true;
      },
      setDistrictDetails(enabled){detailsEnabled=enabled;streamed?.update(mode==='observe'?{x:observe.target.x,z:observe.target.z}:controlMode==='walk'?walker:vehicle,enabled);},
      retryDistrictDetails(){streamed?.retry();},
      focusElevatedRoad(){
        if(disposed||contextUnavailable||!ready||!elevationPlan.demo)return false;
        const p=elevationPlan.demo.focus;setMode('observe');viewName=elevationPlan.demo.name;observe.setTarget(new Vector3(p.x,p.y+2,p.z));observe.radius=p.radius;observe.alpha=-.65;observe.beta=1.03;return true;
      },
      travelToRamp(){
        if(disposed||contextUnavailable||!ready||!elevationPlan.demo)return false;
        if(Math.abs(vehicle.speed)>.6){onMessage?.('请先停车，再到匝道起点。');return false;}
        const start=elevationPlan.demo.start,sin=Math.sin(start.yaw),cos=Math.cos(start.yaw);
        for(let right=-1;right<=1;right+=.5)for(let forward=-2.25;forward<=2.25;forward+=.45){const x=start.x+cos*right+sin*forward,z=start.z-sin*right+cos*forward;if(staticAtHeight(x,z,GROUND_ROAD_Y,null)||(lifeEnabled&&isPedestrianBlocking(activePeople(),x,z,.8))){onMessage?.('匝道起点暂时没有安全停车位置。');return false;}}
        vehicle={...createVehicle(start),...groundPose(start.x,start.z,groundHeightAt),distance:vehicle.distance};walker={...createWalker(start),...groundPose(start.x,start.z,groundHeightAt),distance:walker.distance};controlMode='drive';mode='drive';keys.clear();dragging=false;observe.detachControl();cityScene.activeCamera=chase;
        updateCar();updatePerson();updateCamera(0,true);nextRoadCheck=0;cityLook.updateFocus(vehicle);canvas.focus({preventScroll:true});return true;
      },
      setDestination:point=>destinationVisual.setTarget(point),
      setCityLife(enabled){
        if(disposed||lifeEnabled===enabled)return;lifeEnabled=enabled;
        if(enabled){for(const person of people){if((controlMode==='walk'&&Math.hypot(person.x-walker.x,person.z-walker.z)<1.5)||Math.hypot(person.x-vehicle.x,person.z-vehicle.z)<4)suppressedPeople.add(person.id);}}
        peopleVisual?.update(activePeople(),0,controlMode==='walk'?walker:vehicle,enabled);
      },
      focusWalkways(){
        if(disposed||!promenadeFocus)return false;setMode('observe');viewName='外滩滨江步道';
        observe.setTarget(new Vector3(promenadeFocus.x,1.2,promenadeFocus.z));observe.radius=65;observe.beta=1.18;observe.alpha=-2.1;return true;
      },
      focus(x, z, radius = 1000) {
        if (disposed || contextUnavailable || !ready || !Number.isFinite(x) || !Number.isFinite(z)) return;
        setMode('observe');
        const park=parkLayer.data;if(park&&Math.hypot(x-park.focus.x,z-park.focus.z)<8){viewName='复兴公园';observe.setTarget(new Vector3(park.focus.x,3,park.focus.z));observe.radius=park.focus.radius;observe.alpha=-1.2;observe.beta=.74;return;}
        const parkPoint=park?.points.find(point=>Math.hypot(x-point.x,z-point.z)<4);if(parkPoint){viewName=parkPoint.name;observe.setTarget(new Vector3(x,2,z));observe.radius=Math.min(radius,120);observe.alpha=-1.2;observe.beta=.8;return;}
        const landmark=landmarkAssets.loaded.find(model=>Math.hypot(model.anchor.x-x,model.anchor.z-z)<100);
        const named=[...data.landmarks].sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
        viewName=named&&Math.hypot(named.x-x,named.z-z)<160?named.name:'黄浦江两岸';
        observe.setTarget(new Vector3(landmark?.anchor.x??x,landmark?.view.targetHeight??45,landmark?.anchor.z??z));
        if(landmark?.view.alpha!==undefined)observe.alpha=landmark.view.alpha;
        observe.radius = Math.max(30, Math.min(observe.upperRadiusLimit!,landmark?.view.radius??(Number.isFinite(radius)?radius:1000)));
        observe.beta = landmark?1.02:.85;
      },
      getState: () => {const actor=controlMode==='walk'?walker:vehicle;return {mode,controlMode,x:actor.x,z:actor.z,yaw:actor.yaw,speed:actor.speed,vehiclePosition:{x:vehicle.x,z:vehicle.z,y:vehicle.y,pitch:vehicle.pitch,surfaceId:vehicle.surfaceId,yaw:vehicle.yaw,speed:vehicle.speed},walker:{...walker,cameraYaw:walkCameraYaw,cameraPosition:{x:walkCamera.position.x,y:walkCamera.position.y,z:walkCamera.position.z}},interaction:{canExit:Math.abs(vehicle.speed)<=.6&&!!safeExit(),canEnter:mayEnter(),vehicleDistance:Math.hypot(walker.x-vehicle.x,walker.z-vehicle.z)},roadName,viewName,ready:ready&&!disposed,park:{available:!!parkLayer.data,error:parkLayer.error,stats:parkVisual?.stats??null},elevation:{stats:elevationPlan.stats,visual:viaduct.stats,demo:elevationPlan.demo},graphics,lighting:cityLook.getMode(),landmarks:{loaded:landmarkAssets.loaded.length,total:4,failed:[...landmarkAssets.failed],replacedWhiteboxes:landmarkAssets.excludedIds.size,ids:landmarkAssets.loaded.map(model=>model.id),bounds:landmarkAssets.worldBounds},architecture:{...(streamed?.stats??buildingDetails.stats),focus:detailPlan.focus},streaming:{enabled:detailsEnabled,available:!!streamed,error:architectureLayer.error,stats:streamed?.stats??null},terrain:{available:!!terrainLayer.data,error:terrainLayer.error,stats:terrainVisual?.stats??null},water:river.stats,wetRoads:puddles.stats,streetLife:{available:!!streetLife,error:streetLayer.error,stats:streetLife?.stats??null},effects:cityLook.stats,walkways:{available:!!walkwayLayer.data,error:walkwayLayer.error,focus:promenadeFocus,stats:walkwayVisual?.stats??null},pedestrians:{enabled:lifeEnabled,total:people.length,visible:peopleVisual?.stats.visible??0,moving:peopleVisual?.stats.moving??0,positions:people.map(p=>({id:p.id,x:p.x,z:p.z,speed:p.speed,distance:p.distance,waiting:p.waiting}))},streets:streetDetails.stats,vehicle:vehicleVisual.stats,character:{...characterVisual.stats,visible:controlMode==='walk'},render:{meshes:cityScene.meshes.length,lights:cityScene.lights.length,materials:cityScene.materials.length,textures:cityScene.textures.length}};},
      dispose() {
        if (disposed) return;
        disposed = true; ready = false; canvas.dataset.engineReady = 'false';
        removeListeners(); engine.stopRenderLoop(); observe.detachControl();streetLife?.dispose();streamed?.dispose();puddles.dispose();river.dispose();terrainVisual?.dispose();relief.dispose();viaduct.dispose();parkVisual?.dispose();buildingDetails.dispose();peopleVisual?.dispose();walkwayVisual?.dispose();characterVisual.dispose();destinationVisual.dispose();streetDetails.dispose();vehicleVisual.dispose();landmarkAssets.dispose();cityLook.dispose();cityScene.dispose(); engine.dispose();
      },
    };
  } catch (error) {
    removeListeners();streetStream?.dispose();districtStream?.dispose();wetRoads?.dispose();livingWater?.dispose();terrainVisual?.dispose();terrainSampler?.dispose();elevatedVisual?.dispose();parkVisual?.dispose();architecture?.dispose();population?.dispose();walkways?.dispose();character?.dispose();waypoint?.dispose();streets?.dispose();visual?.dispose();assets?.dispose();look?.dispose();scene?.dispose(); engine.dispose();
    throw error;
  }
}
