# Shanghai city foundation — shared implementation contract

Authorized scope: real OSM city whitebox for Huangpu core area, plus a minimal manual driving mode and free camera. Not a completed high-fidelity city.

Runtime Node 24.21, Babylon 8.56.2, TypeScript 5.9.3; GIS Python E:\MyProject\GTA_SH\.venv\Scripts\python.exe. Work on assigned files under this staging directory only; root integrates into E:\MyProject\GTA_SH on feature/shanghai-city-foundation.

Region: WGS84 bbox [121.46,31.20,121.535,31.26], origin [121.49,31.23]. Convert with EPSG:32651, subtract projected origin. x=east, z=north; units real metres, scale=1. Region is a gameplay study rectangle, not an administrative boundary.

Data file /city/shanghai.json (schemaVersion 1):

- meta: {id:string,name:string,bboxWgs84:[number,number,number,number],originWgs84:[number,number],projection:'EPSG:32651',units:'metres',bounds:{minX:number,maxX:number,minZ:number,maxZ:number},source:{url:string,sha256:string,snapshot:string,attribution:string,license:string},counts:{roads:number,buildings:number,water:number,green:number},heightSources:Record<string,number>,limitations:string[]}
- roads: Array<{id:string,name:string,kind:string,width:number,points:[number,number][],bridge:boolean,tunnel:boolean,layer:number,oneway:boolean}>. No fabricated links. Retain grade tags. Runtime may omit tunnels from visible roads in this phase; no accurate bridge/underground routing claims.
- buildings: Array<{id:string,name:string,kind:string,rings:[number,number][][],roof:[number,number][][],height:number,minHeight:number,heightSource:'osm_height'|'levels_estimate'|'type_estimate'}>. Each roof entry is exactly three planar vertices from constrained triangulation, holes respected. Rings close. Heights in metres. Building-part has priority over parent footprints when overlapping to avoid double-rendering the same volume; report the selection.
- water and green: Array<{id:string,name:string,rings:[number,number][][],triangles:[number,number][][]}>. Each triangle has exactly three planar vertices. Huangpu River must be a real OSM polygon.
- landmarks: Array<{id:string,name:string,x:number,z:number}> from actual OSM names or explicitly identified reference points. No invented detailed 3D landmarks.
- spawn: {x:number,z:number,yaw:number,roadId:string}. On a non-tunnel, non-bridge road near the Bund; outside building and water polygons. If source insufficient, choose a verified safe nearby road and record why.

Types are provided in src/city/types.ts. Renderer MUST consume this exact data; avoid raw imports of oversized JSON (fetch at runtime).

Driving module src/city/driving.ts exports:
- type VehicleState={x:number,z:number,yaw:number,speed:number,distance:number}
- type DrivingInput={throttle:number;steer:number;brake:boolean}
- createVehicle(spawn:{x:number,z:number,yaw:number}):VehicleState
- stepVehicle(state:VehicleState,input:DrivingInput,dt:number,blocked:(x:number,z:number)=>boolean):VehicleState (returns NEW state; max substep .02s; clamp dt .1s; yaw0 forward+z; positive steer increases yaw; braking independent from reverse)
- createCityCollision(data:CityData): {blocked(x:number,z:number):boolean;nearestRoad(x:number,z:number):{road:CityRoad,x:number,z:number,distance:number,yaw:number}|null}. Use spatial buckets for building/water polygons and roads; enforce study bounds. Road ribbon may permit water only for bridge-tagged segments, never ordinary roads. Boundary-edge behavior must be deterministic.

Renderer src/city/scene.ts exports:
- type CityMode='observe'|'drive'
- createCityScene(canvas:HTMLCanvasElement,data:CityData):CityView
- interface CityView { setMode(mode:CityMode):void; focus(x:number,z:number,radius?:number):void;resetVehicle():void;getState():{mode:CityMode,x:number,z:number,yaw:number,speed:number,roadName:string,ready:boolean};dispose():void }

Renderer creates merged tile meshes from JSON arrays (roofs+sides, ground/water/green/road ribbons), neutral whitebox materials, a small obvious placeholder car, free ArcRotateCamera and chase camera. Filter tunnels from visible ribbons; bridge heights are schematic if used and disclosed. First successful frame sets canvas.dataset.engineReady='true'; no permanent debug primitive scene remains. Car controls WASD/arrows, Space brake, R reset; ignore typing targets. No listeners survive dispose. Main UI integration owned by root. Root owns HUD, map, search/landmark views, attribution, loading/error/retry, diagnostic getter window.__GTA_SH__ and browser acceptance.

Tests: Python unittest for projection, height parsing/provenance, water polygon holes, road/spawn validity; Node tests for pure driving/collision. Agents write failing tests before implementations and run bounded tests, not large real-city simulations. Root runs all tests, processing, type/build and browser controls with real data.
