# GTA_SH v0.3 implementation contract

User instruction: continue development of the high-fidelity Shanghai core area. This increment delivers four recognizable reference-based landmark reconstructions, road markings/street lighting, an improved original car, and day/dusk lighting. It must preserve v0.2 driving and the validated river/ground cutouts. It is not a surveyed or finished photorealistic city.

Project E:\MyProject\GTA_SH; base b444ad5; branch feature/lujiazui-landmarks-v03. Agents write assigned files only under this staging directory. Root integrates into E:, owns shared scene/main/geometry/types/package files, builds assets and tests.

Versions: Babylon 8.56.2, Node 24.21, TS5.9.3, Blender5.2.1, Python3.13.15. Existing source read-only in E:; project GIS Python at .venv/Scripts/python.exe. Do not install new dependencies.

Coordinate contract: city x east, z north, local metres from EPSG32651 origin [121.49,31.23]. Blender assets are LOCAL to each landmark: x/y horizontal, z up, dimensions in metres, exported glTF Y-up. Root validates loaded GLB bounds and applies world placement. No baked city positions in GLB.

## Landmark asset builder (agent)

Create scripts/build_landmarks.py (run by Blender --background --factory-startup --python-exit-code 1 --python ... -- --output-dir PATH). Four files: oriental-pearl.glb, shanghai-tower.glb, jin-mao.glb, world-financial-center.glb. Output assets.json with each {id,file,height,width,depth,triangles,meshes,bytes,sha256,localBounds,features,limitations}. Use actual exported mesh/accessor counts, validate glTF header and aggregate top height. No external textures/models. Procedural geometry and simple PBR materials, no transparency required for glass; max ~40k triangles and 12 material groups per landmark, target lower. Join objects by material before export. Keep a reproducible script, no published .blend needed.

- oriental-pearl: 468m tip (Shanghai city government source); 3 main vertical supports, 3 slanted ground braces, large lower sphere, upper sphere, small space-capsule sphere and needle, recognizable magenta/dark glass/silver horizontal bands. Sphere diameters/levels are reference estimates, not surveyed. Footprint max ~80m diameter.
- shanghai-tower: 632m top (owner/Gensler), tapered rounded triangular section with progressive twist, vertical silver seams and horizontal floor rings. Outer dimensions/details/twist are reconstruction parameters, source-derived where supported, otherwise estimated. Base width ~85m, top ~38m.
- jin-mao: 420.5m (CTBUH), 88 floors (SOM), octagonal/pagoda setbacks, tiered crown and spire, silver/beige frame with dark blue glass; base ~58m.
- world-financial-center: 492m (owner), tapering slab, a genuinely open trapezoidal aperture near the top framed by two side piers and a top bridge; avoid a solid black painted fake hole. Base ~58m square, upper slab depth ~18m; dimensions other than height are estimates.

Root owns data/landmarks/specs.json and public/landmarks/manifest.json: anchors and explicit baseBuildingIds selected from actual OSM parent footprints, source URLs and reference/estimated attributes, geometry file hashes. Only successfully loaded models exclude their old whitebox IDs. Load failure keeps whitebox visible.

## Streets (agent)

Files src/city/street-plan.ts (pure planning), src/city/street-details.ts (Babylon), tests/street-plan.test.ts. Use existing CityData/CityCollision. Export createStreetDetails(scene:Scene,data:CityData,collision:CityCollision):StreetDetails with update(focus:{x:number,z:number},mode:'day'|'dusk'):void, blocked(x,z):boolean, dispose():void, stats getter {markedRoads:number,markingTriangles:number,lampSites:number,visibleLamps:number}.

Source road names guide detail corridors: 中山东一路,中山东二路,滨江大道,陆家嘴环路,世纪大道 (include parts with these strings). Markings follow real segments; omit tunnel roads, short intersection endpoints; separate two-way median and one-way white lane markings. Preserve river mask. Road overlay y about .11m; useLogarithmicDepth=true for opaque materials. Merge geometry in tiles; lamp geometry instanced with near-focus budget<=96 within~600m. Sample and reject building/water collisions and keep lamp centres outside road ribbons. Generic authored lamps, not claimed surveyed positions. Emissive caps at dusk, NO extra Point/Spot lights. Geometry and textures all code-created. Tests first for planning determinism, tunnels, short segments, one-way markings, exclusions, placement bounds and budgets.

## City look + original vehicle (agent)

Files src/city/look.ts, src/city/vehicle-visual.ts. Do not edit root scene.ts or geometry.ts.

look.ts exports type LightingMode='day'|'dusk'; createCityLook(scene:Scene):CityLook. CityLook: materials:Record<GeometryKind,StandardMaterial>, setMode(mode):void, getMode():LightingMode, applyImportedMaterial(material:Material):void, dispose():void. Owns exactly one HemisphericLight and one DirectionalLight; adjusts intensity/color rather than enabling/removing. Owns sky/fog and an optional cheap procedural environment cube, no remote URLs. All opaque materials use logarithmic depth BEFORE freeze. Keep ground/water separation, do not create ground geometry. Day should be legible, dusk warm/navy with restrained emissions. No heavy postprocessing/shadow/mirror passes. It may create a generic procedural diffuse facade atlas plus emissive window mask. Root will supply GeometryTile uvs: walls u=distance/4, v=height/3.4; roof UV(0,0). Ensure atlas corner sample is plain roof color (not a window). Label windows as procedural artistic texture.

vehicle-visual.ts exports createCityVehicle(scene:Scene):VehicleVisual with root:TransformNode, update(distance:number,speed:number):void, setMode(mode:LightingMode):void, dispose():void, stats:{meshes:number,triangles:number}. Original low-poly coupe dimensions about width1.8 depth4.2 height1.5; forward+z, root at surface+.1. Shaped hood/roof/body, separate glass/lights, four cylinder wheels rotate from distance. Head/tail emissive appearance at dusk; no extra lights. No downloaded vehicles or logos.

## Root integration + verification

Root changes createCityScene to async for prepared GLB loading before geometry assembly, catches per-model failures and excludes only verified successfully imported replacements. Mesh material budgets stable, log depth consistent. CityView adds setLighting and getState lighting/details stats. Main gets a day/dusk button and L key, source/status copy, diagnostics and richer landmark framing.

Run unchanged driving/map tests plus new street and asset-manifest tests. Check generated GLBs, heights, world placement and exclusion IDs, zero duplicate hero whiteboxes, fallback behavior, both lighting presets, driving/reset/search/retry, browser errors and screenshots. Write final docs/evidence; do not publish remotely.
