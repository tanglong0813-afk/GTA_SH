# Shanghai OSM whitebox data

© OpenStreetMap contributors. Data licensed under the Open Database License (ODbL) 1.0.

- Attribution and license: https://www.openstreetmap.org/copyright
- Distributor: Geofabrik GmbH, https://download.geofabrik.de/asia/china/shanghai.html
- Source extract: https://download.geofabrik.de/asia/china/shanghai-260911.osm.pbf
- Source snapshot: 2026-09-11T20:22:01Z
- Source MD5: `7b9f1e26518f7d3ff19d14b9bf8d245a`
- Source SHA256: `98d64de9dbd32a130178add4c7ecac1114526b30dfaf2c99dd6e2b6081ebd0db`

Processing: clip to WGS84 `[121.46,31.20,121.535,31.26]`, transform to EPSG:32651 and subtract the projected origin `[121.49,31.23]`. Units are metres; horizontal and vertical scale are 1. This study rectangle is not an administrative boundary.

`shanghai.json` is an OSM-derived database. It contains retained road grade tags, selected and clipped building outlines/parts, water and green area polygons with holes, constrained triangle geometry, a derived ground mask, named map references, and a safe starting road. Processing and provenance fields are preserved in `meta`.

Unknown heights are explicitly estimated from floor counts or fixed building types. OSM heights and geometry are not independently surveyed by this project. Road widths may be estimated from tags or road class; bridge and tunnel tags do not establish their true elevation. Runtime bridge geometry is currently schematic and planar; underground driving is not implemented.

The ground mask is derived by subtracting water and green polygons from the study rectangle. It is a rendering surface, not an acquired DEM or a terrain survey. Landmark geometry is still a whitebox based on OSM data, not a finished reconstruction from photographs.

Data license statements do not replace the separate licenses of software, third-party textures or future model assets.
