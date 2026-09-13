#!/usr/bin/env python3
"""Prepare a source-preserving optional Fuxing Park layer and safe arrival.

Existing Shanghai geometry, the PBF and its manifest remain read only. The park
already lies within the published city bounds; this does not expand the map.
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
from shapely.geometry.polygon import orient
from shapely.ops import transform, unary_union
from shapely.prepared import prep

from prepare_shanghai import (BBOX, ORIGIN, ORIGIN_METRES, PROJECTION, TRANSFORMER,
                              atomic_json, line_parts, osm_name, point_list,
                              polygon_rings, project_point, source_metadata,
                              tag_true, triangulate_polygon)
from prepare_walkways import is_public_ground_walkway, walkway_width

PARK_ID = "way/39961770"
PARK_NAME = "复兴公园"
RADII = {"tree": .7, "bench": 1.2}
LIMITS = {"tree": 180, "bench": 45}
TOLERANCE = .005


def _polygon(area):
    polygon = Polygon(area["rings"][0], area["rings"][1:])
    if not polygon.is_valid:
        raise ValueError(f"Invalid source/candidate area {area.get('id')}")
    return polygon


def _polygons(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Polygon":
        if geometry.area > 1e-9:
            yield orient(geometry, sign=1)
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from _polygons(part)


def _areas(geometry, prefix, name="", kind=None):
    result = []
    for index, polygon in enumerate(sorted(_polygons(geometry), key=lambda p: (p.bounds, p.area))):
        result.append({"id": f"{prefix}:{index}", "name": name,
                       "rings": polygon_rings(polygon, precision=None),
                       "triangles": triangulate_polygon(polygon, precision=None),
                       **({"kind": kind} if kind else {})})
    return result


def _union(areas):
    return unary_union([_polygon(area) for area in areas])


def _local_masks(city, boundary, water=None):
    bounds = city["meta"]["bounds"]
    rectangle = box(bounds["minX"], bounds["minZ"], bounds["maxX"], bounds["maxZ"])
    study = boundary.buffer(35, quad_segs=24).intersection(rectangle)
    buildings = [_polygon(item) for item in city["buildings"] if item["minHeight"] < 2 and _polygon(item).intersects(study)]
    ponds = [_polygon(item) for item in city["water"] if _polygon(item).intersects(study)]
    if water:
        ponds.extend(_polygon(item) for item in water)
    roads = [LineString(road["points"]).buffer(road["width"] / 2, quad_segs=24) for road in city["roads"]
             if not road["tunnel"] and LineString(road["points"]).distance(study) <= road["width"] / 2]
    return {"study": study, "rectangle": rectangle, "buildings": unary_union(buildings),
            "water": unary_union(ponds), "roads": unary_union(roads),
            "forbidden": unary_union(buildings + ponds)}


def _heading(line, along):
    a, b = line.interpolate(max(0, along - .3)), line.interpolate(min(line.length, along + .3))
    return math.atan2(b.x - a.x, b.y - a.y)


def _car_polygon(x, z, yaw):
    sx, cz = math.sin(yaw), math.cos(yaw)
    return Polygon([(x + cz * right + sx * forward, z - sx * right + cz * forward)
                    for right, forward in [(-1, -2.25), (1, -2.25), (1, 2.25), (-1, 2.25)]])


def choose_arrival(boundary, paths, entrances, city, masks):
    """Choose independently safe road and source-path locations, not a new link."""
    line_paths = [(path, LineString(path["points"])) for path in paths]
    candidates = []
    for entrance in entrances:
        gate = Point(entrance["x"], entrance["z"])
        if gate.distance(boundary.boundary) > 35:
            continue
        walk_options = []
        for path, line in line_paths:
            if line.distance(gate) > 6:
                continue
            nearest = line.project(gate)
            for delta in (0, 1, -1, 2, -2, 4, -4, 6, -6):
                p = line.interpolate(min(line.length, max(0, nearest + delta)))
                if p.distance(boundary.boundary) > 12 or p.distance(gate) > 10:
                    continue
                if p.distance(masks["forbidden"]) < .4 + TOLERANCE or not masks["rectangle"].covers(p.buffer(.4)):
                    continue
                walk_options.append((p.distance(gate) + (0 if boundary.covers(p) else 2), path["id"], p))
        for road in city["roads"]:
            if road["bridge"] or road["tunnel"] or road.get("layer", 0) != 0 or road["width"] < 3:
                continue
            line = LineString(road["points"])
            if line.length < 6 or line.distance(gate) > 120:
                continue
            nearest = line.project(gate)
            for delta in (0, -3, 3, -6, 6, -10, 10, -15, 15):
                along = min(line.length - 2.5, max(2.5, nearest + delta))
                p = line.interpolate(along)
                if boundary.covers(p) or p.distance(gate) > 120:
                    continue
                yaw = _heading(line, along)
                footprint = _car_polygon(p.x, p.y, yaw)
                if footprint.distance(masks["forbidden"]) < .15 or not masks["rectangle"].covers(footprint):
                    continue
                for walk_score, path_id, walk in walk_options:
                    if p.distance(walk) > 30 or footprint.distance(walk) < .8:
                        continue
                    score = p.distance(gate) + walk_score + abs(delta) * .05
                    candidates.append((score, entrance["id"], road["id"], path_id,
                                       {"x": p.x, "z": p.y, "yaw": yaw, "roadId": road["id"], "walkX": walk.x, "walkZ": walk.y}))
    if not candidates:
        raise ValueError("No safe arrival near a mapped park entrance and real ground road")
    return min(candidates, key=lambda entry: entry[:4])[-1]


def _points(nodes, source_areas, boundary):
    points, seen = [], set()
    for node in sorted(nodes, key=lambda item: item["id"]):
        tags, p = node["tags"], Point(node["point"])
        gate = tags.get("barrier") in {"gate", "entrance"} or tags.get("entrance", "no") not in {"", "no"}
        if gate and p.distance(boundary.boundary) <= 35 and tags.get("access") not in {"private", "no"}:
            kind, name = "entrance", osm_name(tags) or "复兴公园入口"
        elif boundary.buffer(.001).covers(p) and osm_name(tags) and (tags.get("historic") in {"memorial", "monument"} or tags.get("tourism") == "artwork"):
            kind, name = "monument", osm_name(tags)
        elif boundary.buffer(.001).covers(p) and osm_name(tags) and (tags.get("leisure") in {"garden", "playground"} or tags.get("tourism") in {"attraction", "viewpoint"} or tags.get("amenity") in {"fountain", "shelter"} or tags.get("place") == "square"):
            kind, name = "view", osm_name(tags)
        else:
            continue
        points.append({"id": node["id"], "name": name, "kind": kind, "x": p.x, "z": p.y, "source": "osm", "sourceId": node["id"]})
        seen.add(node["id"])
    for area in sorted(source_areas, key=lambda a: a["id"]):
        tags = area["tags"]
        if area["id"] in seen or area["id"] == PARK_ID or not osm_name(tags):
            continue
        if not (tags.get("natural") == "water" or tags.get("landuse") in {"grass", "forest"} or tags.get("leisure") in {"garden", "pitch"} or tags.get("place") == "square"):
            continue
        clipped = area["polygon"].intersection(boundary)
        if clipped.is_empty:
            continue
        p = clipped.representative_point()
        points.append({"id": area["id"], "name": osm_name(tags), "kind": "view", "x": p.x, "z": p.y, "source": "osm", "sourceId": area["id"]})
        seen.add(area["id"])
    return sorted(points, key=lambda p: p["id"])


def _landscape_kind(tags):
    if tags.get("natural") == "wood" or tags.get("landuse") == "forest":
        return "wood"
    if tags.get("leisure") == "garden" or "花坛" in osm_name(tags):
        return "garden"
    if tags.get("landuse") == "grass" or tags.get("natural") == "grassland":
        return "grass"
    return None


def _props(boundary, paths, nodes, landscapes, masks, arrival, points):
    line_paths = [(path, LineString(path["points"])) for path in paths]
    bands = unary_union([line.buffer(path["width"] / 2 + 1, quad_segs=24) for path, line in line_paths])
    reserved = [Point(arrival["walkX"], arrival["walkZ"])] + [Point(p["x"], p["z"]) for p in points]
    props, counts = [], Counter()
    prepared_boundary = prep(boundary)

    def accept(ident, kind, point, yaw, source, source_id):
        radius = RADII[kind]
        if counts[kind] >= LIMITS[kind] or not prepared_boundary.covers(point.buffer(radius + TOLERANCE)):
            return False
        if point.distance(masks["forbidden"]) < radius + TOLERANCE or point.distance(bands) < radius + TOLERANCE:
            return False
        if not masks["roads"].is_empty and point.distance(masks["roads"]) < radius + .7:
            return False
        if any(point.distance(other) < radius + 3 for other in reserved):
            return False
        if any(point.distance(Point(prop["x"], prop["z"])) < max(2.5, radius + RADII[prop["kind"]] + .3) for prop in props):
            return False
        props.append({"id": ident, "kind": kind, "x": point.x, "z": point.y, "yaw": yaw, "source": source, "sourceId": source_id})
        counts[kind] += 1
        return True

    for node in sorted(nodes, key=lambda item: item["id"]):
        kind = "tree" if node["tags"].get("natural") == "tree" else "bench" if node["tags"].get("amenity") == "bench" else None
        if kind:
            p = Point(node["point"])
            closest = min(line_paths, key=lambda item: (item[1].distance(p), item[0]["id"]))
            accept(node["id"], kind, p, _heading(closest[1], closest[1].project(p)), "osm", node["id"])
    # Sparse point sites in boundary-derived edge strips and mapped vegetation,
    # not a fabricated polygon claiming that the park is covered in OSM woodland.
    eligible = boundary.difference(boundary.buffer(-24))
    for area in landscapes:
        kind = _landscape_kind(area["tags"])
        if kind == "wood":
            eligible = eligible.union(area["polygon"].intersection(boundary))
        elif kind == "grass":
            eligible = eligible.union(area["polygon"].difference(area["polygon"].buffer(-9)).intersection(boundary))
    west, south, east, north = boundary.bounds
    for iz in range(math.floor(south / 12), math.ceil(north / 12) + 1):
        for ix in range(math.floor(west / 12), math.ceil(east / 12) + 1):
            p = Point(ix * 12 + (3 if iz % 2 else -2), iz * 12 + ((ix * 7 + iz * 3) % 5 - 2))
            if eligible.covers(p):
                accept(f"authored/{PARK_ID}/tree/{ix}/{iz}", "tree", p, ((ix * 11 + iz * 7) % 36) * math.pi / 18, "authored", PARK_ID)
    for path, line in line_paths:
        for index in range(max(0, int((line.length - 18) // 55) + 1)):
            along = 18 + index * 55
            anchor, yaw = line.interpolate(along), _heading(line, along)
            offset = path["width"] / 2 + 1 + RADII["bench"] + .5
            for side in (1, -1):
                p = Point(anchor.x + math.cos(yaw) * offset * side, anchor.y - math.sin(yaw) * offset * side)
                if accept(f"authored/{path['id']}/bench/{index}", "bench", p, yaw + math.pi / 2, "authored", PARK_ID):
                    break
    return sorted(props, key=lambda item: item["id"])


def build_fuxing_park(city, source, records, nodes, source_areas, raw_boundary=None):
    if source["sha256"] != city["meta"]["source"]["sha256"]:
        raise ValueError("Park source SHA-256 differs from current city source")
    if city["meta"]["projection"] != PROJECTION or tuple(city["meta"]["originWgs84"]) != ORIGIN:
        raise ValueError("Park and city coordinate systems differ")
    published = next((item for item in city["green"] if item["id"] == PARK_ID), None)
    if not published:
        raise ValueError("Current city lacks the verified Fuxing Park source polygon")
    boundary = _polygon(published)
    if raw_boundary is not None and (raw_boundary.hausdorff_distance(boundary) > .002 or abs(raw_boundary.area - boundary.area) > 1):
        raise ValueError("Raw park boundary does not match the current published source geometry")
    # Reuse published coordinates at shared edges; avoid sub-millimetre source
    # reprojection slivers against old city surfaces and collision masks.
    boundary_area = {**published, "triangles": triangulate_polygon(boundary, precision=None)}
    replacement = {}
    for kind in ("green", "water"):
        replacement[kind] = []
        for item in city[kind]:
            polygon = _polygon(item)
            if polygon.intersection(boundary).area <= .01:
                continue
            if polygon.difference(boundary.buffer(.002)).area > .001:
                # Water crossing the park edge remains collision-only; replacing
                # a partial green cover would erase neighbouring land.
                if kind == "green":
                    raise ValueError("Partially overlapping source green requires explicit outside preservation")
                continue
            replacement[kind].append(item["id"])
    water_records = [(item["id"], item["name"], _polygon(item)) for item in city["water"] if item["id"] in replacement["water"]]
    for area in sorted(source_areas, key=lambda item: item["id"]):
        if area["tags"].get("natural") == "water" or area["tags"].get("amenity") == "fountain":
            if any(ident == area["id"] or ident.startswith(area["id"] + ":") for ident, _, _ in water_records):
                continue
            water_records.append((area["id"], osm_name(area["tags"]) or "公园水景", area["polygon"].intersection(boundary)))
    water, occupied_water = [], Polygon()
    for ident, name, polygon in sorted(water_records):
        water.extend(_areas(polygon.intersection(boundary).difference(occupied_water), ident, name))
        occupied_water = occupied_water.union(polygon.intersection(boundary))
    masks = _local_masks(city, boundary, water)
    paths, fragments = [], Counter()
    for record in sorted(records, key=lambda item: (item["sourceId"], tuple(item["line"].coords))):
        if not is_public_ground_walkway(record["tags"]):
            continue
        if record["line"].distance(boundary) > 1:
            continue
        width, width_source = walkway_width(record["tags"])
        for line in line_parts(record["line"].intersection(masks["study"])):
            ident = record["sourceId"]
            paths.append({"id": f"{ident}:fragment{fragments[ident]}", "sourceId": ident, "name": osm_name(record["tags"]),
                          "kind": record["tags"]["highway"], "footway": record["tags"].get("footway", ""), "surface": record["tags"].get("surface", ""),
                          "width": width, "widthSource": width_source, "points": point_list(line.coords, precision=None)})
            fragments[ident] += 1
    if not paths:
        raise ValueError("No source public ground park paths were found")
    paving_shape = unary_union([LineString(path["points"]).buffer(path["width"] / 2, cap_style=2, join_style=2) for path in paths])
    paving_shape = paving_shape.difference(unary_union([masks["forbidden"], masks["roads"]])).intersection(masks["study"])
    paving = _areas(paving_shape, "park-paving", "复兴公园步道")
    points = _points(nodes, source_areas, boundary)
    arrival = choose_arrival(boundary, paths, [p for p in points if p["kind"] == "entrance"], city, masks)
    props = _props(boundary, paths, nodes, source_areas, masks, arrival, points)
    route_mask = unary_union([masks["forbidden"].buffer(.45 + TOLERANCE, quad_segs=24), masks["roads"].buffer(.6 + TOLERANCE, quad_segs=24)] +
                             [Point(p["x"], p["z"]).buffer(RADII[p["kind"]] + .45 + TOLERANCE, quad_segs=24) for p in props])
    routes = []
    for path in paths:
        if path["footway"] == "crossing":
            continue
        for index, line in enumerate(line_parts(LineString(path["points"]).difference(route_mask))):
            if line.length >= 12:
                routes.append({**path, "id": path["id"] + f":route{index}", "points": point_list(line.coords, precision=None)})
    remaining = boundary.difference(unary_union([paving_shape, masks["water"], masks["buildings"]]))
    grounds = []
    priority = {"garden": 0, "wood": 1, "grass": 2}
    landscapes = [area for area in source_areas if _landscape_kind(area["tags"])]
    for area in sorted(landscapes, key=lambda item: (priority[_landscape_kind(item["tags"])], item["id"])):
        selected = remaining.intersection(area["polygon"])
        grounds.extend(_areas(selected, "park-ground/" + area["id"], osm_name(area["tags"]), _landscape_kind(area["tags"])))
        remaining = remaining.difference(selected)
    grounds.extend(_areas(remaining, "park-ground/land", "复兴公园地表", "land"))
    focus_surface = boundary.difference(masks["forbidden"])
    focus_point = focus_surface.representative_point()
    limitations = [
        "Fuxing Park way/39961770 is already fully within the existing city bbox. No coordinates, city source geometry or previous gameplay spawn are changed.",
        "Boundary and existing pond shared edges use the verified published city coordinates (rounded to 0.001 m); this precision does not imply surveyed accuracy. New source features use the same EPSG:32651 origin and real metres.",
        "Public surface footway/path/pedestrian centreline fragments retain source way ids. Area pedestrian ways, private access, bridges, tunnels, steps and nonzero levels are excluded. No nearby path endpoints are joined artificially.",
        "All missing path widths are explicit estimates: footway 2.4 m, path 2 m, pedestrian 4 m. Paving is a dissolved buffer minus mapped water, ground buildings and motor roads; it is not measured paving width.",
        "Park grounds form a non-overlapping partition of the boundary excluding water, paving and buildings. Garden/grass/wood roles use mapped polygons; a named flowerbed tagged grass is displayed as a garden. No woodland polygon is invented where OSM lacks one.",
        "Mapped fountain outlines are schematic water features; operating state, water level and detailed basin geometry are unknown. Pond holes remain islands/ground.",
        "Every source=osm tree/bench retains its node position. source=authored trees/benches are deterministic game sites in boundary-derived strips and mapped vegetation margins, not a survey of actual tree counts, species or seats.",
        "Named gardens without polygon geometry, memorials, pavilions and the Marx-Engels statue are POI markers only. No portrait statue, entrance architecture or exact botanical arrangement is reconstructed from unsupported guesses. Unnamed gates receive the generic park entrance label; bench yaw is procedural.",
        "Arrival is only a suggested explicit-travel pair: car on an existing outside ground motor road, walker on an actual mapped path by an entrance. It is not an invented path connection or automatic teleport.",
        "Routes retain >=12 m source fragments with 0.45 m obstacle/prop clearance and 0.6 m motor-road-mask clearance, plus 0.005 m buffer tolerance. Existing building heights inside the park may be generic estimates.",
    ]
    walkway = {"schemaVersion": 1, "meta": {"citySourceSha256": source["sha256"], "projection": PROJECTION, "originWgs84": list(ORIGIN), "source": dict(source),
               "counts": {"paths": len(paths), "surfaces": len(paving), "props": len(props)}, "limitations": limitations[2:4] + limitations[6:9]},
               "paths": paths, "routes": routes, "surfaces": paving, "props": props}
    data = {"schemaVersion": 1, "meta": {"id": "fuxing-park", "name": PARK_NAME, "source": dict(source), "citySourceSha256": source["sha256"],
            "projection": PROJECTION, "originWgs84": list(ORIGIN), "areaSquareMetres": boundary.area, "limitations": limitations},
            "boundary": boundary_area, "focus": {"x": focus_point.x, "z": focus_point.y, "radius": max(430, min(500, max(boundary.bounds[2] - boundary.bounds[0], boundary.bounds[3] - boundary.bounds[1]) * 1.2))},
            "arrival": arrival, "replacedGreenIds": sorted(replacement["green"]), "replacedWaterIds": sorted(replacement["water"]),
            "grounds": grounds, "water": water, "walkways": walkway, "points": points}
    validate_park(data, city, masks)
    return data


def _validate_area(area):
    polygon = _polygon(area)
    triangles = [Polygon(triangle) for triangle in area["triangles"]]
    if not triangles or any(len(t) != 3 for t in area["triangles"]) or any(not polygon.buffer(1e-7).covers(t) for t in triangles):
        raise ValueError("Park triangles cross a boundary or hole")
    if abs(sum(t.area for t in triangles) - polygon.area) > max(1e-6, polygon.area * 1e-8) or unary_union(triangles).symmetric_difference(polygon).area > max(1e-6, polygon.area * 1e-8):
        raise ValueError("Park triangles overlap or fail to cover their source polygon")
    return polygon


def validate_park(data, city, masks=None):
    json.dumps(data, allow_nan=False)
    if data["schemaVersion"] != 1 or data["meta"]["citySourceSha256"] != city["meta"]["source"]["sha256"] or data["meta"]["source"]["sha256"] != data["meta"]["citySourceSha256"]:
        raise ValueError("Park source/schema mismatch")
    if data["meta"]["projection"] != PROJECTION or data["meta"]["originWgs84"] != city["meta"]["originWgs84"]:
        raise ValueError("Park projection/origin mismatch")
    boundary = _validate_area(data["boundary"])
    masks = masks or _local_masks(city, boundary, data["water"])
    if abs(boundary.area - data["meta"]["areaSquareMetres"]) > 1e-6:
        raise ValueError("Park area metadata mismatch")
    if not masks["rectangle"].covers(boundary):
        raise ValueError("Park lies outside the original city bounds")
    for key in ("grounds", "water", "points"):
        if len({item["id"] for item in data[key]}) != len(data[key]):
            raise ValueError("Duplicate park feature ids")
    walkway = data["walkways"]
    if walkway["meta"]["source"] != data["meta"]["source"] or walkway["meta"]["citySourceSha256"] != data["meta"]["citySourceSha256"]:
        raise ValueError("Park walkway source mismatch")
    for key in ("paths", "surfaces", "props"):
        if walkway["meta"]["counts"][key] != len(walkway[key]) or len({item["id"] for item in walkway[key]}) != len(walkway[key]):
            raise ValueError("Park walkway counts/ids mismatch")
    groups = {}
    for path in walkway["paths"]:
        line = LineString(path["points"])
        if not .8 <= path["width"] <= 12 or path["widthSource"] not in {"estimate", "osm"} or not masks["study"].buffer(1e-7).covers(line):
            raise ValueError("Invalid park path width/extent")
        groups.setdefault(path["sourceId"], []).append(line)
    source_paths = {key: unary_union(lines).buffer(1e-7) for key, lines in groups.items()}
    route_lines = []
    for route in walkway["routes"]:
        line = LineString(route["points"])
        if route["sourceId"] not in source_paths or not source_paths[route["sourceId"]].covers(line) or line.length < 12 - 1e-7:
            raise ValueError("Park route invents an unsupported connection")
        if line.distance(masks["forbidden"]) < .45 - 1e-7 or not masks["roads"].is_empty and line.distance(masks["roads"]) < .6 - 1e-7:
            raise ValueError("Unsafe park route clearance")
        route_lines.append(line)
    for collection in (data["grounds"], data["water"], walkway["surfaces"]):
        for area in collection:
            _validate_area(area)
    grounds, ponds, paving = _union(data["grounds"]), _union(data["water"]), _union(walkway["surfaces"])
    expected = boundary.difference(unary_union([paving, masks["water"], masks["buildings"]]))
    if grounds.symmetric_difference(expected).area > 1e-5 or sum(_polygon(a).area for a in data["grounds"]) - grounds.area > 1e-5:
        raise ValueError("Park ground partition overlaps or leaves gaps")
    if ponds.difference(boundary).area > 1e-6 or paving.intersection(masks["forbidden"]).area > 1e-6 or paving.intersection(masks["roads"]).area > 1e-6:
        raise ValueError("Park paving/water overlaps forbidden geometry")
    expected_paving = unary_union([LineString(path["points"]).buffer(path["width"] / 2, cap_style=2, join_style=2) for path in walkway["paths"]]).difference(unary_union([masks["forbidden"], masks["roads"]])).intersection(masks["study"])
    if paving.symmetric_difference(expected_paving).area > 1e-5:
        raise ValueError("Park paving does not match source bands")
    bands = unary_union([LineString(path["points"]).buffer(path["width"] / 2 + 1, quad_segs=24) for path in walkway["paths"]])
    arrival = data["arrival"]
    walk_point = Point(arrival["walkX"], arrival["walkZ"])
    counts = Counter()
    for index, prop in enumerate(walkway["props"]):
        if prop["kind"] not in RADII or prop["source"] not in {"osm", "authored"}:
            raise ValueError("Invalid park prop provenance")
        p, radius = Point(prop["x"], prop["z"]), RADII[prop["kind"]]
        if prop["source"] == "authored" and prop["sourceId"] != PARK_ID:
            raise ValueError("Authored park prop lost its parent source")
        if not boundary.covers(p.buffer(radius)) or p.distance(masks["forbidden"]) < radius or p.distance(bands) < radius or p.distance(walk_point) < radius + 3:
            raise ValueError("Unsafe park prop clearance")
        if not masks["roads"].is_empty and p.distance(masks["roads"]) < radius + .7:
            raise ValueError("Park prop overlaps motor road")
        if any(p.distance(Point(other["x"], other["z"])) < 2.5 for other in walkway["props"][:index]) or any(p.distance(line) < radius + .45 - 1e-7 for line in route_lines):
            raise ValueError("Park prop overlaps another prop or safe route")
        counts[prop["kind"]] += 1
    if any(counts[kind] > cap for kind, cap in LIMITS.items()) or len(walkway["props"]) > 240 or sum(len(a["triangles"]) for a in walkway["surfaces"]) > 200000:
        raise ValueError("Park resource budget exceeded")
    road = next((road for road in city["roads"] if road["id"] == arrival["roadId"]), None)
    car = Point(arrival["x"], arrival["z"])
    footprint = _car_polygon(arrival["x"], arrival["z"], arrival["yaw"])
    if road is None or road["bridge"] or road["tunnel"] or road.get("layer", 0) != 0 or car.distance(LineString(road["points"])) > .001 or boundary.covers(car) or footprint.distance(masks["forbidden"]) < .15:
        raise ValueError("Invalid park arrival car placement")
    entrances = [Point(p["x"], p["z"]) for p in data["points"] if p["kind"] == "entrance"]
    if not entrances or min(car.distance(p) for p in entrances) > 120 or min(walk_point.distance(p) for p in entrances) > 10 or walk_point.distance(boundary.boundary) > 12 or walk_point.distance(car) > 30 or walk_point.distance(masks["forbidden"]) < .4:
        raise ValueError("Unsafe park arrival entrance/walk point")
    if min(walk_point.distance(LineString(path["points"])) for path in walkway["paths"]) > .001:
        raise ValueError("Arrival walk point is not on a mapped source path")
    focus = Point(data["focus"]["x"], data["focus"]["z"])
    if not boundary.covers(focus) or masks["forbidden"].covers(focus):
        raise ValueError("Park focus is not on clear interior ground")


def read_park_source(native_input, city):
    published = next(item for item in city["green"] if item["id"] == PARK_ID)
    boundary = _polygon(published)
    study = boundary.buffer(40)
    west, south, east, north = study.bounds
    corners = [TRANSFORMER.transform(x + ORIGIN_METRES[0], z + ORIGIN_METRES[1], direction="INVERSE") for x in (west, east) for z in (south, north)]
    bbox = (min(p[0] for p in corners), min(p[1] for p in corners), max(p[0] for p in corners), max(p[1] for p in corners))
    geographic_box = box(*bbox)
    factory = osmium.geom.WKBFactory()
    records, nodes, areas, raw_boundary = [], [], [], None
    keys = ("highway", "leisure", "natural", "landuse", "amenity", "building", "barrier", "entrance", "historic", "tourism", "name", "place", "water", "waterway")
    processor = osmium.FileProcessor(native_input).with_locations("flex_mem").with_areas(osmium.filter.KeyFilter(*keys)).with_filter(osmium.filter.KeyFilter(*keys))

    def projected(geometry):
        return transform(lambda x, y, z=None: (x - ORIGIN_METRES[0], y - ORIGIN_METRES[1]), transform(TRANSFORMER.transform, geometry))

    for obj in processor:
        if obj.is_relation():
            continue
        tags = dict(obj.tags)
        if obj.is_node():
            if not obj.location.valid():
                continue
            lon, lat = obj.location.lon, obj.location.lat
            if bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]:
                point = project_point(lon, lat)
                if study.covers(Point(point)):
                    nodes.append({"id": f"node/{obj.id}", "point": point, "tags": tags})
            continue
        if obj.is_way() and not (is_public_ground_walkway(tags) or obj.id == 39961770):
            continue
        try:
            geometry = shapely.from_wkb(factory.create_multipolygon(obj) if obj.is_area() else factory.create_linestring(obj))
            # Reject in WGS84 before Python projection. The rest of Shanghai is
            # irrelevant to this local layer and need not be transformed.
            if not geometry.intersects(geographic_box):
                continue
            geometry = projected(geometry)
            if not geometry.is_valid or not geometry.intersects(study):
                continue
            if obj.is_way():
                for line in line_parts(geometry):
                    records.append({"sourceId": f"way/{obj.id}", "line": line, "tags": tags})
            else:
                ident = ("way/" if obj.from_way() else "relation/") + str(obj.orig_id())
                areas.append({"id": ident, "polygon": geometry, "tags": tags})
                if ident == PARK_ID:
                    raw_boundary = geometry
        except (ValueError, RuntimeError):
            continue
    if raw_boundary is None:
        raise ValueError("Raw source has no assembled Fuxing Park polygon")
    return records, nodes, areas, raw_boundary


def prepare_fuxing_park(input_path, source_path, city_path, output_path):
    started = time.perf_counter()
    if any(Path(output_path).resolve() == Path(path).resolve() for path in (input_path, source_path, city_path)):
        raise ValueError("Park output cannot overwrite a source/current city input")
    city = json.loads(Path(city_path).read_text(encoding="utf-8-sig"))
    native = str(input_path)
    if os.name == "nt" and not native.isascii():
        native = osmium.io.FileBuffer(Path(input_path).read_bytes(), "pbf" if str(input_path).endswith(".pbf") else "osm")
    source = source_metadata(input_path, source_path, native)
    if source["sha256"] != city["meta"]["source"]["sha256"]:
        raise ValueError("Park PBF source SHA-256 does not match current city source")
    if city["schemaVersion"] != 1 or tuple(city["meta"]["bboxWgs84"]) != BBOX or tuple(city["meta"]["originWgs84"]) != ORIGIN or city["meta"]["projection"] != PROJECTION:
        raise ValueError("Unexpected Shanghai city schema/bbox/projection/origin")
    print("Reading Fuxing Park source features within the local study bounds...", flush=True)
    records, nodes, areas, raw_boundary = read_park_source(native, city)
    print(f"Building park layer from {len(records)} local ways, {len(nodes)} nodes and {len(areas)} areas...", flush=True)
    data = build_fuxing_park(city, source, records, nodes, areas, raw_boundary)
    atomic_json(output_path, data)
    print(json.dumps({"output": str(output_path), "area": data["meta"]["areaSquareMetres"], "paths": len(data["walkways"]["paths"]), "routes": len(data["walkways"]["routes"]),
                      "pavingTriangles": sum(len(a["triangles"]) for a in data["walkways"]["surfaces"]), "grounds": len(data["grounds"]), "groundTriangles": sum(len(a["triangles"]) for a in data["grounds"]),
                      "water": len(data["water"]), "props": dict(Counter(p["kind"] for p in data["walkways"]["props"])), "propSources": dict(Counter(p["source"] for p in data["walkways"]["props"])),
                      "points": len(data["points"]), "arrival": data["arrival"], "seconds": round(time.perf_counter() - started, 3)}, ensure_ascii=True), flush=True)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--city", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        prepare_fuxing_park(args.input, args.source, args.city, args.output)
    except (ValueError, RuntimeError, OSError, KeyError, StopIteration, TypeError) as error:
        print(f"Fuxing Park preparation failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
