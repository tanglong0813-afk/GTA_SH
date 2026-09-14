# City detail and environment implementation plan

> For agentic workers: use superpowers:subagent-driven-development. Spec: [v10-spec.md](v10-spec.md).

**Goal:** Deliver Shanghai building/street detail, terrain/water, and streamed district detail at the capability level of the GTA_SZ reference.

**Architecture:** Source-linked offline assets feed optional loaders. A generic spatial queue owns detailed district lifetimes; terrain supplies a shared exact height sampler; water mirrors consume live scene meshes. The original map remains the fallback/collision basis.

**Tech stack:** Existing Babylon8.56.2, TypeScript5.9, Vite7.3, Node24, Blender/Python GIS. No engine migration.

**Global constraints:** Shanghai bbox[121.46,31.20,121.535,31.26], EPSG32651, origin[121.49,31.23], metre units. Preserve original data and Bund task identity. Natural PBR style; source vs estimated values explicit; independent browser/port/storage.

- [x] Audit reference code and current scene; establish scope and module ownership.
- [ ] A terrain: download/provenance, masked DSM relief, exact sampler, optional loader/visual and tests; generate actual Shanghai data.
- [ ] B water: shoreline data, live reflection/ripples/sky, ground wet areas, material and lifetime tests.
- [ ] C architecture: source roadside selection, GLB tile assets and manifest, shared material renderer, source street facilities/collision, tests and actual generation.
- [ ] Root spatial streaming: bounded load queue, view/preload/unload radii, late-load disposal, retry and deterministic tests.
- [ ] Root integration: replace fixed detail with streaming fallback, shared terrain ground height, water/streets, dynamic shadow/reflection registration, UI progress/quality controls and shader coverage.
- [ ] Root verification: data budgets, tests/build, real browser material and streaming movement/failure checks, independent review, documentation, local deployment and commit.
