# GTA_SH v0.4: walking, vehicle interaction and a short exploration task

User authorized continued improvement. Existing scope is Shanghai Huangpu core area. This increment adds an original lightweight controllable character, stop-and-exit / nearby re-entry, third-person walking/running, and a persistent three-stop Bund exploration activity. Preserve landmarks, roads, river cutout, day/dusk, driving and error recovery. No NPC crowds/traffic yet.

Project E:\MyProject\GTA_SH, base594ffbe, branch feature/walking-exploration-v04. Agents write ONLY their assigned files under this staging directory. Root integrates shared scene/main/style/package/diagnostics. Node24, Babylon8.56.2, TypeScript5.9.3; no new dependencies or downloaded character assets.

## Walking pure control (agent 1)

Files src/city/walking.ts, tests/walking.test.ts. Existing CityData/VehicleState are read-only.

Exports:
- WalkerState={x:number;z:number;yaw:number;speed:number;distance:number}
- WalkingInput={forward:number;right:number;run:boolean}
- createWalker(position:{x:number;z:number;yaw:number}):WalkerState
- isWalkerPositionClear(x:number,z:number,blocked:(x,z)=>boolean):boolean — radius0.32m, sample centre and perimeter; no mutate.
- stepWalker(state:WalkerState,input:WalkingInput,dt:number,cameraYaw:number,blocked:(x,z)=>boolean):WalkerState — NEW state, normalize diagonal input, walk2.2m/s, run4.5m/s, clampdt .1, short substeps/swept checks and wall sliding; world yaw0 north(+z), right east(+x). Desired move direction follows cameraYaw. No jumping/gravity (map is planar). speed=actual displacement/dt, distance adds actual displacement. Stop with no input. Turning may smooth but no speed gains from angle.
- findVehicleExit(vehicle:{x,z,yaw,speed},blocked):{x,z,yaw}|null — rejects abs(speed)>.6; try side and rear/front candidates outside1.8x4.2 car body with character clearance. null when trapped.
- canEnterVehicle(walker,vehicle):boolean — distance<=3.4m, abs(vehicle.speed)<=.6.
- isParkedVehicleBlocking(x,z,vehicle):boolean — oriented body halfwidth1.0, halflength2.25, point test (walker radius supplied separately).

Tests first: normalization/relative heading/run speed, dt/no tunneling, clearance/wall slide, safe exit with blocked side, trapped/moving exit failure, no distant/moving entry, car footprint rotation. Root provides ground-level blocker excluding elevated building parts, water/lamps and parked car.

## Original character + waypoint visual (agent 2)

Files src/city/character-visual.ts (and optional waypoint-visual.ts).
createCharacterVisual(scene): {root:TransformNode;update(distanceDelta:number,speed:number,dt:number):void;setVisible(visible:boolean):void;dispose():void;stats:{meshes:number;triangles:number;height:number}}.
Root handles root position/yaw and whether the character is outside car (including observe mode). Original unbranded adult proportion, ~1.75m, root at feet, forward+z. Readable head/hair/face, casual teal/coral clothing, hips/shoulders/elbows/knees as transform pivots, simple distance-driven opposing gait and restrained idle breathing. ~2k triangles target, <35 meshes, no skeleton assets/API keys/downloads. All opaque materials logarithmic depth, no new lights; stable allocations and visibility/dispose.

createWaypointVisual(scene) exported from waypoint-visual.ts: {setTarget(point:{x:number;z:number}|null):void;dispose():void;stats:{meshes:number;triangles:number}}. One preallocated ground ring/beacon for active task, gold/teal legible at street level, log depth, no extra lights or per-update allocations. Geometry denotes gameplay target, never surveyed street furniture.

## Exploration pure logic (agent 3)

Files src/city/exploration.ts, tests/exploration.test.ts.
Types:
- ExplorationStop={id:string;title:string;description:string;x:number;z:number;roadId:string;radius:number}
- ExplorationPlan={id:string;title:string;description:string;stops:ExplorationStop[]}
- ExplorationProgress={version:1;planId:string;started:boolean;completed:string[]}
Exports:
- planBundExploration(data:CityData,blocked:(x,z)=>boolean):ExplorationPlan|null.
  Create three authored gameplay points near the actual starting road 中山东一路, approximately18/90/180m along the local road direction; use actual nonbridge/nontunnel same-name road samples and safe side offsets. Reject water/building/pole obstacles with clearance; remain on same local Bund corridor, within~350m of spawn, distinct sites separated>=20m. Titles may be fictional activity labels (沿江起点/街角观察/江岸回望), not false surveyed landmarks. Use deterministic selection and a planId tied to source/selected points. Return null if three safe points cannot be found, never fake success or put points in river.
- freshExploration(plan):ExplorationProgress
- readExploration(input:unknown,plan):ExplorationProgress — validate version/planId, accept only sequential known completion prefix; invalid/corrupt saves reset, no arbitrary skipped checkpoints.
- startExploration(progress):ExplorationProgress — does not erase valid progress.
- currentStop(plan,progress):ExplorationStop|null
- advanceExploration(plan,progress,actor:{mode:string;x:number;z:number;speed:number}):{progress:ExplorationProgress;advanced:boolean;message:string} — only started, active WALK mode, within stop radius (suggest6m); explicit E action, no auto completion from camera focus/vehicle proximity. Duplicate after complete cannot reward again. No financial reward, completion counters only.

Tests first: actual road-ground planning, forbidden sites/null, deterministic and distinct points, start/prefix validation, wrong plan saves, walking-only distance gate, sequential and no duplicate completion.

## Root integration

CityMode observe/drive/walk with remembered controlMode drive/walk. C toggles observe/remembered control; F exits only when stopped, or enters only near car. Buttons use same guarded transitions. Character visible only outside car, including observation of the walker. Observer/map focus never teleports player. R safely resets car and active walker to the starting road, never grants task progress.

Walking camera supports canvas drag orbit with camera-relative WASD, Shift run; building-aware camera shortening. Scene state exposes active actor coordinates plus vehiclePosition, walker state, entry/exit availability, lighting, existing stats; mode transition methods return success and can notify via callback. Main UI adds walking/interaction buttons, task card/waypoint, distance, E action and localStorage persistence with failure-tolerant saving. Keep existing source/landmark/lighting controls.

Tests: all previous tests, new logic, production build, browser exit/movement/run/near/far entry/moving-exit denial, task start/first checkpoint and persistence, no observer teleport credit, lighting and source/error regressions. Use separate test browser/ephemeral server, not the user's open localhost tab. Record limitations (procedural character, planar map, simplified collision) and screenshots, commit locally.
