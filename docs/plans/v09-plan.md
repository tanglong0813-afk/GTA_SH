# Elevated roads implementation plan

> For agentic workers: use superpowers:subagent-driven-development. Spec: [v09-spec.md](v09-spec.md).

**Goal:** Drive continuously from ground to an estimated elevated road and back on the source Shanghai network.

**Architecture:** Build one immutable elevation plan from source road topology. Share it between tiled bridge rendering and continuous, height-aware vehicle/walker support, then integrate cameras, controls and validation.

**Tech stack:** Existing Babylon 8.56, TypeScript 5.9, Node 24, Python GIS and isolated Chromium. No new dependencies.

**Global constraints:** Original city/PBF/GLBs unchanged; ground road y=.075m; estimated layer step6m, grade limit.08, profile step<=4m; preserve Bund exploration; no user browser/storage manipulation.

- [x] Inspect road/source topology and establish shared elevation-types.ts interfaces.
- [x] A: elevation-plan.ts and tests: source-only junctions, shared vertex heights, grade-constrained resampling, explicit estimated provenance, actual demo route.
- [x] B: road-surface.ts/supported-motion.ts and tests: continuous support, edge stopping, ground underpass, full footprint, height-aware collisions and pure reset semantics.
- [x] C: elevated-road-visual.ts and tests: source-shaped slope surfaces, shared normal-correct meshes, rails/pillars, no ground obstruction, disposal/resource budgets.
- [x] Root: integrate scene, road marking filtering, controls, cameras, safe entry/exit, explicit travel and diagnostics.
- [x] Root: run meaningful unit/GIS/build/browser verification, independent review, sources/limitations documentation, deploy and local commit.
