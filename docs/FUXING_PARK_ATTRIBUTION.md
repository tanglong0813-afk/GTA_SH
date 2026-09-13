# Fuxing Park source and artwork

Boundary, paths, named points and mapped park areas are derived from © OpenStreetMap contributors, ODbL, via the existing Geofabrik Shanghai extract. Source SHA256: `98d64de9dbd32a130178add4c7ecac1114526b30dfaf2c99dd6e2b6081ebd0db`, snapshot 2026-09-11T20:22:01Z. https://www.openstreetmap.org/copyright .

Fuxing Park is way/39961770. Its full boundary already lies within the existing GTA_SH map rectangle. Published source geometry covers approximately73,094m²; this is an OSM-derived polygon area, not a new site survey. Original local EPSG:32651 coordinates and origin [121.49,31.23] are preserved.

The supplemental JSON includes55 path fragments,52 clearance-filtered routes,54 non-overlapping grounds,3 water areas and16 source POIs. Paths preserve source ways and split gaps without invented links. Source ponds include relation/6076051; the central fountain is way/405396499; lawn way/405396500 and sunken garden relation/10295835 retain source geometry. Paths and ground floors remain planar approximations.

There are no individual tree/bench nodes in this source park. All132 trees and45 benches are explicitly marked authored and placed with clearance checks. Their sizes, spacing, flower colours and entrance plates are game art, not a survey of existing planting/furniture. Marx/Engels sculpture node/4316106805 remains a named coordinate only; no detailed portrait statue is fabricated.

Official contextual reference: https://english.shanghai.gov.cn/en-Parks/20250220/636b3df5761e4055b731a92d2abddcb3.html describes the park's French garden character, rose garden, pond and monument. This reference does not replace source geometry or establish exact dimensions. No photographs or third-party artwork were copied.

Regenerate with prepare-park.cmd using scripts/prepare_fuxing_park.py. Publication validates source hash, source boundary, ground partitions, path gaps, water/prop clearances and safe road/entry positions before atomic output. Runtime accepts replacement IDs only inside the original mapped park.
