"""Offline smoke checks for the project's GIS Python environment."""

import argparse
import importlib
import importlib.metadata
import json
import math
from pathlib import Path
import sys


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--expected-python', required=True)
    args = parser.parse_args()
    if sys.version_info[:2] != (3, 13):
        raise RuntimeError(f'Expected Python 3.13, got {sys.version}')
    if not Path(sys.executable).samefile(Path(args.expected_python)):
        raise RuntimeError(f'Unexpected Python executable: {sys.executable}')
    if sys.prefix == sys.base_prefix:
        raise RuntimeError('Run this check with the project .venv Python.')

    modules = {
        'numpy': 'numpy',
        'Pillow': 'PIL',
        'requests': 'requests',
        'shapely': 'shapely',
        'pyproj': 'pyproj',
        'rasterio': 'rasterio',
        'osmium': 'osmium',
        'overturemaps': 'overturemaps',
        'matplotlib': 'matplotlib',
    }
    versions = {}
    for distribution, module in modules.items():
        importlib.import_module(module)
        versions[distribution] = importlib.metadata.version(distribution)

    import numpy as np
    from PIL import Image
    from pyproj import Transformer
    from rasterio.io import MemoryFile
    from rasterio.transform import from_origin
    from shapely.geometry import Point

    # A coordinate calculation and in-memory raster exercise compiled GIS libraries.
    x, y = Transformer.from_crs('EPSG:4326', 'EPSG:3857', always_xy=True).transform(121.49, 31.24)
    if not all(math.isfinite(value) for value in (x, y)):
        raise RuntimeError('Coordinate projection returned a non-finite value.')
    if Point(0, 0).buffer(1).area <= 3:
        raise RuntimeError('Shapely geometry operation failed.')
    pixels = np.arange(4, dtype=np.uint8).reshape((2, 2))
    with MemoryFile() as memory:
        with memory.open(driver='GTiff', height=2, width=2, count=1, dtype='uint8',
                         crs='EPSG:3857', transform=from_origin(10, 10, 1, 1)) as dataset:
            dataset.write(pixels, 1)
        with memory.open() as dataset:
            if not np.array_equal(dataset.read(1), pixels):
                raise RuntimeError('Raster round-trip failed.')
    if Image.fromarray(pixels).size != (2, 2):
        raise RuntimeError('Pillow / NumPy check failed.')

    print(json.dumps({'python': sys.version.split()[0], 'executable': sys.executable,
                      'packages': versions, 'gis_smoke': 'passed'}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
