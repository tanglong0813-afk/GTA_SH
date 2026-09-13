#!/usr/bin/env python3
"""Export verified OSM Huangpu walkways, safe route fragments and labelled props.

Uses the existing project osmium/Shapely/pyproj environment. The original city,
source manifest and PBF are read only. Candidate validation precedes publication.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
import math
import os
from pathlib import Path
import sys
import time

import osmium
import shapely
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import transform, unary_union
from shapely.prepared import prep

from prepare_shanghai import (BBOX, ORIGIN, PROJECTION, RIVER_NAMES, TRANSFORMER,
                              atomic_json, line_parts, osm_name, parse_length,
                              point_list, polygon_parts, polygon_rings,
                              project_point, source_metadata, tag_true,
                              triangulate_polygon)

WIDTHS = {"footway": 2.4, "path": 2.0, "pedestrian": 4.0}
PROP_RADII = {"tree": 0.6, "bench": 1.2}
PROP_LIMITS = {"tree": 160, "bench": 80}
AUTHORED_WAYS = {"way/909084827", "way/909213000"}
# Game viewpoints from the unchanged v0.4 exploration plan, not OSM furniture.
# A changed extract requires re-verifying these game reservations before any
# authored sites are generated automatically.
RESERVATION_SOURCE_SHA = "98d64de9dbd32a130178add4c7ecac1114526b30dfaf2c99dd6e2b6081ebd0db"
EXPLORATION_RESERVATIONS = [(-304.99349233637986, 746.6283372090595),
                          (-339.94545536773, 809.4574789998898),
                          (-367.26011674611755, 892.3781509857231)]
GEOMETRY_EPSILON = 0.005  # Conservative buffer tessellation/edge clearance.


def is_public_ground_walkway(tags):
    if tags.get("highway") not in WIDTHS:
        return False
    if any(tag_true(tags, key) for key in ("area", "indoor", "bridge", "tunnel", "construction", "proposed")):
        return False
    if any(tags.get(key, "").lower() in {"private", "no", "customers", "permit", "delivery", "agricultural", "forestry"} for key in ("access", "foot")):
        return False
    for key in ("layer", "level"):
        try:
            if float(tags.get(key, "0")) != 0:
                return False
        except (TypeError, ValueError):
            return False
    return True


def walkway_width(tags):
    width = parse_length(tags.get("width"))
    return (width, "osm") if width is not None and 0.8 <= width <= 12 else (WIDTHS[tags["highway"]], "estimate")


def _area_polygon(area):
    polygon = Polygon(area["rings"][0], area["rings"][1:])
    if not polygon.is_valid:
        raise ValueError(f"Invalid published city polygon {area.get('id')}")
    return polygon


def _masks(city):
    bounds = city["meta"]["bounds"]
    rectangle = box(bounds["minX"], bounds["minZ"], bounds["maxX"], bounds["maxZ"])
    water = [_area_polygon(area) for area in city["water"]]
    river = [polygon for area, polygon in zip(city["water"], water) if area["name"].strip().lower() in RIVER_NAMES]
    if not river:
        raise ValueError("City has no name-verified Huangpu River water polygon")
    buildings = [_area_polygon(area) for area in city["buildings"] if area["minHeight"] < 2]
    roads = [LineString(road["points"]).buffer(road["width"] / 2, quad_segs=32)
             for road in city["roads"] if not road["tunnel"]]
    forbidden = unary_union(water + buildings)
    motor = unary_union(roads)
    study = rectangle.intersection(unary_union(river).buffer(350, quad_segs=32))
    # Build large unions once. Preparing the unions avoids repeating expensive
    # polygon traversal at every furniture candidate and triangle.
    return {"study": study, "forbidden": forbidden, "motor": motor,
            "pavingMask": unary_union([forbidden, motor]),
            "routeMask": unary_union([forbidden.buffer(0.6 + GEOMETRY_EPSILON, quad_segs=32),
                                       motor.buffer(0.8 + GEOMETRY_EPSILON, quad_segs=32)])}


def _path_record(record, line, fragment):
    tags = record["tags"]
    width, width_source = walkway_width(tags)
    return {"id": f"{record['sourceId']}:fragment{fragment}", "sourceId": record["sourceId"],
            "name": osm_name(tags), "kind": tags["highway"], "footway": tags.get("footway", ""),
            "surface": tags.get("surface", ""), "width": width, "widthSource": width_source,
            "points": point_list(line.coords, precision=None)}


def _sort_lines(geometry, source_line):
    return sorted(line_parts(geometry), key=lambda line: (source_line.project(Point(line.coords[0])), tuple(line.coords)))


def _heading(line, along):
    before = line.interpolate(max(0, along - 0.3))
    after = line.interpolate(min(line.length, along + 0.3))
    return math.atan2(after.x - before.x, after.y - before.y)


def _prop_sites(paths, nodes, city, masks, reservations, authored):
    lines = [(path, LineString(path["points"])) for path in paths]
    bands = unary_union([line.buffer(path["width"] / 2 + 0.6, quad_segs=32) for path, line in lines])
    spawn = Point(city["spawn"]["x"], city["spawn"]["z"])
    reserve_points = [Point(point) for point in reservations]
    prepared_study = prep(masks["study"])
    props, counts = [], Counter()

    def accept(candidate):
        kind = candidate["kind"]
        radius = PROP_RADII[kind]
        point = Point(candidate["x"], candidate["z"])
        if counts[kind] >= PROP_LIMITS[kind] or not prepared_study.covers(point.buffer(radius + GEOMETRY_EPSILON)):
            return False
        if (point.distance(masks["forbidden"]) < radius + GEOMETRY_EPSILON or
                (not masks["motor"].is_empty and point.distance(masks["motor"]) < radius + 0.7 + GEOMETRY_EPSILON) or
                point.distance(bands) < radius + GEOMETRY_EPSILON):
            return False
        if any(point.distance(stop) < 7 + radius for stop in reserve_points):
            return False
        if any(point.distance(Point(prop["x"], prop["z"])) < max(2.5, radius + PROP_RADII[prop["kind"]]) for prop in props):
            return False
        props.append(candidate)
        counts[kind] += 1
        return True

    # Source nodes win over authored sites, regardless of source iteration order.
    for node in sorted(nodes, key=lambda node: node["sourceId"]):
        point = Point(node["x"], node["z"])
        nearest = min(lines, key=lambda entry: (entry[1].distance(point), entry[0]["id"]))
        if nearest[1].distance(point) > nearest[0]["width"] / 2 + 12:
            continue
        accept({"id": node["sourceId"], "kind": node["kind"], "x": point.x, "z": point.y,
                "yaw": _heading(nearest[1], nearest[1].project(point)) + (math.pi / 2 if node["kind"] == "bench" else 0),
                "source": "osm", "sourceId": node["sourceId"]})
    if authored:
        for path, line in lines:
            if path["sourceId"] not in AUTHORED_WAYS or line.distance(spawn) > 450:
                continue
            for kind, spacing, start in [("tree", 24, 12), ("bench", 48, 24)]:
                for index in range(max(0, int((line.length - start) // spacing) + 1)):
                    along = start + index * spacing
                    anchor = line.interpolate(along)
                    yaw = _heading(line, along)
                    offset = path["width"] / 2 + 0.6 + PROP_RADII[kind] + 0.6
                    side = 1 if index % 2 == 0 else -1
                    # Try the alternate side if the preferred side is blocked;
                    # never move a source path or create a connecting segment.
                    for direction in [side, -side]:
                        point = Point(anchor.x + math.cos(yaw) * offset * direction,
                                      anchor.y - math.sin(yaw) * offset * direction)
                        if point.distance(spawn) > 450:
                            continue
                        if accept({"id": f"authored/{path['id']}/{kind}/{index}", "kind": kind,
                                   "x": point.x, "z": point.y, "yaw": yaw + (math.pi / 2 if kind == "bench" else 0),
                                   "source": "authored", "sourceId": path["sourceId"]}):
                            break
    return sorted(props, key=lambda prop: prop["id"])


def build_walkways(records, nodes, city, source, reserved_stops=None):
    if source["sha256"].lower() != city["meta"]["source"]["sha256"].lower():
        raise ValueError("Walkway source SHA-256 must equal the current city source")
    if city["meta"]["projection"] != PROJECTION or tuple(city["meta"]["originWgs84"]) != ORIGIN:
        raise ValueError("City projection and origin do not match the walkway exporter")
    masks = _masks(city)
    paths, fragment_counts = [], Counter()
    for record in sorted(records, key=lambda entry: (entry["sourceId"], tuple(entry["line"].coords))):
        if not is_public_ground_walkway(record["tags"]):
            continue
        source_line = record["line"]
        for line in _sort_lines(source_line.intersection(masks["study"]), source_line):
            paths.append(_path_record(record, line, fragment_counts[record["sourceId"]]))
            fragment_counts[record["sourceId"]] += 1
    if not paths:
        raise ValueError("No public ground walkways within the Huangpu study region")
    paving = unary_union([LineString(path["points"]).buffer(path["width"] / 2, cap_style=2, join_style=2) for path in paths])
    paving = paving.difference(masks["pavingMask"]).intersection(masks["study"])
    surfaces = [{"id": f"paving/{index}", "name": "OSM 滨江步道铺装",
                 "rings": polygon_rings(polygon, precision=None),
                 "triangles": triangulate_polygon(polygon, precision=None)}
                for index, polygon in enumerate(sorted(polygon_parts(paving), key=lambda polygon: polygon.bounds))]
    reservations_verified = source["sha256"] == RESERVATION_SOURCE_SHA or reserved_stops is not None
    reservations = reserved_stops if reserved_stops is not None else EXPLORATION_RESERVATIONS if reservations_verified else []
    props = _prop_sites(paths, nodes, city, masks, reservations, reservations_verified)
    props_mask = unary_union([Point(prop["x"], prop["z"]).buffer(PROP_RADII[prop["kind"]] + 0.6 + GEOMETRY_EPSILON, quad_segs=32) for prop in props])
    route_mask = unary_union([masks["routeMask"], props_mask])
    routes = []
    for path in paths:
        if path["footway"] == "crossing":
            continue
        line = LineString(path["points"])
        for index, fragment in enumerate(_sort_lines(line.difference(route_mask), line)):
            if fragment.length >= 12:
                routes.append({**path, "id": f"{path['id']}:route{index}", "points": point_list(fragment.coords, precision=None)})
    limitations = [
        "OSM source line geometry only: public ground highway=footway/pedestrian/path, clipped to the city and 350 m Huangpu water buffer. No connections are inferred between nearby endpoints or separate source ways.",
        "Width provenance: valid OSM width tags from 0.8 to 12 m; otherwise estimates footway 2.4 m, path 2 m, pedestrian 4 m. Paving is schematic, not measured tile detail or surveyed usable path width.",
        "Paving is the dissolved path buffer minus current city water, buildings with minHeight below 2 m, and actual half-width non-tunnel motor roads including bridges. Constrained triangulation preserves holes; runtime ground height is 0.085 m.",
        "NPC routes remain independent source centreline fragments of at least 12 m, cleared 0.6 m from water/buildings/prop footprints and 0.8 m outside motor-road masks, plus a conservative 0.005 m tessellation tolerance. Crossing-tagged paths do not carry NPC routes.",
        "OSM tree/bench nodes retain source=osm and their node id. Source node position is retained; bench orientation is a procedural alignment to the nearest accepted path, not a surveyed orientation.",
        "Furniture with source=authored is game dressing beside actual ways 909084827/909213000 within 450 m of spawn, not evidence of existing trees or benches; sourceId identifies its parent path. Sites reserve all walkway bands, water/buildings/roads and the unchanged v0.4 game exploration stops. No guessed shoreline railing is generated.",
        "Source positional uncertainty and incomplete mapped paths remain. Nearby paths that do not share source geometry remain disconnected; no convenient gaps are bridged.",
    ]
    if not reservations_verified:
        limitations.append("Authored furniture disabled: the current source has no reverified exploration reservation positions.")
    data = {"schemaVersion": 1, "meta": {"citySourceSha256": source["sha256"], "projection": PROJECTION,
            "originWgs84": list(city["meta"]["originWgs84"]), "source": dict(source),
            "counts": {"paths": len(paths), "surfaces": len(surfaces), "props": len(props)}, "limitations": limitations},
            "paths": paths, "routes": routes, "surfaces": surfaces, "props": props}
    validate_walkways(data, city, masks=masks, reserved_stops=reservations)
    return data


def validate_walkways(data, city, masks=None, reserved_stops=None):
    """Reject an invalid candidate before atomic_json can replace a good export."""
    # Reject NaN/Infinity anywhere, including nested output triangles.
    json.dumps(data, allow_nan=False)
    if data["schemaVersion"] != 1 or data["meta"]["citySourceSha256"] != city["meta"]["source"]["sha256"] or data["meta"]["source"]["sha256"] != data["meta"]["citySourceSha256"]:
        raise ValueError("Walkway candidate source/schema mismatch")
    if data["meta"]["projection"] != PROJECTION or data["meta"]["originWgs84"] != city["meta"]["originWgs84"]:
        raise ValueError("Walkway candidate coordinate-system mismatch")
    for key in ("paths", "surfaces", "props"):
        if data["meta"]["counts"][key] != len(data[key]):
            raise ValueError("Walkway candidate counts mismatch")
    masks = masks or _masks(city)
    study = masks["study"].buffer(1e-7)
    prepared_study = prep(study)
    source_paths = {}
    for key in ("paths", "routes", "surfaces", "props"):
        if len({item["id"] for item in data[key]}) != len(data[key]):
            raise ValueError(f"Duplicate {key} ids")
    for path in data["paths"]:
        if path["kind"] not in WIDTHS or path["widthSource"] not in {"osm", "estimate"} or not 0.8 <= path["width"] <= 12 or not path["sourceId"].startswith("way/"):
            raise ValueError("Invalid walkway path source/width")
        line = LineString(path["points"])
        if line.is_empty or not line.is_valid or not prepared_study.covers(line):
            raise ValueError("Walkway path outside study bounds or invalid")
        source_paths.setdefault(path["sourceId"], []).append(line)
    source_lines = {ident: unary_union(lines).buffer(1e-7) for ident, lines in source_paths.items()}
    for route in data["routes"]:
        line = LineString(route["points"])
        if route["sourceId"] not in source_lines or route["footway"] == "crossing" or line.length < 12 - 1e-7 or not source_lines[route["sourceId"]].covers(line):
            raise ValueError("Route introduces a connection absent from its source path")
        if line.distance(masks["forbidden"]) < 0.6 - 1e-7 or (not masks["motor"].is_empty and line.distance(masks["motor"]) < 0.8 - 1e-7):
            raise ValueError("Route lacks ground/road clearance")
    surface_polygons = []
    for surface in data["surfaces"]:
        polygon = _area_polygon(surface)
        if not prepared_study.covers(polygon) or polygon.intersection(masks["pavingMask"]).area > 1e-6:
            raise ValueError("Paving overlaps forbidden ground or leaves study bounds")
        triangles = [Polygon(triangle) for triangle in surface["triangles"]]
        prepared_polygon = prep(polygon.buffer(1e-7))
        if any(len(triangle) != 3 for triangle in surface["triangles"]) or any(not triangle.is_valid or not prepared_polygon.covers(triangle) for triangle in triangles):
            raise ValueError("Paving triangle crosses a boundary or interior hole")
        # The constrained triangulator already guarantees coverage. Validation
        # independently checks coverage and duplicated/missing triangle area.
        merged = unary_union(triangles)
        if abs(sum(triangle.area for triangle in triangles) - polygon.area) > max(1e-6, polygon.area * 1e-8) or merged.symmetric_difference(polygon).area > max(1e-6, polygon.area * 1e-8):
            raise ValueError("Paving triangles overlap or fail to cover their polygon")
        surface_polygons.append(polygon)
    published_paving = unary_union(surface_polygons)
    if abs(sum(polygon.area for polygon in surface_polygons) - published_paving.area) > 1e-6:
        raise ValueError("Duplicate overlapping paving surfaces")
    source_paving = unary_union([LineString(path["points"]).buffer(path["width"] / 2, cap_style=2, join_style=2) for path in data["paths"]])
    source_paving = source_paving.difference(masks["pavingMask"]).intersection(masks["study"])
    # The shared helper intentionally drops sub-0.05 m² slivers. Compare the
    # retained polygons, so tiny discarded debris does not imply missing paving.
    source_paving = unary_union(list(polygon_parts(source_paving)))
    if published_paving.symmetric_difference(source_paving).area > max(1e-6, source_paving.area * 1e-8):
        raise ValueError("Paving does not match the collision-cleared source bands")
    bands = unary_union([LineString(path["points"]).buffer(path["width"] / 2 + 0.6, quad_segs=32) for path in data["paths"]])
    reservations = reserved_stops if reserved_stops is not None else EXPLORATION_RESERVATIONS if data["meta"]["citySourceSha256"] == RESERVATION_SOURCE_SHA else []
    counts = Counter()
    for index, prop in enumerate(data["props"]):
        if prop["kind"] not in PROP_RADII or prop["source"] not in {"osm", "authored"} or not math.isfinite(prop["yaw"]):
            raise ValueError("Invalid prop source/kind/rotation")
        if prop["source"] == "osm" and not prop["sourceId"].startswith("node/") or prop["source"] == "authored" and prop["sourceId"] not in AUTHORED_WAYS:
            raise ValueError("Invalid prop source id")
        counts[prop["kind"]] += 1
        point, radius = Point(prop["x"], prop["z"]), PROP_RADII[prop["kind"]]
        if (not prepared_study.covers(point.buffer(radius)) or point.distance(masks["forbidden"]) < radius - 1e-7 or point.distance(bands) < radius - 1e-7 or
                (not masks["motor"].is_empty and point.distance(masks["motor"]) < radius + 0.7 - 1e-7) or any(point.distance(Point(stop)) < 7 + radius - 1e-7 for stop in reservations)):
            raise ValueError("Prop lacks ground/path/road/reservation clearance")
        if any(point.distance(Point(other["x"], other["z"])) < 2.5 - 1e-7 for other in data["props"][:index]):
            raise ValueError("Props overlap each other")
        if any(point.distance(LineString(route["points"])) < radius + 0.6 - 1e-7 for route in data["routes"]):
            raise ValueError("Route intersects a final prop footprint")
    if any(counts[kind] > limit for kind, limit in PROP_LIMITS.items()):
        raise ValueError("Prop count exceeds the fixed visual budget")


def read_osm_walkways(native_input, city):
    bbox = city["meta"]["bboxWgs84"]
    origin = city["meta"]["originWgs84"]
    clipping = box(*bbox)
    east0, north0 = TRANSFORMER.transform(*origin)

    def project_geometry(geometry):
        projected = transform(TRANSFORMER.transform, geometry)
        return transform(lambda x, y, z=None: (x - east0, y - north0), projected)

    records, nodes, rejected = [], [], Counter()
    factory = osmium.geom.WKBFactory()
    processor = (osmium.FileProcessor(native_input).with_locations("flex_mem")
                 .with_filter(osmium.filter.KeyFilter("highway", "natural", "amenity")))
    for obj in processor:
        tags = dict(obj.tags)
        if obj.is_node():
            kind = "tree" if tags.get("natural") == "tree" else "bench" if tags.get("amenity") == "bench" else None
            if not kind or not obj.location.valid() or any(tag_true(tags, key) for key in ("indoor", "bridge", "tunnel")) or any(tags.get(key, "") in {"private", "no"} for key in ("access", "foot")):
                continue
            if any(tags.get(key, "0") not in {"0", "0.0"} for key in ("level", "layer")):
                continue
            lon, lat = obj.location.lon, obj.location.lat
            if bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]:
                x, z = project_point(lon, lat, origin)
                nodes.append({"sourceId": f"node/{obj.id}", "kind": kind, "x": x, "z": z})
        elif obj.is_way() and is_public_ground_walkway(tags):
            try:
                geometry = shapely.from_wkb(factory.create_linestring(obj))
                if not geometry.is_valid:
                    rejected["invalid_source_line"] += 1
                    continue
                if not geometry.intersects(clipping):
                    continue
                for line in line_parts(project_geometry(geometry.intersection(clipping))):
                    records.append({"sourceId": f"way/{obj.id}", "tags": tags, "line": line})
            except (RuntimeError, ValueError):
                rejected["invalid_or_missing_source_geometry"] += 1
    return records, nodes, rejected


def prepare_walkways(input_path, source_path, city_path, output_path):
    started = time.perf_counter()
    for existing in (input_path, source_path, city_path):
        if Path(output_path).resolve() == Path(existing).resolve():
            raise ValueError("Walkway output cannot replace an input/source/current city file")
    city = json.loads(Path(city_path).read_text(encoding="utf-8-sig"))
    native_input = str(input_path)
    buffered_input = None
    if os.name == "nt" and not native_input.isascii():
        buffered_input = Path(input_path).read_bytes()
        native_input = osmium.io.FileBuffer(buffered_input, "pbf" if str(input_path).endswith(".pbf") else "osm")
    source = source_metadata(input_path, source_path, native_input)
    if source["sha256"].lower() != city["meta"]["source"]["sha256"].lower():
        raise ValueError("Input source SHA-256 differs from the current city source")
    if city["schemaVersion"] != 1 or city["meta"]["projection"] != PROJECTION or tuple(city["meta"]["originWgs84"]) != ORIGIN or tuple(city["meta"]["bboxWgs84"]) != BBOX:
        raise ValueError("City schema/projection/origin/bbox differs from the verified Shanghai export")
    print("Reading source walkways and tree/bench nodes...", flush=True)
    records, nodes, rejected = read_osm_walkways(native_input, city)
    print(f"Building independent walkway fragments from {len(records)} source records and {len(nodes)} furniture nodes...", flush=True)
    data = build_walkways(records, nodes, city, source)
    if rejected:
        data["meta"]["limitations"].append("OSM geometry diagnostics: " + json.dumps(dict(rejected), sort_keys=True))
    atomic_json(output_path, data)
    summary = {"output": str(output_path), "counts": data["meta"]["counts"], "routes": len(data["routes"]),
               "triangles": sum(len(surface["triangles"]) for surface in data["surfaces"]),
               "propsByKind": dict(Counter(prop["kind"] for prop in data["props"])),
               "propsBySource": dict(Counter(prop["source"] for prop in data["props"])),
               "seconds": round(time.perf_counter() - started, 3)}
    print(json.dumps(summary, ensure_ascii=True), flush=True)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="Verified source .osm.pbf")
    parser.add_argument("--source", required=True, type=Path, help="Source manifest with SHA-256")
    parser.add_argument("--city", required=True, type=Path, help="Current city JSON, read only")
    parser.add_argument("--output", required=True, type=Path, help="Independent walkways JSON, atomic replacement")
    arguments = parser.parse_args()
    try:
        prepare_walkways(arguments.input, arguments.source, arguments.city, arguments.output)
    except (ValueError, RuntimeError, OSError, KeyError, TypeError) as error:
        print(f"Walkway preparation failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
