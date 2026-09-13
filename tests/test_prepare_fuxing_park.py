"""Offline synthetic regression checks for the optional Fuxing Park layer."""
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

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "prepare_fuxing_park.py"
sys.path.insert(0, str(SCRIPT.parent))
SOURCE = {"sha256": "a" * 64, "url": "https://example.test/park.osm", "snapshot": "2026-09-11", "attribution": "OpenStreetMap contributors", "license": "ODbL-1.0"}


def area(ident, polygon, name=""):
    return {"id": ident, "name": name, "rings": [list(polygon.exterior.coords)] + [list(ring.coords) for ring in polygon.interiors], "triangles": []}


def fixture():
    boundary = box(0, 0, 180, 160)
    city = {"schemaVersion": 1, "meta": {"source": dict(SOURCE), "projection": "EPSG:32651", "originWgs84": [121.49, 31.23], "bboxWgs84": [121.46, 31.20, 121.535, 31.26], "bounds": {"minX": -200, "maxX": 400, "minZ": -200, "maxZ": 400}}, "spawn": {"x": 0, "z": -80, "yaw": 0, "roadId": "road"}, "green": [area("way/39961770", boundary, "复兴公园"), area("grass", box(110, 50, 170, 140), "大草坪")], "water": [area("pond", Polygon([(20, 50), (70, 50), (70, 90), (20, 90)], [[(40, 65), (50, 65), (50, 75), (40, 75)]]), "荷花池")], "buildings": [{**area("building", box(95, 95, 110, 115)), "minHeight": 0}], "roads": [{"id": "road", "name": "公园外道路", "points": [[-100, -12], [300, -12]], "width": 8, "tunnel": False, "bridge": False, "layer": 0}]}
    paths = [{"sourceId": "way/10", "line": LineString([(90, -3), (90, 150)]), "tags": {"highway": "footway", "surface": "paved"}}, {"sourceId": "way/11", "line": LineString([(90, 35), (170, 35)]), "tags": {"highway": "footway"}}]
    nodes = [{"id": "node/1", "point": (90, 0), "tags": {"barrier": "gate", "name": "南门"}}, {"id": "node/2", "point": (55, 130), "tags": {"historic": "memorial", "name": "纪念物"}}, {"id": "node/3", "point": (12, 30), "tags": {"natural": "tree"}}]
    landscapes = [{"id": "grass", "polygon": box(110, 50, 170, 140), "tags": {"landuse": "grass", "name": "大草坪"}}, {"id": "garden", "polygon": box(125, 95, 155, 130), "tags": {"leisure": "garden", "name": "花园"}}]
    return city, paths, nodes, landscapes


def geometry(items):
    return unary_union([Polygon(a["rings"][0], a["rings"][1:]) for a in items])


class FuxingParkTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pipeline = None
        if SCRIPT.exists():
            spec = importlib.util.spec_from_file_location("prepare_fuxing_park", SCRIPT)
            cls.pipeline = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(cls.pipeline)

    def setUp(self):
        self.assertIsNotNone(self.pipeline, "Optional Fuxing Park exporter has not been implemented")

    def build(self):
        city, paths, nodes, landscapes = fixture()
        return self.pipeline.build_fuxing_park(city, SOURCE, paths, nodes, landscapes)

    def test_partition_covers_only_source_ground_preserves_pond_hole_and_subtracts_paths(self):
        city, _, _, _ = fixture()
        data = self.build()
        boundary = Polygon(data["boundary"]["rings"][0])
        grounds, water, paving = geometry(data["grounds"]), geometry(data["water"]), geometry(data["walkways"]["surfaces"])
        buildings = geometry(city["buildings"])
        self.assertLess(grounds.intersection(water).area, 1e-7)
        self.assertLess(grounds.intersection(paving).area, 1e-7)
        self.assertLess(grounds.intersection(buildings).area, 1e-7)
        self.assertLess(grounds.union(water).union(paving).union(buildings).intersection(boundary).symmetric_difference(boundary).area, 1e-6)
        self.assertTrue(grounds.covers(Point(45, 70)), "Pond island remains ground")
        self.assertAlmostEqual(sum(Polygon(t).area for a in data["grounds"] for t in a["triangles"]), grounds.area, places=6)
        self.assertEqual(set(data["replacedGreenIds"]), {"way/39961770", "grass"})
        self.assertEqual(data["replacedWaterIds"], ["pond"])
        self.assertEqual({a["kind"] for a in data["grounds"]}, {"land", "grass", "garden"})

    def test_paths_keep_real_gaps_exclude_private_bridges_steps_and_clear_obstacles(self):
        city, paths, nodes, landscapes = fixture()
        for ident, tags in [("private", {"access": "private"}), ("bridge", {"bridge": "yes"}), ("steps", {"highway": "steps"})]:
            paths.append({"sourceId": "way/" + ident, "line": LineString([(10, 10), (10, 40)]), "tags": {"highway": "footway", **tags}})
        paths.append({"sourceId": "way/gap", "line": LineString([(5, 105), (35, 105)]), "tags": {"highway": "path"}})
        paths.append({"sourceId": "way/gap", "line": LineString([(55, 105), (80, 105)]), "tags": {"highway": "path"}})
        paths.append({"sourceId": "way/wet", "line": LineString([(5, 60), (85, 60)]), "tags": {"highway": "footway"}})
        data = self.pipeline.build_fuxing_park(city, SOURCE, paths, nodes, landscapes)
        exported = data["walkways"]["paths"]
        self.assertFalse(any(path["sourceId"] in {"way/private", "way/bridge", "way/steps"} for path in exported))
        gap = [path for path in exported if path["sourceId"] == "way/gap"]
        self.assertEqual(len(gap), 2)
        self.assertFalse(any(LineString(path["points"]).covers(Point(45, 105)) for path in gap))
        for route in data["walkways"]["routes"]:
            self.assertGreaterEqual(LineString(route["points"]).distance(geometry(data["water"])), .45 - 1e-7)
        self.assertEqual(len({path["id"] for path in exported}), len(exported))

    def test_props_are_stable_truthfully_labelled_and_leave_walking_bands_clear(self):
        city, paths, nodes, landscapes = fixture()
        data = self.pipeline.build_fuxing_park(city, SOURCE, paths, nodes, landscapes)
        again = self.pipeline.build_fuxing_park(city, SOURCE, list(reversed(paths)), list(reversed(nodes)), list(reversed(landscapes)))
        self.assertEqual(data, again)
        props = data["walkways"]["props"]
        self.assertGreater(len(props), 5)
        self.assertTrue(any(prop["source"] == "osm" and prop["sourceId"] == "node/3" for prop in props))
        self.assertTrue(any(prop["source"] == "authored" and prop["kind"] == "bench" for prop in props))
        self.assertLessEqual(sum(prop["kind"] == "tree" for prop in props), 180)
        self.assertLessEqual(sum(prop["kind"] == "bench" for prop in props), 45)
        for prop in props:
            p = Point(prop["x"], prop["z"])
            radius = .7 if prop["kind"] == "tree" else 1.2
            self.assertTrue(math.isfinite(prop["yaw"]))
            if prop["source"] == "authored":
                self.assertEqual(prop["sourceId"], "way/39961770")
            for path in data["walkways"]["paths"]:
                self.assertGreaterEqual(p.distance(LineString(path["points"])), path["width"] / 2 + 1 + radius - .001)
            self.assertGreaterEqual(p.distance(Point(data["arrival"]["walkX"], data["arrival"]["walkZ"])), 3 + radius)
        self.assertTrue(any(point["kind"] == "monument" and point["sourceId"] == "node/2" for point in data["points"]))

    def test_arrival_uses_real_road_and_mapped_entrance_with_safe_nearby_walkpoint(self):
        data = self.build()
        arrival = data["arrival"]
        self.assertEqual(arrival["roadId"], "road")
        self.assertAlmostEqual(arrival["z"], -12)
        self.assertAlmostEqual(arrival["yaw"], math.pi / 2)
        self.assertAlmostEqual(arrival["walkX"], 90)
        self.assertLessEqual(abs(arrival["walkZ"]), 12)
        self.assertLessEqual(math.hypot(arrival["walkX"] - arrival["x"], arrival["walkZ"] - arrival["z"]), 30)
        self.assertTrue(all(math.isfinite(v) for k, v in arrival.items() if k != "roadId"))

    def test_distant_roads_or_submerged_entrance_refuse_unsafe_arrival(self):
        city, paths, nodes, landscapes = fixture()
        city["roads"][0]["points"] = [[-100, -190], [300, -190]]
        with self.assertRaisesRegex(ValueError, "arrival|entrance"):
            self.pipeline.build_fuxing_park(city, SOURCE, paths, nodes, landscapes)
        city, paths, nodes, landscapes = fixture()
        city["water"].append(area("blocked-entry", box(70, -35, 115, 20)))
        with self.assertRaisesRegex(ValueError, "arrival|entrance"):
            self.pipeline.build_fuxing_park(city, SOURCE, paths, nodes, landscapes)

    def test_candidate_validation_rejects_extra_ground_over_water_and_off_source_route(self):
        city, _, _, _ = fixture()
        data = self.build()
        bad = copy.deepcopy(data)
        bad["grounds"][0]["triangles"].append([[25, 55], [26, 55], [25, 56]])
        with self.assertRaises(ValueError):
            self.pipeline.validate_park(bad, city)
        bad = copy.deepcopy(data)
        bad["walkways"]["routes"][0]["points"] = [[90, 0], [20, 20]]
        with self.assertRaises(ValueError):
            self.pipeline.validate_park(bad, city)

    def test_metadata_and_raw_city_remain_unchanged(self):
        city, paths, nodes, landscapes = fixture()
        before = copy.deepcopy(city)
        data = self.pipeline.build_fuxing_park(city, SOURCE, paths, nodes, landscapes)
        self.assertEqual(city, before)
        self.assertEqual(data["meta"]["citySourceSha256"], SOURCE["sha256"])
        self.assertEqual(data["boundary"]["rings"][0], city["green"][0]["rings"][0])
        self.assertEqual(data["meta"]["areaSquareMetres"], 28800)

    def test_source_mismatch_preserves_existing_output(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            osm = root / "source.osm"
            osm.write_text('<osm version="0.6"></osm>', encoding="utf8")
            manifest = root / "source.json"
            manifest.write_text(json.dumps({**SOURCE, "sha256": hashlib.sha256(osm.read_bytes()).hexdigest()}), encoding="utf8")
            city_file = root / "city.json"
            city_file.write_text(json.dumps(fixture()[0]), encoding="utf8")
            output = root / "park.json"
            output.write_bytes(b"known-good-output")
            with self.assertRaisesRegex(ValueError, "SHA|source"):
                self.pipeline.prepare_fuxing_park(osm, manifest, city_file, output)
            self.assertEqual(output.read_bytes(), b"known-good-output")


if __name__ == "__main__":
    unittest.main()
