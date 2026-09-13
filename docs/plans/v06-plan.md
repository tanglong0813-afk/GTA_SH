# GTA_SH v0.6 Implementation Plan

Goal: detailed source-aligned building facades and a distinct cyberpunk Shanghai nightscape.
Architecture: pure facade planner; batched detailed architecture/neon; three procedural background facade styles and pooled night glow; root integrates lighting/UI/geometry and verifies screenshots.
Tech: current Node24/Babylon8.56.2/TS5.9.3; no new dependencies.
Spec: SPEC.md. Continue authorized E-drive/local-branch workflow; user explicitly chose style.

- [x] Inspect v0.5, confirm user night style and define source/renderer interfaces.
- [x] Worker A: red→green deterministic source-facade planner/style tests and realcitybudget check.
- [x] Worker B: batched architectural detail/neon atlas, geometry andresourcechecks, visualfixture.
- [x] Worker C: distinct background materials/nightlight/fog/glow, resource/disposal tests.
- [x] Root: geometryvariants, buildingdetail/lightsintegration, 3modecycle/nightfocus/UI.
- [x] Root: fulltests/build, independentreview, browsernight/daycomparisons andoldgameplay regressions.
- [x] Root: honest scope/source docs, screenshots, cleanlocalcommit andworkingpreview.
