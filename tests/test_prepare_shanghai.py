"""GIS contract tests; all geometry below is synthetic, never shipped city data."""
import hashlib
import http.server
import importlib.util
import json
import math
from pathlib import Path
import tempfile
import threading
import unittest

from shapely.geometry import Point, Polygon, box
from shapely.ops import unary_union

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "prepare_shanghai.py"


class ShanghaiPreparationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pipeline = None
        if SCRIPT.exists():
            spec = importlib.util.spec_from_file_location("prepare_shanghai", SCRIPT)
            cls.pipeline = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(cls.pipeline)

    def setUp(self):
        self.assertIsNotNone(self.pipeline, "Shanghai GIS pipeline has not been implemented")

    def test_projection_origin_and_east_north_are_real_metres(self):
        self.assertEqual(self.pipeline.project_point(121.49, 31.23), (0.0, 0.0))
        east = self.pipeline.project_point(121.50, 31.23)
        north = self.pipeline.project_point(121.49, 31.24)
        self.assertTrue(950 < east[0] < 955)
        self.assertTrue(1107 < north[1] < 1112)
        self.assertLess(abs(north[0]), 20)

    def test_explicit_metric_and_feet_heights_keep_osm_provenance(self):
        for text, expected in [("128 m", 128), ("100 ft", 30.48), ("6' 2\"", 1.8796)]:
            value = self.pipeline.building_height({"height": text, "building:levels": "80"})
            self.assertAlmostEqual(value["height"], expected, places=3)
            self.assertEqual(value["heightSource"], "osm_height")

    def test_invalid_heights_fall_back_to_levels_then_fixed_type(self):
        value = self.pipeline.building_height({"height": "unknown", "building:levels": "8", "building:min_level": "2"})
        self.assertEqual(value, {"height": 24.0, "minHeight": 6.0, "heightSource": "levels_estimate"})
        value = self.pipeline.building_height({"building": "garage", "height": "-3"})
        self.assertTrue(2 <= value["height"] <= 5)
        self.assertEqual(value["heightSource"], "type_estimate")

    def test_missing_roof_below_min_height_cannot_invert_a_building(self):
        value = self.pipeline.building_height({"building": "yes", "min_height": "30"})
        self.assertGreater(value["height"], value["minHeight"])
        self.assertEqual(value["heightSource"], "type_estimate")

    def test_water_triangulation_preserves_holes_and_concave_edges(self):
        polygon = Polygon([(0, 0), (10, 0), (10, 10), (6, 10), (6, 6), (0, 6)], [[(1, 1), (3, 1), (3, 3), (1, 3)]])
        triangles = self.pipeline.triangulate_polygon(polygon)
        self.assertTrue(triangles)
        self.assertTrue(all(len(triangle) == 3 for triangle in triangles))
        result = unary_union([Polygon(triangle) for triangle in triangles])
        self.assertLess(result.symmetric_difference(polygon).area, 0.00001)
        self.assertFalse(result.covers(Point(2, 2)))

    def test_land_covers_rectangle_without_water_green_overlap_and_preserves_islands(self):
        self.assertTrue(hasattr(self.pipeline, "build_land_areas"), "City ground must exclude rendered water and green footprints")
        bounds = {"minX": 0, "maxX": 20, "minZ": 0, "maxZ": 20}
        water = [{"rings": [[[2, 2], [10, 2], [10, 10], [2, 10], [2, 2]],
                            [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]]}]
        green = [{"rings": [[[12, 12], [18, 12], [18, 18], [12, 18], [12, 12]],
                            [[14, 14], [16, 14], [16, 16], [14, 16], [14, 14]]]},
                 {"rings": [[[8, 2], [15.777, 2], [15.777, 10.888], [8, 6], [8, 2]]]}]
        land = self.pipeline.build_land_areas(bounds, water, green)
        surface = unary_union([Polygon(triangle) for area in land for triangle in area["triangles"]])
        excluded = unary_union([Polygon(area["rings"][0], area["rings"][1:]) for area in water + green])
        self.assertLess(surface.intersection(excluded).area, 0.00001)
        self.assertLess(surface.union(excluded).symmetric_difference(box(0, 0, 20, 20)).area, 0.00001)
        self.assertTrue(surface.covers(Point(5, 5)), "Water island must remain ground")
        self.assertTrue(surface.covers(Point(15, 15)), "Green-area hole must remain ground")

    def test_building_parts_remove_only_overlapping_parent_footprint(self):
        parent = {"id": "way/1", "polygon": box(0, 0, 10, 10), "tags": {"building": "yes"}}
        part = {"id": "way/2", "polygon": box(0, 0, 6, 10), "tags": {"building:part": "yes"}}
        selected, removed = self.pipeline.select_building_parts([parent, part])
        self.assertEqual(removed, 1)
        parents = [entry["polygon"] for entry in selected if entry["id"].startswith("way/1")]
        parts = [entry["polygon"] for entry in selected if entry["id"].startswith("way/2")]
        self.assertAlmostEqual(sum(p.area for p in parents), 40)
        self.assertAlmostEqual(sum(p.area for p in parts), 60)
        self.assertLess(unary_union(parents).intersection(unary_union(parts)).area, 0.00001)

    def test_spawn_uses_clear_road_and_preserves_road_heading(self):
        roads = [
            {"id": "bridge", "points": [[0, -10], [0, 10]], "bridge": True, "tunnel": False, "width": 8},
            {"id": "tunnel", "points": [[1, -10], [1, 10]], "bridge": False, "tunnel": True, "width": 8},
            {"id": "safe", "points": [[5, -40], [5, 40]], "bridge": False, "tunnel": False, "width": 8},
        ]
        buildings = [box(3, -4, 7, 4)]
        water = [box(3, 10, 7, 30)]
        spawn = self.pipeline.choose_spawn(roads, buildings, water, target=(0, 0))
        self.assertEqual(spawn["roadId"], "safe")
        self.assertEqual(spawn["x"], 5)
        self.assertLess(abs(spawn["yaw"]), 0.0001)
        point = Point(spawn["x"], spawn["z"])
        self.assertGreater(point.distance(buildings[0]), 2)
        self.assertGreater(point.distance(water[0]), 2)

    def test_spawn_fails_clearly_when_no_safe_road_exists(self):
        roads = [{"id": "wet", "points": [[0, 0], [10, 0]], "bridge": False, "tunnel": False, "width": 8}]
        with self.assertRaisesRegex(ValueError, "safe.*road|road.*safe"):
            self.pipeline.choose_spawn(roads, [], [box(-5, -5, 15, 5)], target=(0, 0))

    def test_bund_reference_uses_the_osm_road_on_the_correct_river_bank(self):
        self.assertTrue(hasattr(self.pipeline, "choose_bund_reference"), "Spawn reference must be anchored to actual OSM Bund geometry")
        roads = [{"name": "中山东一路", "points": [[-200, -100], [-200, 1500]]},
                 {"name": "滨江大道", "points": [[170, -100], [170, 1500]]}]
        target, reason = self.pipeline.choose_bund_reference(roads, [])
        self.assertEqual(target[0], -200)
        self.assertIn("OSM", reason)

    def test_full_osm_relation_pipeline_clips_and_keeps_grade_tags(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            osm = base / "fixture.osm"
            osm.write_text(OSM_FIXTURE, encoding="utf-8")
            source = base / "source.json"
            source.write_text(json.dumps({"url": "https://example.test/synthetic.osm", "sha256": hashlib.sha256(osm.read_bytes()).hexdigest(), "downloadedAt": "2026-01-01T00:00:00Z", "license": "ODbL-1.0", "attribution": "Synthetic test fixture"}), encoding="utf-8-sig")
            output = base / "city.json"
            data = self.pipeline.prepare_city(osm, source, output)
            self.assertEqual(json.loads(output.read_text(encoding="utf-8")), data)
            self.assertEqual(data["schemaVersion"], 1)
            self.assertTrue(data["land"])
            self.assertEqual(data["meta"]["projection"], "EPSG:32651")
            self.assertEqual(data["meta"]["counts"]["water"], 1)
            river = data["water"][0]
            self.assertEqual(river["name"], "黄浦江")
            self.assertEqual(len(river["rings"]), 2)
            self.assertTrue(river["triangles"])
            self.assertEqual(data["spawn"]["roadId"], "way/30")
            grades = {r["id"]: r for r in data["roads"]}
            self.assertTrue(grades["way/31"]["bridge"])
            self.assertEqual(grades["way/31"]["layer"], 1)
            self.assertTrue(grades["way/32"]["tunnel"])
            self.assertEqual(grades["way/32"]["layer"], -1)
            self.assertFalse(any(r["id"] == "way/33" for r in data["roads"]))
            self.assertTrue(any(l["name"] == "外滩" for l in data["landmarks"]))
            self.assertFalse(any("派出所" in l["name"] for l in data["landmarks"]))
            self.assertFalse(any(p.name.endswith(".tmp") for p in base.iterdir()))

    def test_source_hash_mismatch_cannot_publish_output(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            osm = base / "fixture.osm"
            osm.write_text(OSM_FIXTURE, encoding="utf-8")
            source = base / "source.json"
            source.write_text(json.dumps({"sha256": "0" * 64}), encoding="utf-8")
            output = base / "city.json"
            output.write_text("original", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "SHA-256|sha256"):
                self.pipeline.prepare_city(osm, source, output)
            self.assertEqual(output.read_text(), "original")

    def test_download_records_verified_hashes_and_preserves_existing_file_on_failure(self):
        download_script = SCRIPT.with_name("download_shanghai.py")
        self.assertTrue(download_script.exists(), "Verified source downloader has not been implemented")
        spec = importlib.util.spec_from_file_location("download_shanghai", download_script)
        downloader = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(downloader)
        payload = b"Synthetic download fixture, not OSM city data."
        checksum = hashlib.md5(payload).hexdigest()

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                body = (checksum + "  fixture.osm.pbf\n").encode() if self.path.endswith(".md5") else payload
                self.send_response(200)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as directory:
                output, source = Path(directory) / "source.pbf", Path(directory) / "source.json"
                url = f"http://127.0.0.1:{server.server_port}/fixture.osm.pbf"
                downloader.download_file(url, output, source)
                self.assertEqual(output.read_bytes(), payload)
                metadata = json.loads(source.read_text(encoding="utf-8"))
                self.assertEqual(metadata["sha256"], hashlib.sha256(payload).hexdigest())
                self.assertTrue(metadata["checksumVerified"])
                with self.assertRaises(FileExistsError):
                    downloader.download_file(url, output, source)
                checksum = "0" * 32
                with self.assertRaisesRegex(ValueError, "MD5|checksum"):
                    downloader.download_file(url, output, source, overwrite=True)
                self.assertEqual(output.read_bytes(), payload)
                self.assertEqual(json.loads(source.read_text(encoding="utf-8")), metadata)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


OSM_FIXTURE = '''<?xml version="1.0" encoding="utf-8"?>
<osm version="0.6" generator="synthetic-test">
 <node id="1" lon="121.500" lat="31.230"/><node id="2" lon="121.510" lat="31.230"/>
 <node id="3" lon="121.510" lat="31.240"/><node id="4" lon="121.500" lat="31.240"/>
 <node id="5" lon="121.502" lat="31.232"/><node id="6" lon="121.504" lat="31.232"/>
 <node id="7" lon="121.504" lat="31.234"/><node id="8" lon="121.502" lat="31.234"/>
 <node id="9" lon="121.490" lat="31.225"/><node id="10" lon="121.490" lat="31.245"/>
 <node id="11" lon="121.495" lat="31.225"/><node id="12" lon="121.515" lat="31.245"/>
 <node id="13" lon="121.495" lat="31.224"/><node id="14" lon="121.515" lat="31.244"/>
 <node id="15" lon="121.480" lat="31.225"/><node id="16" lon="121.480" lat="31.245"/>
 <node id="19" lon="121.480" lat="31.235"><tag k="name" v="外滩派出所"/><tag k="name:en" v="Bund"/><tag k="amenity" v="police"/></node>
 <node id="20" lon="121.490" lat="31.235"><tag k="name" v="外滩"/><tag k="tourism" v="attraction"/></node>
 <way id="20"><nd ref="1"/><nd ref="2"/><nd ref="3"/></way>
 <way id="21"><nd ref="3"/><nd ref="4"/><nd ref="1"/></way>
 <way id="22"><nd ref="5"/><nd ref="6"/><nd ref="7"/><nd ref="8"/><nd ref="5"/></way>
 <way id="30"><nd ref="9"/><nd ref="10"/><tag k="highway" v="primary"/><tag k="name" v="中山东一路"/></way>
 <way id="31"><nd ref="11"/><nd ref="12"/><tag k="highway" v="primary_link"/><tag k="bridge" v="yes"/><tag k="layer" v="1"/></way>
 <way id="32"><nd ref="13"/><nd ref="14"/><tag k="highway" v="secondary"/><tag k="tunnel" v="yes"/><tag k="layer" v="-1"/></way>
 <way id="33"><nd ref="15"/><nd ref="16"/><tag k="highway" v="footway"/></way>
 <relation id="100"><member type="way" ref="20" role="outer"/><member type="way" ref="21" role="outer"/><member type="way" ref="22" role="inner"/><tag k="type" v="multipolygon"/><tag k="natural" v="water"/><tag k="water" v="river"/><tag k="name" v="黄浦江"/></relation>
</osm>'''


if __name__ == "__main__":
    unittest.main()
