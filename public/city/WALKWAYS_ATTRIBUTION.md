# Huangpu walkways and city-life assets

Walkway centreline data and source furniture node positions are © OpenStreetMap contributors, distributed by Geofabrik under the Open Database License (ODbL). See https://www.openstreetmap.org/copyright .

Source: https://download.geofabrik.de/asia/china/shanghai-260911.osm.pbf ; snapshot 2026-09-11T20:22:01Z ; SHA256 `98d64de9dbd32a130178add4c7ecac1114526b30dfaf2c99dd6e2b6081ebd0db`. Same verified extract as the base city. Derived coordinates use EPSG:32651, local origin [121.49,31.23], metres.

The separate walkways.json contains 503 source line fragments, 447 collision-cleared route fragments and 265 non-overlapping paved areas. WidthSource records 502 estimates and 1 source width tag. The 117 furniture locations distinguish 28 accepted OSM nodes from 89 authored game placements. There are no source tree or bench nodes within 600m of the current Bund spawn; nearby furniture is therefore explicitly authored. These placements do not represent surveyed facilities.

Stone patterns, tree and bench geometry, character geometry, outfits and animations are original procedural game art. Pedestrian route trimming, collision masks and authored furniture are game adaptations, not real-time traffic, visitor counts or a surveyed accessible-route guarantee. All walking remains planar; excluded bridges, steps and tunnels have not been reconstructed at true height.

Derived data is reproducible with scripts/prepare_walkways.py and prepare-walkways.cmd. The output preserves source IDs and per-object provenance. No OSM connection is added across a gap in the source linework.
