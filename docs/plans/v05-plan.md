# GTA_SH v0.5 Implementation Plan

> For agentic workers: use subagent-driven-development; root integrates shared files.

Goal: restore source-derived Huangpu walking paths and add restrained street furniture and ambient pedestrians.
Architecture: separate verified walkways JSON; pooled static art; deterministic pure pedestrian movement with original shared character palettes.
Tech Stack: existing Node24/Babylon8.56.2/TS5.9.3/Python GIS, no new dependencies.
Spec: SPEC.md (copied to docs/plans/v05-spec.md at delivery).

Global constraints: preserve citysource/spawn/landmarkassets/explorationplan; realmetres; opaque logdepth; static sites collidable independent ofrenderculling; max8 NPC; separatebrowser.

- [x] Inspect v0.4 and raw OSM feasibility, record exact data/render/control contracts.
- [x] Data worker: red→green tests and prepare_walkways.py candidate validation, then generateactualdata.
- [x] Visual worker: tiledstone surface and fixed tree/bench pools; collision andresourceverification.
- [x] People worker: testarc-length/clearance/endpoint/waiting; sharedcharacterpalettes andfixedvisualpool.
- [x] Root: strict optional-layer loader, preparationrunner, scene/input/HUD integration; review each worker output.
- [x] Root: unit/GIS/build, isolatedbrowser oldbehavior andnewcitylife, visualreview andfailurefallback.
- [x] Root: independent finalreview, docs/evidence andlocalcommit.

Ruling: user repeated '继续实现' authorizes this next reversible increment; keep E-drive project and versionbranch workflow rather than add a second installation or request a new design approval.
