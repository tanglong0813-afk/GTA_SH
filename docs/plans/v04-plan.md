# v0.4 walking and Bund exploration plan

Spec: v04-spec.md; base594ffbe; branch feature/walking-exploration-v04.

- [x] Inspect current project and prepare isolated development branch.
- [x] Implement and test walking, clearance and vehicle entry/exit primitives.
- [x] Build original articulated character and reusable waypoint visual.
- [x] Plan safe Bund activity points and validate/persist sequential progress.
- [x] Integrate guarded modes, walking camera/input, HUD/task UI and saving.
- [x] Run all unit tests/build, actual browser controls and task persistence; review visuals and error paths.
- [x] Record results, source/feature boundaries and local commit.

No external character models or cloud services. Preserve existing city geometry, landmark replacement and day/dusk resource stability. All shared integration files are owned by root; agents edit their independent staging modules only.
