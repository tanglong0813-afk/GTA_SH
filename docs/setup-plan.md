# Shanghai GTA development environment setup

User authorization: create a new project under E:\MyProject and download/install Python and Blender on E:. Existing agreed product direction is a high-fidelity Huangpu River core area. This task initializes the project and toolchain; it does not build the city.

## Target layout

- E:\MyProject\GTA_SH — independent Git repository, Babylon/TypeScript/Vite bootstrap, config, docs, scripts, local .venv, downloaded map inputs, generated assets and test output.
- E:\DevTools\Python313 — CPython 3.13.15 x64, pip and venv.
- E:\DevTools\blender-5.2.1-windows-x64 — portable Blender matching the upstream 5.2 workflow.
- E:\DevTools\node-v24.21.0-win-x64 — portable Node 24 runtime used only by project launch scripts.
- E:\DevTools\downloads — original official installation packages and recorded checksums.

## Tasks and acceptance

- [x] Inspect target directories and obtain E: access; preserve all existing projects.
- [x] Download Python, Blender and Node from official publishers. Verify Python Authenticode and Blender/Node published SHA256 before execution/extraction.
- [x] Install/extract tools to the above E: paths; invoke exact executables to prove versions.
- [x] Create an independent development scaffold and Windows launch scripts; record external tool paths in ignored local config.
- [x] Create project Python venv on E: and install the actual GIS/image-processing dependencies; freeze successfully installed versions.
- [x] Install locked npm dependencies on E:, build the starter, run a browser smoke test, test GIS imports and Blender GLB export.
- [x] Initialize repository, record provenance and truthful setup results, and create a user-facing handoff in this task's outputs folder.

## Constraints

- No global PATH, file association or existing Node/Python changes.
- Original Shenzhen code and third-party assets remain a referenced source, not silently relabeled Shanghai.
- No city assets or high-fidelity completion claims during environment initialization.
- Installer caches managed by Windows may touch system locations; tools, project environments and configured package caches must reside on E:.
- No destructive cleanup outside exact newly created task directories.

