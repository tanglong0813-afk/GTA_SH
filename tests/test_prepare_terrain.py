import sys
import unittest
from pathlib import Path

import numpy as np
from shapely.geometry import Polygon, box

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from prepare_terrain import filter_surface, adapt_relief, mesh_polygon, validate_mesh


class TerrainPreparationTests(unittest.TestCase):
    def test_dsm_filter_removes_roof_spike_without_creating_a_hill(self):
        values = np.full((21, 21), 5., dtype=np.float32)
        values[9:12, 9:12] = 105.
        filtered = filter_surface(values)
        self.assertLess(float(filtered.max()), 5.001)
        self.assertGreaterEqual(float(filtered.min()), 4.999)

    def test_flat_dsm_stays_flat_and_input_is_not_mutated(self):
        values = np.full((9, 9), 4.5)
        before = values.copy()
        self.assertTrue(np.array_equal(filter_surface(values), before))
        self.assertTrue(np.array_equal(values, before))
        self.assertEqual(adapt_relief(4.5, 4.5, 30.), 0.)

    def test_low_terrain_respects_reserve_edges_and_height_budget(self):
        self.assertEqual(adapt_relief(8., 4., 0.), 0.)
        self.assertLess(adapt_relief(8., 4., .5), .002)
        self.assertLessEqual(adapt_relief(50., 4., 100.), 1.5)
        self.assertGreater(adapt_relief(5., 4., 100.), .9)

    def test_meshing_preserves_holes_and_places_zero_height_at_reserved_edges(self):
        polygon = Polygon([(0, 0), (60, 0), (60, 60), (0, 60)],
                          [[(20, 20), (40, 20), (40, 40), (20, 40)]])
        safe = polygon.difference(box(-1, -1, 10, 61))
        mesh = mesh_polygon(polygon, safe, lambda x, z: 6., 5., step=6.)
        validate_mesh(mesh, polygon, safe)
        area = 0.
        positions = np.asarray(mesh['positions']).reshape(-1, 3)
        for a, b, c in np.asarray(mesh['indices']).reshape(-1, 3):
            triangle = Polygon(positions[[a, b, c]][:, [0, 2]])
            area += triangle.area
            self.assertTrue(polygon.buffer(1e-7).covers(triangle))
        self.assertAlmostEqual(area, polygon.area, places=5)
        self.assertTrue(all(y == 0 for x, y, z in positions if x <= 10.))
        self.assertGreater(max(positions[:, 1]), 0.)

    def test_validation_rejects_moved_vertices_or_slope_spikes(self):
        polygon = box(0, 0, 30, 30)
        mesh = mesh_polygon(polygon, polygon, lambda x, z: 5., 4., step=6.)
        mesh['positions'][1] = 99.
        with self.assertRaises(ValueError):
            validate_mesh(mesh, polygon, polygon)

    def test_steep_dsm_is_only_reduced_to_the_walkable_grade(self):
        polygon = box(0, 0, 180, 180)
        mesh = mesh_polygon(polygon, polygon, lambda x, z: 3 + max(0, x - 60) * .5, 3., step=6.)
        validate_mesh(mesh, polygon, polygon)
        self.assertLess(mesh['verticalScale'], 1.)
        self.assertGreater(mesh['verticalScale'], 0.)


if __name__ == '__main__':
    unittest.main()
