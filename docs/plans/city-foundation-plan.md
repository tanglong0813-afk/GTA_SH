# Shanghai city foundation implementation plan

Goal: deliver an actual OSM-based Huangpu core-area city whitebox that can be explored and driven, replacing the environment test primitives. Accepted long-term direction remains high fidelity, which this stage does not claim to finish.

Spec: city-foundation-spec.md; branch feature/shanghai-city-foundation; base 4ec8718.

## Tasks

- [x] Verify existing environment records and clean repository; download fixed Shanghai OSM snapshot and verify publisher MD5 plus record SHA256.
- [x] OSM pipeline: crop WGS84 [121.46,31.20,121.535,31.26], UTM51 local metres; assemble polygon holes; classify building-height provenance; triangulate real water/roofs; emit source manifest, counts and safe spawn. Tests: projection, height interpretation, polygon holes and safe spawn.
- [x] Driving: pure kinematics with bounded substeps and spatially indexed collision; distinguish normal roads from bridge water crossings. Tests: controls, braking, collision/no tunneling, polygon holes and road projection.
- [x] Rendering: merged city tiles, real footprints, river and roads, whitebox car; orbit and chase modes; robust disposal and resizing.
- [x] UI: source/status display, real counts, map, searchable OSM roads/landmarks, mode switch, vehicle reset, clear limitations and error recovery.
- [x] Integrate data, run unit tests and production build, inspect actual browser rendering and controls, verify both banks/water visibility and no errors.
- [x] Review focused code and data validity, save verification artifacts and delivery notes, commit completed first stage without publishing.

## Interface and scope rulings

- Agents edit distinct staging files; root integrates shared types, UI, configs, package scripts and final assets serially.
- Stage-one geometry is generated in Babylon from preprocessed/triangulated JSON, enabling rapid data validation. Blender remains the next-stage landmark authoring pipeline.
- No fabricated OSM connections, no claims of surveyed heights where source tags are absent; bridge/tunnel grade tags retained and simplified portrayal disclosed.
- Data source is ODbL with attribution. Geographic study rectangle is not an official district boundary.
- Main UI uses textContent for source names; no dynamic HTML from OSM tags.
- Large raw/cache/build outputs remain ignored; processed runtime city data and source metadata are deliverables in the repository.
