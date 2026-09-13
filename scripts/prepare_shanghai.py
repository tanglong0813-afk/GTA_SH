#!/usr/bin/env python3
"""Prepare a source-traceable Shanghai OSM whitebox, in real UTM metres.

Requires the project GIS environment: osmium, shapely >= 2.1 (GEOS >= 3.10),
and pyproj. Geometry is assembled by libosmium; untagged nodes stay native.
No aerial imagery, surveyed heights, street furniture, or detailed landmark
models are generated. Run --help for the reproducible command interface.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile

import osmium
from pyproj import Transformer
import shapely
from shapely.geometry import LineString, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import transform, unary_union
from shapely.strtree import STRtree

BBOX = (121.46, 31.20, 121.535, 31.26)
ORIGIN = (121.49, 31.23)
PROJECTION = "EPSG:32651"
TRANSFORMER = Transformer.from_crs("EPSG:4326", PROJECTION, always_xy=True)
ORIGIN_METRES = TRANSFORMER.transform(*ORIGIN)
ROAD_WIDTHS = {"motorway": 14, "trunk": 14, "primary": 12, "secondary": 10,
               "tertiary": 8, "residential": 6, "unclassified": 6, "service": 4}
ROAD_KINDS = set(ROAD_WIDTHS) | {kind + "_link" for kind in ROAD_WIDTHS}
TYPE_HEIGHTS = {"garage": 3, "garages": 3, "shed": 3, "hut": 3, "roof": 4,
                "house": 9, "detached": 9, "terrace": 9, "industrial": 10,
                "warehouse": 10, "retail": 10, "school": 15, "apartments": 21,
                "residential": 18, "commercial": 24, "office": 30, "hotel": 30}
LANDMARK_GROUPS = [
    {"东方明珠", "东方明珠广播电视塔", "东方明珠电视塔", "oriental pearl tower", "oriental pearl radio & tv tower"},
    {"上海中心", "上海中心大厦", "shanghai tower"},
    {"金茂大厦", "jin mao tower"},
    {"上海环球金融中心", "shanghai world financial center"},
    {"外滩", "the bund", "bund"},
    {"人民广场", "people's square", "peoples square"},
    {"豫园", "豫園", "yu garden", "yuyuan garden"},
]
RIVER_NAMES = {"黄浦江", "黃浦江", "huangpu river", "huangpu"}


def project_point(lon, lat, origin=ORIGIN):
    east, north = TRANSFORMER.transform(lon, lat)
    east0, north0 = ORIGIN_METRES if tuple(origin) == ORIGIN else TRANSFORMER.transform(*origin)
    return east - east0, north - north0


def parse_length(value):
    """Parse metres, explicit feet, and feet/inches without inventing a unit."""
    if value is None:
        return None
    text = str(value).strip().lower().replace(",", ".")
    feet = re.fullmatch(r"(\d+(?:\.\d+)?)\s*'\s*(\d+(?:\.\d+)?)?\s*\"?", text)
    if feet:
        return float(feet[1]) * 0.3048 + float(feet[2] or 0) * 0.0254
    match = re.fullmatch(r"\+?(\d+(?:\.\d+)?)\s*(m|metres?|meters?|ft|feet)?", text)
    if not match:
        return None
    number = float(match[1]) * (0.3048 if match[2] in {"ft", "feet"} else 1)
    return number if math.isfinite(number) and 0 <= number <= 1500 else None


def positive_number(value):
    try:
        number = float(value)
        return number if math.isfinite(number) and 0 <= number < 500 else None
    except (ValueError, TypeError):
        return None


def building_height(tags):
    minimum = parse_length(tags.get("min_height"))
    if minimum is None:
        minimum = 3.0 * (positive_number(tags.get("building:min_level")) or 0)
    height = parse_length(tags.get("height"))
    if height is not None and height > minimum:
        source = "osm_height"
    else:
        levels = positive_number(tags.get("building:levels"))
        if levels and levels * 3 > minimum:
            height = levels * 3.0
            source = "levels_estimate"
        else:
            kind = tags.get("building:part", tags.get("building", "yes"))
            height = max(float(TYPE_HEIGHTS.get(kind, 12)), minimum + 3)
            source = "type_estimate"
    return {"height": round(height, 4), "minHeight": round(minimum, 4), "heightSource": source}


def polygon_parts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        if geometry.area >= 0.05:
            yield orient(geometry, sign=1)
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from polygon_parts(part)


def line_parts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "LineString":
        if geometry.length >= 0.1:
            yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from line_parts(part)


def point_list(coordinates, precision=3):
    return [[x, z] if precision is None else [round(x, precision), round(z, precision)] for x, z in coordinates]


def polygon_rings(polygon, precision=3):
    return [point_list(polygon.exterior.coords, precision)] + [point_list(ring.coords, precision) for ring in polygon.interiors]


def triangulate_polygon(polygon, precision=3):
    """Constrained triangles cover the actual polygon, excluding every hole."""
    if not hasattr(shapely, "constrained_delaunay_triangles"):
        raise RuntimeError("Shapely 2.1 with constrained_delaunay_triangles is required; no lossy fan fallback is allowed")
    triangles = shapely.constrained_delaunay_triangles(polygon)
    result = []
    area = 0.0
    for triangle in triangles.geoms:
        if triangle.area <= 1e-9:
            continue
        if not polygon.covers(triangle):
            raise ValueError("Constrained triangle crosses an area boundary or hole")
        result.append(point_list(orient(triangle, sign=1).exterior.coords, precision)[:3])
        area += triangle.area
    if abs(area - polygon.area) > max(0.001, polygon.area * 1e-8):
        raise ValueError("Constrained triangulation failed to cover the complete polygon")
    return result


def build_land_areas(bounds, water, green):
    """Triangulate exposed ground using the exact published area boundaries.

    A full rectangle beneath water creates depth conflicts at city distances.
    Subtracting the rendered water/green footprints removes those overlapping
    faces while keeping islands and holes as separate ground polygons.
    """
    rectangle = box(bounds["minX"], bounds["minZ"], bounds["maxX"], bounds["maxZ"])
    masks = []
    for area in water + green:
        polygon = Polygon(area["rings"][0], area["rings"][1:])
        masks.append(polygon if polygon.is_valid else shapely.make_valid(polygon))
    exposed = rectangle.difference(unary_union(masks)) if masks else rectangle
    polygons = [exposed] if exposed.geom_type == "Polygon" else list(exposed.geoms)
    result = []
    for polygon in polygons:
        if polygon.is_empty or polygon.geom_type != "Polygon" or polygon.area <= 1e-9:
            continue
        polygon = orient(polygon, sign=1)
        # Keep new segment intersections at full precision: re-rounding them
        # would shift the shared edges and reintroduce narrow overlap slivers.
        result.append({"id": f"ground/{len(result)}", "name": "城市地表",
                       "rings": polygon_rings(polygon, precision=None), "triangles": triangulate_polygon(polygon, precision=None)})
    return result


def is_building_part(tags):
    return tags.get("building:part", "no") not in {"no", "0", "false", ""}


def select_building_parts(records):
    """Give part footprints priority; retain unmodelled pieces of the parent."""
    parts = [entry["polygon"] for entry in records if is_building_part(entry["tags"])]
    tree = STRtree(parts) if parts else None
    selected = []
    changed = 0
    for record in records:
        polygon = record["polygon"]
        if tree is not None and not is_building_part(record["tags"]):
            overlaps = [parts[int(i)] for i in tree.query(polygon, predicate="intersects")
                        if polygon.intersection(parts[int(i)]).area > 0.05]
            if overlaps:
                polygon = polygon.difference(unary_union(overlaps))
                changed += 1
        for index, part in enumerate(polygon_parts(polygon)):
            selected.append({**record, "id": record["id"] if index == 0 else record["id"] + f":remainder{index}", "polygon": part})
    return selected, changed


def choose_spawn(roads, buildings, water, target=None, bounds=None):
    """Nearest clear road centre point; reject bridge/tunnel and 2.5 m hazards."""
    target = target or project_point(121.4906, 31.2386)
    target_point = Point(target)
    obstacles = buildings + water
    tree = STRtree(obstacles) if obstacles else None
    candidates = []
    for road in roads:
        if road["bridge"] or road["tunnel"] or road["width"] < 3:
            continue
        line = LineString(road["points"])
        if line.length < 6:
            continue
        nearest = line.project(target_point)
        distances = {min(max(nearest, 3), line.length - 3)}
        distances.update(3 + i * 10 for i in range(max(0, int((line.length - 6) / 10) + 1)))
        for distance in distances:
            point = line.interpolate(distance)
            score = point.distance(target_point)
            candidates.append((score, road["id"], distance, point, line))
    candidates.sort(key=lambda entry: (entry[0], entry[1], entry[2]))
    for _, road_id, distance, point, line in candidates:
        point = Point(round(point.x, 3), round(point.y, 3))
        if bounds and not (bounds["minX"] + 4 < point.x < bounds["maxX"] - 4 and bounds["minZ"] + 4 < point.y < bounds["maxZ"] - 4):
            continue
        if tree is not None and len(tree.query(point.buffer(2.5), predicate="intersects")):
            continue
        before = line.interpolate(max(0, distance - 1))
        after = line.interpolate(min(line.length, distance + 1))
        return {"x": point.x, "z": point.y, "yaw": round(math.atan2(after.x - before.x, after.y - before.y), 7), "roadId": road_id}
    raise ValueError("No safe non-bridge, non-tunnel road spawn exists outside buildings and water")


def choose_bund_reference(roads, landmarks, origin=ORIGIN):
    # Anchor to a real mapped Bund road, avoiding coordinate-system ambiguity
    # in external tourist POIs that can put a nominal Bund point across the river.
    approximate = Point(project_point(121.4906, 31.2386, origin))
    for name in ("中山东一路", "中山东二路"):
        lines = [LineString(road["points"]) for road in roads if road["name"] == name]
        if lines:
            line = min(lines, key=lambda item: item.distance(approximate))
            point = line.interpolate(line.project(approximate))
            return (point.x, point.y), f"actual OSM road {name}"
    for landmark in landmarks:
        if landmark["name"].strip().lower() in LANDMARK_GROUPS[4]:
            return (landmark["x"], landmark["z"]), f"actual OSM landmark {landmark['name']}"
    raise ValueError("Source has no recognizable OSM Bund road or landmark to anchor a safe road spawn")


def tag_true(tags, key):
    return tags.get(key, "no") not in {"no", "0", "false", ""}


def osm_name(tags):
    return tags.get("name:zh", tags.get("name", tags.get("name:en", "")))


def landmark_index(tags):
    # A secondary translation such as name:en=Bund on 外滩派出所 must not
    # turn a police station into the Bund attraction.
    name = osm_name(tags).strip().lower()
    return next((index for index, aliases in enumerate(LANDMARK_GROUPS) if name in aliases), None)


def road_width(tags):
    width = parse_length(tags.get("width"))
    if width and 2 <= width <= 60:
        return round(width, 2)
    lanes = positive_number(tags.get("lanes"))
    if lanes and lanes <= 16:
        return max(3, round(lanes * 3.2, 2))
    kind = tags["highway"]
    return max(4, ROAD_WIDTHS[kind.removesuffix("_link")] * (0.6 if kind.endswith("_link") else 1))


def area_kind(tags):
    if tag_true(tags, "building") or is_building_part(tags):
        return "buildings"
    if tags.get("natural") == "water" or tags.get("waterway") == "riverbank" or tags.get("landuse") in {"reservoir", "basin"}:
        return "water"
    if tags.get("leisure") in {"park", "garden", "nature_reserve", "golf_course"} or tags.get("landuse") in {"grass", "forest", "recreation_ground", "village_green", "meadow"} or tags.get("natural") in {"wood", "grassland", "scrub"}:
        return "green"
    return None


def source_metadata(input_path, source_path, native_input=None):
    with Path(source_path).open(encoding="utf-8-sig") as stream:
        source = json.load(stream)
    with Path(input_path).open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if not source.get("sha256") or source["sha256"].lower() != digest:
        raise ValueError("Input SHA-256 does not match the source manifest sha256")
    if not source.get("url") or not source.get("license") or not source.get("attribution"):
        raise ValueError("Source manifest requires url, license and attribution")
    with osmium.io.Reader(native_input if native_input is not None else str(input_path), osmium.osm.NOTHING) as reader:
        timestamp = reader.header().get("osmosis_replication_timestamp")
    snapshot = timestamp or source.get("snapshot") or source.get("downloadedAt")
    if not snapshot:
        raise ValueError("Source manifest and OSM header do not identify a snapshot date")
    return {"url": source["url"], "sha256": digest, "snapshot": snapshot,
            "attribution": source["attribution"], "license": source["license"]}


def atomic_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, prefix=path.name + ".", suffix=".tmp", delete=False) as stream:
            temporary = Path(stream.name)
            json.dump(data, stream, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()


def prepare_city(input_path, source_path, output_path, bbox=BBOX, origin=ORIGIN):
    # libosmium's Windows build uses narrow filenames. A byte buffer permits
    # the same authorized file to be read through Python's Unicode-aware I/O;
    # native OSM parsing/filtering is unchanged and ASCII PBF paths stream.
    native_input = str(input_path)
    buffered_input = None
    if os.name == "nt" and not native_input.isascii():
        buffered_input = Path(input_path).read_bytes()
        native_input = osmium.io.FileBuffer(buffered_input, "pbf" if str(input_path).endswith(".pbf") else "osm")
    source = source_metadata(input_path, source_path, native_input)
    clipping = box(*bbox)
    east0, north0 = TRANSFORMER.transform(*origin)

    def project_geometry(geometry):
        projected = transform(TRANSFORMER.transform, geometry)
        return transform(lambda x, y, z=None: (x - east0, y - north0), projected)

    corners = [project_point(lon, lat, origin) for lon in (bbox[0], bbox[2]) for lat in (bbox[1], bbox[3])]
    bounds = {"minX": round(min(p[0] for p in corners), 3), "maxX": round(max(p[0] for p in corners), 3),
              "minZ": round(min(p[1] for p in corners), 3), "maxZ": round(max(p[1] for p in corners), 3)}
    roads, buildings, areas, landmark_candidates, river_lines = [], [], {"water": [], "green": []}, {}, []
    rejected = Counter()
    factory = osmium.geom.WKBFactory()
    area_keys = ("building", "building:part", "natural", "water", "waterway", "landuse", "leisure")
    # KeyFilter runs in native libosmium after location/area assembly. In
    # particular, millions of ordinary nodes never cross into Python.
    processor = (osmium.FileProcessor(native_input).with_locations("flex_mem")
                 .with_areas(osmium.filter.KeyFilter(*area_keys, "name", "name:zh", "name:en"))
                 .with_filter(osmium.filter.KeyFilter(*area_keys, "highway", "name", "name:zh", "name:en")))

    def remember_landmark(object_id, tags, geometry, priority):
        if geometry.is_empty:
            return
        name = osm_name(tags)
        group_index = landmark_index(tags)
        if group_index is None:
            return
        point = geometry.representative_point()
        existing = landmark_candidates.get(group_index)
        if existing is None or priority > existing[0]:
            landmark_candidates[group_index] = (priority, {"id": object_id, "name": name, "x": round(point.x, 3), "z": round(point.y, 3)})

    print("Reading OSM tags and assembled multipolygons...", flush=True)
    for obj in processor:
        if obj.is_relation():
            continue
        if obj.is_node():
            if not obj.location.valid():
                continue
            lon, lat = obj.location.lon, obj.location.lat
            if bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]:
                remember_landmark(f"node/{obj.id}", dict(obj.tags), Point(project_point(lon, lat, origin)), 1)
            continue
        tags = dict(obj.tags)
        is_area = obj.is_area()
        kind = area_kind(tags) if is_area else None
        is_road = obj.is_way() and tags.get("highway") in ROAD_KINDS
        is_river = obj.is_way() and tags.get("waterway") == "river" and osm_name(tags).lower() in RIVER_NAMES
        if not kind and not is_road and not is_river and landmark_index(tags) is None:
            continue
        try:
            wkb = factory.create_multipolygon(obj) if is_area else factory.create_linestring(obj)
            geographic = shapely.from_wkb(wkb)
        except (RuntimeError, ValueError):
            rejected["missing_or_invalid_geometry"] += 1
            continue
        # Bounding-box rejection precedes validity repair, clipping, projection,
        # coordinate extraction and triangulation for all selected geometries.
        west, south, east, north = geographic.bounds
        if east < bbox[0] or west > bbox[2] or north < bbox[1] or south > bbox[3]:
            continue
        if not geographic.is_valid:
            geographic = shapely.make_valid(geographic)
            rejected["repaired_geometry"] += 1
        geometry = project_geometry(geographic.intersection(clipping))
        if geometry.is_empty:
            continue
        object_id = ("way/" if obj.from_way() else "relation/") + str(obj.orig_id()) if is_area else f"way/{obj.id}"
        remember_landmark(object_id, tags, geometry, 2 if is_area else 0)
        if is_river:
            river_lines.append((osm_name(tags), geometry))
        if is_road:
            try:
                layer = int(tags.get("layer", "0"))
            except ValueError:
                layer = 0
                rejected["invalid_road_layer"] += 1
            for index, line in enumerate(line_parts(geometry)):
                points = point_list(line.coords)
                points = [p for i, p in enumerate(points) if not i or p != points[i - 1]]
                if len(points) < 2:
                    continue
                if tags.get("oneway") == "-1":
                    points.reverse()
                roads.append({"id": object_id if index == 0 else object_id + f":{index}", "name": osm_name(tags),
                              "kind": tags["highway"], "width": road_width(tags), "points": points,
                              "bridge": tag_true(tags, "bridge"), "tunnel": tag_true(tags, "tunnel"), "layer": layer,
                              "oneway": tag_true(tags, "oneway") or tags.get("junction") == "roundabout"})
        elif kind:
            for index, polygon in enumerate(polygon_parts(geometry)):
                record = {"id": object_id if index == 0 else object_id + f":{index}", "polygon": polygon, "tags": tags}
                (buildings if kind == "buildings" else areas[kind]).append(record)

    print(f"Clipped features: {len(roads)} roads, {len(buildings)} building areas, {len(areas['water'])} water areas", flush=True)
    buildings, replaced = select_building_parts(buildings)
    output_buildings, output_areas = [], {"water": [], "green": []}
    # Deduplicate identical area geometry produced as both member way and relation.
    seen_buildings = set()
    for record in buildings:
        polygon, tags = record["polygon"], record["tags"]
        heights = building_height(tags)
        key = (shapely.normalize(polygon).wkb, heights["height"], heights["minHeight"])
        if key in seen_buildings:
            continue
        seen_buildings.add(key)
        output_buildings.append({"id": record["id"], "name": osm_name(tags), "kind": tags.get("building:part", tags.get("building", "yes")),
                                 "rings": polygon_rings(polygon), "roof": triangulate_polygon(polygon), **heights})
    river_found = False
    propagated_names = 0
    for kind, records in areas.items():
        seen = set()
        # Prefer a named relation over an otherwise identical unnamed polygon.
        for record in sorted(records, key=lambda entry: (not bool(osm_name(entry["tags"])), entry["id"])):
            polygon = record["polygon"]
            key = shapely.normalize(polygon).wkb
            if key in seen:
                continue
            seen.add(key)
            name = osm_name(record["tags"])
            if kind == "water":
                if name.lower() in RIVER_NAMES:
                    river_found = True
                elif not name:
                    for river_name, river_line in river_lines:
                        if polygon.intersection(river_line).length > 50:
                            name = river_name
                            propagated_names += 1
                            river_found = True
                            break
            output_areas[kind].append({"id": record["id"], "name": name, "rings": polygon_rings(polygon), "triangles": triangulate_polygon(polygon)})
    if not river_found:
        raise ValueError("Source has no verified Huangpu River water polygon in the study bbox; refusing to publish an incomplete city")
    roads.sort(key=lambda item: item["id"])
    output_buildings.sort(key=lambda item: item["id"])
    landmarks = [entry[1] for _, entry in sorted(landmark_candidates.items())]
    spawn_target, spawn_reference = choose_bund_reference(roads, landmarks, origin)
    spawn = choose_spawn(roads, [record["polygon"] for record in buildings], [record["polygon"] for record in areas["water"]], target=spawn_target, bounds=bounds)
    spawn_distance = Point(spawn["x"], spawn["z"]).distance(Point(spawn_target))
    limitations = [
        "OSM-derived city whitebox, not a surveyed or photorealistic reconstruction; source geometry completeness and positional accuracy vary.",
        "Study rectangle is a gameplay extent, not an administrative boundary. WGS84 is clipped then transformed to EPSG:32651; projected origin is subtracted; x east, z north; 1 unit = 1 metre; coordinates rounded to 0.001 m without claiming millimetre source accuracy.",
        "Height provenance: osm_height uses valid OSM height tags; levels_estimate assumes 3 m per above-ground level; type_estimate uses fixed building-type defaults, never surveyed heights. Invalid or roof-below-minimum heights use the documented fallback.",
        "Type height defaults in metres: " + json.dumps(TYPE_HEIGHTS, sort_keys=True) + "; other types 12; all type estimates extend at least 3 m above minHeight.",
        f"Building-part priority: parent geometry was reduced in {replaced} polygon records wherever building:part overlaps; uncovered parent portions remain. Vertical facade and roof details are schematic.",
        "Road widths use valid width tags, otherwise lanes × 3.2 m, otherwise fixed class defaults. Roads retain bridge/tunnel/layer; these tags do not provide surveyed deck/underground elevations or accurate routing. No missing connections were invented.",
        "Water and green areas retain OSM outer/inner rings and constrained triangle coverage. Green polygons represent mapped land-cover tags, not individual trees.",
        "Landmark points use recognized names present in this OSM extract and representative geometry points; no missing landmark or detailed landmark model is fabricated.",
        f"Spawn uses an existing non-bridge, non-tunnel road with 2.5 m building/water clearance; reference is {spawn_reference}; distance to that Bund reference is {spawn_distance:.1f} m.",
    ]
    if spawn_distance > 800:
        limitations.append("No verified clear road was found within 800 m of the Bund search reference; the nearest verified safe road elsewhere in the study area was selected.")
    if propagated_names:
        limitations.append(f"{propagated_names} otherwise unnamed OSM water polygon(s) receive the actual Huangpu River name from an intersecting named OSM river centreline; polygon boundaries remain the original OSM water geometry.")
    if rejected:
        limitations.append("Geometry/tag processing diagnostics: " + json.dumps(dict(rejected), sort_keys=True))
    data = {"schemaVersion": 1, "meta": {"id": "shanghai-huangpu-core", "name": "上海黄浦核心区 · OSM 城市白模",
            "bboxWgs84": list(bbox), "originWgs84": list(origin), "projection": PROJECTION, "units": "metres", "bounds": bounds,
            "source": source, "counts": {"roads": len(roads), "buildings": len(output_buildings), "water": len(output_areas["water"]), "green": len(output_areas["green"])},
            "heightSources": dict(Counter(building["heightSource"] for building in output_buildings)), "limitations": limitations},
            "roads": roads, "buildings": output_buildings, "water": output_areas["water"], "green": output_areas["green"],
            "land": build_land_areas(bounds, output_areas["water"], output_areas["green"]), "landmarks": landmarks, "spawn": spawn}
    atomic_json(output_path, data)
    print(json.dumps({"output": str(output_path), "counts": data["meta"]["counts"], "heightSources": data["meta"]["heightSources"], "landmarks": len(landmarks), "spawn": spawn}, ensure_ascii=True), flush=True)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="Source Shanghai .osm.pbf")
    parser.add_argument("--source", required=True, type=Path, help="UTF-8 source manifest with verified SHA-256")
    parser.add_argument("--output", required=True, type=Path, help="Output schema-v1 city JSON (atomic replacement)")
    arguments = parser.parse_args()
    try:
        prepare_city(arguments.input, arguments.source, arguments.output)
    except (ValueError, RuntimeError, OSError) as error:
        print(f"Shanghai preparation failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
