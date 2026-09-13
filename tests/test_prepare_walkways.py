"""Synthetic, offline contracts for the independent walkway exporter."""
import copy
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import sys
import tempfile
import unittest

from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "prepare_walkways.py"
sys.path.insert(0, str(SCRIPT.parent))
SHA = "98d64de9dbd32a130178add4c7ecac1114526b30dfaf2c99dd6e2b6081ebd0db"
SOURCE = {"sha256": SHA, "url": "https://example.test/fixture.osm", "snapshot": "2026-09-11", "license": "ODbL-1.0", "attribution": "OpenStreetMap contributors"}


def area(ident, polygon, name=""):
    return {"id": ident, "name": name, "rings": [list(polygon.exterior.coords)] + [list(ring.coords) for ring in polygon.interiors], "triangles": []}


def city():
    return {"schemaVersion": 1, "meta": {"projection": "EPSG:32651", "originWgs84": [121.49, 31.23], "bboxWgs84": [121.46, 31.20, 121.535, 31.26], "bounds": {"minX": -200, "minZ": -200, "maxX": 500, "maxZ": 500}, "source": dict(SOURCE)}, "spawn": {"x": 0, "z": 0, "yaw": 0, "roadId": "road"}, "water": [area("river", box(100, -200, 180, 500), "黄浦江")], "buildings": [], "roads": []}


def record(ident="way/10", points=None, **tags):
    return {"sourceId": ident, "line": LineString(points or [(0, 0), (0, 100)]), "tags": {"highway": "footway", **tags}}


def polygons(data):
    return unary_union([Polygon(item["rings"][0], item["rings"][1:]) for item in data["surfaces"]])


class WalkwayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pipeline = None
        if SCRIPT.exists():
            spec = importlib.util.spec_from_file_location("prepare_walkways", SCRIPT)
            cls.pipeline = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(cls.pipeline)

    def setUp(self):
        self.assertIsNotNone(self.pipeline, "Independent walkway exporter has not been implemented")

    def test_ground_public_filter_excludes_elevated_private_and_area_ways(self):
        for extra in [{"area": "yes"}, {"indoor": "yes"}, {"bridge": "yes"}, {"bridge": "viaduct"}, {"tunnel": "building_passage"}, {"layer": "1"}, {"level": "-1"}, {"level": "0;1"}, {"access": "private"}, {"access": "no"}, {"foot": "private"}, {"foot": "no"}, {"construction": "yes"}, {"highway": "steps"}, {"highway": "construction"}, {"highway": "cycleway"}]:
            with self.subTest(extra=extra):
                self.assertFalse(self.pipeline.is_public_ground_walkway({"highway": "footway", **extra}))
        for kind in ["footway", "path", "pedestrian"]:
            self.assertTrue(self.pipeline.is_public_ground_walkway({"highway": kind, "bridge": "no", "tunnel": "no", "layer": "0", "foot": "yes"}))

    def test_width_uses_path_specific_defaults_and_valid_osm_metres_only(self):
        for kind, expected in [("footway", 2.4), ("path", 2.0), ("pedestrian", 4.0)]:
            for invalid in [None, "bad", "NaN", "0.7", "13", "-3"]:
                self.assertEqual(self.pipeline.walkway_width({"highway": kind, "width": invalid, "lanes": "5"}), (expected, "estimate"))
        for width, expected in [("0.8", 0.8), ("12 m", 12), ("10 ft", 3.048)]:
            actual, provenance = self.pipeline.walkway_width({"highway": "footway", "width": width})
            self.assertAlmostEqual(actual, expected)
            self.assertEqual(provenance, "osm")

    def test_study_clip_preserves_disconnected_fragments_and_source_tags(self):
        source_city = city()
        # A hole in the river buffer leaves a separated accepted portion only
        # when the source line actually returns into the study bounds.
        records = [record(points=[(0, 0), (600, 0), (600, 40), (0, 40)], footway="sidewalk", surface="paving_stones")]
        data = self.pipeline.build_walkways(records, [], source_city, SOURCE, reserved_stops=[])
        self.assertEqual(len(data["paths"]), 2)
        self.assertEqual(len({path["id"] for path in data["paths"]}), 2)
        for path in data["paths"]:
            self.assertEqual(path["sourceId"], "way/10")
            self.assertEqual(path["footway"], "sidewalk")
            self.assertEqual(path["surface"], "paving_stones")
            self.assertLess(LineString(path["points"]).length, 501)
        self.assertFalse(any(LineString(path["points"]).distance(Point(500, 20)) < 10 for path in data["paths"]))

    def test_paving_is_union_without_duplicate_faces_or_filled_obstacle_holes(self):
        source_city = city()
        source_city["buildings"] = [{**area("building", box(-0.4, 30, 0.4, 33)), "minHeight": 0}]
        source_city["roads"] = [{"id": "motor", "points": [[-40, 60], [40, 60]], "width": 8, "tunnel": False, "bridge": True}]
        data = self.pipeline.build_walkways([record(width="12"), record("way/11", width="12")], [], source_city, SOURCE, reserved_stops=[])
        surface = polygons(data)
        triangles = [Polygon(triangle) for item in data["surfaces"] for triangle in item["triangles"]]
        self.assertGreater(surface.area, 900)
        self.assertFalse(surface.covers(Point(0, 31)))
        self.assertFalse(surface.covers(Point(0, 60)))
        self.assertTrue(surface.covers(Point(0, 50)))
        self.assertAlmostEqual(sum(triangle.area for triangle in triangles), surface.area, places=6)
        self.assertLess(unary_union(triangles).symmetric_difference(surface).area, 1e-6)
        self.assertTrue(any(len(item["rings"]) > 1 for item in data["surfaces"]))

    def test_reentering_city_bbox_keeps_fragment_ids_unique(self):
        data = self.pipeline.build_walkways([record(points=[(0, 0), (0, 30)]), record(points=[(0, 60), (0, 100)])], [], city(), SOURCE, reserved_stops=[])
        self.assertEqual(len(data["paths"]), 2)
        self.assertEqual(len({path["id"] for path in data["paths"]}), 2)
        self.assertFalse(any(LineString(path["points"]).covers(Point(0, 45)) for path in data["paths"]))

    def test_routes_split_at_roads_water_and_low_buildings_with_clearance(self):
        source_city = city()
        source_city["buildings"] = [{**area("low", box(-1, 30, 1, 35)), "minHeight": 0}, {**area("raised", box(-1, 5, 1, 10)), "minHeight": 4}]
        source_city["roads"] = [{"id": "motor", "points": [[-30, 60], [30, 60]], "width": 8, "tunnel": False, "bridge": True}, {"id": "tunnel", "points": [[-30, 15], [30, 15]], "width": 8, "tunnel": True, "bridge": False}]
        data = self.pipeline.build_walkways([record()], [], source_city, SOURCE, reserved_stops=[])
        self.assertEqual(len(data["routes"]), 3)
        for route in data["routes"]:
            line = LineString(route["points"])
            self.assertGreaterEqual(line.length, 12)
            self.assertGreaterEqual(line.distance(box(-1, 30, 1, 35)), 0.6 - 1e-7)
            self.assertGreaterEqual(line.distance(LineString([(-30, 60), (30, 60)])), 4.8 - 1e-7)
            self.assertLess(line.difference(LineString([(0, 0), (0, 100)])).length, 1e-7)
        self.assertTrue(any(LineString(route["points"]).covers(Point(0, 8)) for route in data["routes"]))

    def test_crossings_have_paving_but_no_people_routes(self):
        data = self.pipeline.build_walkways([record(footway="crossing")], [], city(), SOURCE, reserved_stops=[])
        self.assertTrue(data["paths"])
        self.assertTrue(data["surfaces"])
        self.assertEqual(data["routes"], [])

    def test_props_are_deterministic_labelled_and_clear_of_every_band_and_stop(self):
        records = [record("way/909084827", [(0, -100), (0, 350)]), record("way/11", [(6, -100), (6, 350)])]
        nodes = [{"sourceId": "node/1", "kind": "tree", "x": -5, "z": 5}, {"sourceId": "node/2", "kind": "bench", "x": 0, "z": 40}, {"sourceId": "node/3", "kind": "tree", "x": 130, "z": 0}]
        first = self.pipeline.build_walkways(records, nodes, city(), SOURCE, reserved_stops=[(0, 100)])
        second = self.pipeline.build_walkways(list(reversed(records)), list(reversed(nodes)), city(), SOURCE, reserved_stops=[(0, 100)])
        self.assertEqual(first, second)
        props = first["props"]
        self.assertTrue(any(prop["source"] == "authored" and prop["kind"] == "tree" for prop in props))
        self.assertTrue(any(prop["source"] == "authored" and prop["kind"] == "bench" for prop in props))
        self.assertTrue(any(prop["sourceId"] == "node/1" and prop["source"] == "osm" for prop in props))
        self.assertFalse(any(prop["sourceId"] in {"node/2", "node/3"} for prop in props))
        self.assertLessEqual(sum(prop["kind"] == "tree" for prop in props), 160)
        self.assertLessEqual(sum(prop["kind"] == "bench" for prop in props), 80)
        for index, prop in enumerate(props):
            point = Point(prop["x"], prop["z"])
            radius = 0.6 if prop["kind"] == "tree" else 1.2
            self.assertTrue(math.isfinite(prop["yaw"]))
            self.assertGreaterEqual(point.distance(Point(0, 100)), 7 + radius - 1e-7)
            for path in first["paths"]:
                self.assertGreaterEqual(point.distance(LineString(path["points"])), path["width"] / 2 + 0.6 + radius - 1e-7)
            for other in props[:index]:
                self.assertGreaterEqual(point.distance(Point(other["x"], other["z"])), 2.5)
            for route in first["routes"]:
                self.assertGreaterEqual(point.distance(LineString(route["points"])), radius + 0.6 - 1e-7)
            if prop["source"] == "authored":
                self.assertEqual(prop["sourceId"], "way/909084827")

    def test_unknown_source_disables_authored_sites_until_game_reservations_are_reverified(self):
        source = {**SOURCE, "sha256": "a" * 64}
        source_city = city()
        source_city["meta"]["source"] = source
        data = self.pipeline.build_walkways([record("way/909084827")], [], source_city, source)
        self.assertEqual(data["props"], [])
        self.assertTrue(any("reservation" in entry.lower() for entry in data["meta"]["limitations"]))

    def test_validation_rejects_unsafe_candidate_and_invented_route_join(self):
        source_city = city()
        data = self.pipeline.build_walkways([record(points=[(0, 0), (0, 100)])], [], source_city, SOURCE, reserved_stops=[])
        bad = copy.deepcopy(data)
        bad["surfaces"][0]["triangles"].append([[120, 0], [121, 0], [120, 1]])
        with self.assertRaises(ValueError):
            self.pipeline.validate_walkways(bad, source_city)
        bad = copy.deepcopy(data)
        # Dry ground alone is insufficient: paving must come from a source band.
        bad["surfaces"] = [{"id": "fabricated", "name": "", "rings": [[[30, 10], [31, 10], [30, 11], [30, 10]]], "triangles": [[[30, 10], [31, 10], [30, 11]]]}]
        bad["meta"]["counts"]["surfaces"] = 1
        with self.assertRaises(ValueError):
            self.pipeline.validate_walkways(bad, source_city)
        bad = copy.deepcopy(data)
        bad["routes"][0]["points"] = [[0, 0], [30, 0], [0, 100]]
        with self.assertRaises(ValueError):
            self.pipeline.validate_walkways(bad, source_city)

    def fixture(self, folder):
        osm = folder / "fixture.osm"
        osm.write_text('<osm version="0.6"><node id="1" lat="31.2300" lon="121.4900"/><node id="2" lat="31.2310" lon="121.4900"/><way id="7"><nd ref="1"/><nd ref="2"/><tag k="highway" v="footway"/><tag k="surface" v="paving_stones"/></way></osm>', encoding="utf-8")
        source = {**SOURCE, "sha256": hashlib.sha256(osm.read_bytes()).hexdigest()}
        manifest = folder / "source.json"
        manifest.write_text(json.dumps(source), encoding="utf-8")
        source_city = city()
        source_city["meta"]["source"] = source
        city_file = folder / "city.json"
        city_file.write_text(json.dumps(source_city), encoding="utf-8")
        return osm, manifest, city_file

    def test_actual_osm_cli_pipeline_keeps_source_geometry_and_atomic_output(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            osm, manifest, city_file = self.fixture(root)
            output = root / "walkways.json"
            result = self.pipeline.prepare_walkways(osm, manifest, city_file, output)
            self.assertEqual(json.loads(output.read_text(encoding="utf-8")), result)
            self.assertEqual(result["paths"][0]["sourceId"], "way/7")
            self.assertEqual(result["paths"][0]["points"][0], [0.0, 0.0])
            self.assertGreater(result["paths"][0]["points"][-1][1], 110)
            self.assertEqual(result["meta"]["counts"]["paths"], 1)
            self.assertEqual(list(root.glob("walkways.json.*.tmp")), [])

    def test_source_mismatch_and_missing_river_preserve_previous_output(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            osm, manifest, city_file = self.fixture(root)
            output = root / "walkways.json"
            output.write_bytes(b"previous-good-output")
            source_city = json.loads(city_file.read_text(encoding="utf-8"))
            source_city["meta"]["source"]["sha256"] = "b" * 64
            city_file.write_text(json.dumps(source_city), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "[Ss]ource|SHA"):
                self.pipeline.prepare_walkways(osm, manifest, city_file, output)
            self.assertEqual(output.read_bytes(), b"previous-good-output")
            source_city["meta"]["source"] = json.loads(manifest.read_text(encoding="utf-8"))
            source_city["water"][0]["name"] = "Unverified water"
            city_file.write_text(json.dumps(source_city), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Huangpu"):
                self.pipeline.prepare_walkways(osm, manifest, city_file, output)
            self.assertEqual(output.read_bytes(), b"previous-good-output")


if __name__ == "__main__":
    unittest.main()
