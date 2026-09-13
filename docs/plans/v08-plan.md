# Fuxing Park extension plan

Spec: [v08-spec.md](v08-spec.md). The existing map bounds already contain the entire park. Add its usable content and access without changing the city coordinate system.

- [x] Inspect source coverage and official park context.
- [x] Export the source boundary, paths, water, garden partitions, named points and safe entry. Validate geometry and atomically publish the optional JSON.
- [x] Render PBR grounds, ponds, paths, authored trees/benches and entrance plates. Keep resource pools bounded and collision independent of visibility.
- [x] Add a strict optional loader and source-preserving replacement layer. Integrate the park into search, landmark browsing and the map.
- [x] Add explicit stopped-vehicle travel to the entry and real walking. Keep ordinary browsing camera-only and preserve the Bund exploration plan.
- [x] Run unit/GIS/landmark checks, production build and isolated Chromium gameplay/fallback verification. Resolve and independently recheck review findings.
- [x] Document sources, limitations, regeneration and controls; capture preview artifacts and prepare the local version.

Result: 172 TypeScript tests, 33 GIS tests and four landmark geometry checks pass. Browser evidence is recorded in ../v08-verification.json. The original city JSON remains byte-for-byte unchanged. The runtime inserts the validated park landmark; regenerating the base city is unnecessary.
