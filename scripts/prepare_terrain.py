#!/usr/bin/env python3
"""Reproducible low Shanghai relief from public Copernicus GLO-30 DSM.

The source includes rooftops and vegetation. A morphological opening removes
compact surface spikes; conservative edge blending preserves every established
street, building, water edge, landmark, park and walking fixture. The result is
an adapted landscape surface, NOT a surveyed bare-earth DTM or street elevation.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import time

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling
import requests
import shapely
from shapely.geometry import Polygon, LineString, Point, box
from shapely.ops import unary_union
from shapely.strtree import STRtree
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
TILE = 'Copernicus_DSM_COG_10_N31_00_E121_00_DEM'
URL = f'https://copernicus-dem-30m.s3.amazonaws.com/{TILE}/{TILE}.tif'
PINNED_SHA256 = 'c8b1ab03039848d4a6e8d219a96eff25ea1de9eca92b56d563a60b2da815ac9c'
NOTICE = ('produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and '
          '© Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS '
          'by the European Union and ESA; all rights reserved')
LICENSE_URL = 'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM'
MAX_DELTA = 1.5
MESH_STEP = 12.


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + '.part')
    temporary.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf-8')
    temporary.replace(path)


def acquire_tile(raw, offline=False):
    raw.mkdir(parents=True, exist_ok=True)
    tif = raw / (TILE + '.tif')
    manifest = raw / (TILE + '.source.json')
    if not tif.exists():
        if offline:
            raise ValueError('Missing cached Copernicus tile; run without --offline once')
        part = tif.with_suffix('.part')
        try:
            with requests.get(URL, stream=True, timeout=(20, 90)) as response:
                response.raise_for_status()
                expected = int(response.headers.get('Content-Length', 0))
                with part.open('wb') as target:
                    for chunk in response.iter_content(1024 * 1024):
                        target.write(chunk)
                        if target.tell() > 80_000_000:
                            raise ValueError('Unexpected DSM download size')
                if expected and part.stat().st_size != expected:
                    raise ValueError('Incomplete DSM download')
            with rasterio.open(part) as ds:
                if ds.driver != 'GTiff' or ds.crs.to_epsg() != 4326 or ds.width != 3600 or ds.height != 3600:
                    raise ValueError('Unexpected DSM tile format')
            part.replace(tif)
        finally:
            part.unlink(missing_ok=True)
    sha = digest(tif)
    if sha != PINNED_SHA256:
        raise ValueError('Copernicus tile differs from the verified Shanghai source baseline')
    if manifest.exists():
        meta = json.loads(manifest.read_text(encoding='utf-8'))
        if meta['sha256'] != sha or meta['url'] != URL:
            raise ValueError('Cached source checksum changed; baseline must not be silently replaced')
    else:
        if offline:
            raise ValueError('Missing acquisition provenance')
        meta = {'url': URL, 'sha256': sha, 'bytes': tif.stat().st_size,
                'accessedAt': datetime.now(timezone.utc).isoformat(),
                'release': 'AWS Copernicus DEM 2021', 'type': 'DSM',
                'horizontalCRS': 'EPSG:4326', 'verticalDatum': 'EGM2008',
                'nativeResolutionMetres': 30, 'attribution': NOTICE, 'licenseUrl': LICENSE_URL}
        atomic_json(manifest, meta)
    return tif, meta


def filter_surface(values):
    """Seven 30m nodes opening; remove compact roofs, then smooth a 90m window."""
    values = np.asarray(values, dtype=np.float64)
    if not np.isfinite(values).all():
        raise ValueError('DSM contains missing or nonfinite heights')
    windows = lambda a, size: sliding_window_view(np.pad(a, size // 2, mode='edge'), (size, size))
    eroded = windows(values, 7).min(axis=(-1, -2))
    opened = windows(eroded, 7).max(axis=(-1, -2))
    return windows(opened, 3).mean(axis=(-1, -2))


def adapt_relief(height, datum, distance):
    amount = min(MAX_DELTA, max(0., float(height) - datum))
    blend = min(1., max(0., distance / 30.))
    return amount * blend * blend * (3 - 2 * blend)


def polygons(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == 'Polygon':
        if geometry.area > 1e-8:
            yield geometry
    elif hasattr(geometry, 'geoms'):
        for part in geometry.geoms:
            yield from polygons(part)


def mesh_polygon(polygon, safe, height_at, datum, step=MESH_STEP):
    """Clip a regular grid to exact source rings; preserve holes and safe edges."""
    output = {'positions': [], 'indices': []}
    vertices = {}
    boundary = safe.boundary
    min_x, min_z, max_x, max_z = polygon.bounds
    for z in np.arange(math.floor(min_z / step) * step, max_z, step):
        for x in np.arange(math.floor(min_x / step) * step, max_x, step):
            clipped = polygon.intersection(box(x, z, x + step, z + step))
            # Split along the reserve boundary, so a triangle never bridges a path.
            pieces = [clipped.intersection(safe), clipped.difference(safe)]
            for piece in pieces:
                for part in polygons(piece):
                    for triangle in shapely.constrained_delaunay_triangles(part).geoms:
                        ids = []
                        for px, pz in list(triangle.exterior.coords)[:3]:
                            key = (round(px, 7), round(pz, 7))
                            index = vertices.get(key)
                            if index is None:
                                point = Point(px, pz)
                                distance = point.distance(boundary) if safe.covers(point) else 0.
                                delta = adapt_relief(height_at(px, pz), datum, distance)
                                if delta < 1e-7:
                                    delta = 0.
                                index = len(output['positions']) // 3
                                vertices[key] = index
                                output['positions'].extend([px, delta, pz])
                            ids.append(index)
                        a, b, c = [output['positions'][i * 3:i * 3 + 3] for i in ids]
                        if (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) > 0:
                            ids[1], ids[2] = ids[2], ids[1]
                        output['indices'].extend(ids)
    # DSM discontinuities can persist at an urban roof cluster. A uniform
    # downward scale per connected polygon preserves shape and zero edges while
    # making every rendered triangle safe, without inventing a new elevation.
    p = np.asarray(output['positions']).reshape(-1, 3)
    tri = p[np.asarray(output['indices']).reshape(-1, 3)]
    normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    slope = np.divide(np.hypot(normal[:, 0], normal[:, 2]), np.abs(normal[:, 1]),
                      out=np.zeros(len(tri)), where=np.abs(normal[:, 1]) > 1e-9)
    scale = min(1., .074 / max(float(slope.max()), 1e-10))
    p[:, 1] *= scale
    output['positions'] = p.ravel().tolist()
    output['verticalScale'] = scale
    return output


def validate_mesh(mesh, polygon, safe):
    positions = np.asarray(mesh['positions'], dtype=float).reshape(-1, 3)
    indices = np.asarray(mesh['indices'], dtype=int).reshape(-1, 3)
    if not np.isfinite(positions).all() or np.min(positions[:, 1]) < 0 or np.max(positions[:, 1]) > MAX_DELTA + 1e-6:
        raise ValueError('Terrain height budget or coordinates invalid')
    if np.min(indices) < 0 or np.max(indices) >= len(positions):
        raise ValueError('Terrain index invalid')
    area = 0.
    tolerance = polygon.buffer(1e-6)
    safe_tolerance = safe.buffer(1e-6)
    for points in positions[indices]:
        tri = Polygon(points[:, [0, 2]])
        area += tri.area
        if not tolerance.covers(tri):
            raise ValueError('Terrain triangle escapes source rings or fills a hole')
        if points[:, 1].max() > 1e-6 and not safe_tolerance.covers(tri):
            raise ValueError('Raised terrain overlaps a protected corridor')
        ab, ac = points[1] - points[0], points[2] - points[0]
        normal = np.cross(ab, ac)
        if abs(normal[1]) > 1e-9 and np.hypot(normal[0], normal[2]) / abs(normal[1]) > .095:
            raise ValueError('Terrain slope exceeds gentle ground limit')
    if abs(area - polygon.area) > max(.002, polygon.area * 1e-7):
        raise ValueError('Terrain triangle area differs from replaced footprint')


def sample_dsm(tif, city):
    bounds = city['meta']['bounds']
    step = 30.
    x0 = math.floor((bounds['minX'] - 240) / step) * step
    z0 = math.floor((bounds['minZ'] - 240) / step) * step
    columns = math.ceil((bounds['maxX'] + 240 - x0) / step) + 1
    rows = math.ceil((bounds['maxZ'] + 240 - z0) / step) + 1
    transformer = Transformer.from_crs('EPSG:4326', 'EPSG:32651', always_xy=True)
    origin_x, origin_z = transformer.transform(*city['meta']['originWgs84'])
    transform = from_origin(origin_x + x0 - step / 2, origin_z + z0 + (rows - 1) * step + step / 2, step, step)
    values = np.full((rows, columns), np.nan, dtype=np.float32)
    with rasterio.open(tif) as ds:
        reproject(rasterio.band(ds, 1), values, src_transform=ds.transform, src_crs=ds.crs,
                  dst_transform=transform, dst_crs='EPSG:32651', resampling=Resampling.bilinear,
                  dst_nodata=np.nan)
    values = values[::-1]
    filtered = filter_surface(values)

    def at(x, z):
        i = min(columns - 2, max(0, math.floor((x - x0) / step)))
        j = min(rows - 2, max(0, math.floor((z - z0) / step)))
        u = min(1., max(0., (x - x0) / step - i))
        v = min(1., max(0., (z - z0) / step - j))
        return float(filtered[j, i] * (1 - u) * (1 - v) + filtered[j, i + 1] * u * (1 - v) +
                     filtered[j + 1, i] * (1 - u) * v + filtered[j + 1, i + 1] * u * v)
    return at, {'x0': x0, 'z0': z0, 'step': step, 'columns': columns, 'rows': rows,
                'rawRangeMetres': [float(values.min()), float(values.max())],
                'filteredRangeMetres': [float(filtered.min()), float(filtered.max())]}


def city_geometry(city, walkways):
    from prepare_walkways import EXPLORATION_RESERVATIONS, RESERVATION_SOURCE_SHA
    if city['meta']['source']['sha256'] != RESERVATION_SOURCE_SHA:
        raise ValueError('Reverify original exploration reserves before changing city snapshot')
    poly = lambda row: shapely.make_valid(Polygon(row['rings'][0], row['rings'][1:]))
    water = unary_union([poly(area) for area in city['water']])
    park = next(poly(area) for area in city['green'] if area['id'] == 'way/39961770')
    reserved = [water.buffer(8), park.buffer(12)]
    reserved.extend(LineString(road['points']).buffer(road['width'] + 3, cap_style=1, join_style=1)
                    for road in city['roads'] if len(road['points']) > 1 and not road['tunnel'])
    reserved.extend(poly(building).buffer(4) for building in city['buildings'])
    reserved.extend(Point(p['x'], p['z']).buffer(100) for p in city['landmarks'])
    reserved.extend(Point(p).buffer(8) for p in EXPLORATION_RESERVATIONS)
    if walkways:
        if walkways['meta']['citySourceSha256'] != city['meta']['source']['sha256']:
            raise ValueError('Walking layer source differs from terrain source')
        reserved.extend(LineString(path['points']).buffer(path['width'] / 2 + 5)
                        for path in walkways['paths'] + walkways['routes'] if len(path['points']) > 1)
        reserved.extend(Point(p['x'], p['z']).buffer(7) for p in walkways['props'])
    # Query reserves per connected green polygon. A city-wide union of 17,000
    # roads/buildings needlessly consumes memory and can exhaust Windows commit.
    reserve_tree = STRtree(reserved)
    rows = [row for row in city['green'] if poly(row).area >= 5000 and not poly(row).intersects(park.buffer(.1))]
    # Preserve the exact original footprint but cut all source water out of the
    # replacement surface; large park polygons can encompass separate ponds.
    footprint = unary_union([poly(row) for row in rows]).difference(water)
    def safe_for(polygon):
        candidates = [reserved[int(index)] for index in reserve_tree.query(polygon, predicate='intersects')]
        return polygon.difference(unary_union(candidates)) if candidates else polygon
    return rows, footprint, safe_for


def split_tiles(mesh):
    tiles = {}
    points = np.asarray(mesh['positions']).reshape(-1, 3)
    for indices in np.asarray(mesh['indices']).reshape(-1, 3):
        triangle = points[indices]
        x, z = triangle[:, [0, 2]].mean(axis=0)
        key = f'{math.floor(x / 512)}:{math.floor(z / 512)}'
        tile, mapping = tiles.setdefault(key, ({'id': key, 'positions': [], 'indices': []}, {}))
        for vertex_id in indices:
            index = mapping.get(int(vertex_id))
            if index is None:
                index = len(tile['positions']) // 3
                mapping[int(vertex_id)] = index
                tile['positions'].extend(map(float, points[vertex_id]))
            tile['indices'].append(index)
    output = []
    for tile, _ in tiles.values():
        p = np.asarray(tile['positions']).reshape(-1, 3)
        tile['bounds'] = [float(p[:, 0].min()), float(p[:, 2].min()), float(p[:, 0].max()), float(p[:, 2].max())]
        output.append(tile)
    return sorted(output, key=lambda tile: tile['id'])


def prepare(tif, source, city, walkways):
    height_at, grid = sample_dsm(tif, city)
    rows, footprint, safe_for = city_geometry(city, walkways)
    # Establish the removed local display datum from interior source green
    # samples, not a Shanghai-wide guessed physical ground elevation.
    probes = [poly.representative_point() for poly in polygons(footprint)]
    datum = float(np.median([height_at(point.x, point.y) for point in probes]))
    print(f'DSM prepared: removed local display datum {datum:.3f} m; meshing {len(rows)} source areas', flush=True)
    whole = {'positions': [], 'indices': []}
    adaptations = []
    for index, polygon in enumerate(polygons(footprint)):
        local_safe = safe_for(polygon)
        mesh = mesh_polygon(polygon, local_safe, height_at, datum)
        validate_mesh(mesh, polygon, local_safe)
        adaptations.append({'polygon': index, 'areaSquareMetres': polygon.area, 'downwardScale': mesh['verticalScale']})
        offset = len(whole['positions']) // 3
        whole['positions'].extend(mesh['positions'])
        whole['indices'].extend(i + offset for i in mesh['indices'])
        if index % 20 == 0:
            print(f'Validated terrain polygon {index + 1}; {len(whole["indices"]) // 3} triangles', flush=True)
    tiles = split_tiles(whole)
    p = np.asarray(whole['positions']).reshape(-1, 3)
    raised = 0.
    for tri in p[np.asarray(whole['indices']).reshape(-1, 3)]:
        if tri[:, 1].max() > .001:
            raised += Polygon(tri[:, [0, 2]]).area
    stats = {'tiles': len(tiles), 'triangles': len(whole['indices']) // 3,
             'vertices': sum(len(tile['positions']) // 3 for tile in tiles),
             'maxDelta': float(p[:, 1].max()), 'areaSquareMetres': footprint.area,
             'raisedAreaSquareMetres': raised}
    if stats['triangles'] > 120000 or stats['tiles'] > 196:
        raise ValueError('Terrain exceeds runtime budget')
    output = {'schemaVersion': 1,
              'meta': {'id': 'shanghai-terrain', 'citySourceSha256': city['meta']['source']['sha256'],
                       'projection': city['meta']['projection'], 'originWgs84': city['meta']['originWgs84'],
                       'source': source,
                       'method': {'nativeResolutionMetres': 30, 'meshStepMetres': MESH_STEP,
                                  'datumMetres': datum, 'maxAddedHeight': MAX_DELTA,
                                  'filter': '7 x 7 native-metre nodes opening; 3 x 3 mean; no vertical exaggeration; 30m smooth edge blend',
                                  'maximumTriangleGrade': .074,
                                  'downwardScaling': 'Each connected green polygon is only reduced until every mesh triangle grade is at most .074',
                                  'reserves': ['all source roads including their width/miter envelope', 'all buildings plus 4m',
                                               'water plus 8m', 'existing landmarks plus 100m', 'Fuxing Park plus 12m',
                                               'existing walking paths/routes plus 5m and props plus 7m', 'original exploration positions plus 8m']},
                       'limitations': ['Filtered DSM includes residual roofs and vegetation; it is not a surveyed bare-earth DTM.',
                                       'Local datum removal, protected flat corridors and a 1.5m height cap adapt the source to the established game plane.',
                                       'Street, bridge, water, building and existing Fuxing Park elevations remain unchanged.',
                                       'No invented Shanghai mountains or synthetic sine-wave hills are added.']},
              'replacedGreen': [{'id': row['id'], 'rings': row['rings']} for row in rows],
              'tiles': tiles, 'stats': stats}
    samples = sorted(range(len(p)), key=lambda i: p[i, 1], reverse=True)
    observations = []
    for i in samples:
        x, delta, z = map(float, p[i])
        if delta <= .01:
            break
        if all(math.hypot(x - old['x'], z - old['z']) >= 250 for old in observations):
            observations.append({'x': x, 'z': z, 'delta': delta, 'filteredDsmMetres': height_at(x, z)})
        if len(observations) == 12:
            break
    return output, {'grid': grid, 'observations': observations, 'adaptations': adaptations, 'stats': stats, 'source': source,
                    'method': output['meta']['method']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--download-only', action='store_true')
    parser.add_argument('--raw-dir', type=Path, default=ROOT / 'data/raw/terrain')
    args = parser.parse_args()
    tif, source = acquire_tile(args.raw_dir, args.offline)
    print(json.dumps({'sourceSha256': source['sha256'], 'bytes': source['bytes']}), flush=True)
    if args.download_only:
        return
    started = time.perf_counter()
    city_path = ROOT / 'public/city/shanghai.json'
    walkways_path = ROOT / 'public/city/walkways.json'
    city = json.loads(city_path.read_text(encoding='utf-8'))
    walkways = json.loads(walkways_path.read_text(encoding='utf-8')) if walkways_path.exists() else None
    output, report = prepare(tif, source, city, walkways)
    atomic_json(ROOT / 'public/city/terrain-relief.json', output)
    report['inputs'] = {'public/city/shanghai.json': digest(city_path),
                        **({'public/city/walkways.json': digest(walkways_path)} if walkways else {})}
    report['outputSha256'] = digest(ROOT / 'public/city/terrain-relief.json')
    report['outputBytes'] = (ROOT / 'public/city/terrain-relief.json').stat().st_size
    report['seconds'] = round(time.perf_counter() - started, 3)
    atomic_json(ROOT / 'data/terrain/provenance.json', report)
    print(json.dumps({'stats': output['stats'], 'bytes': report['outputBytes'], 'seconds': report['seconds']}), flush=True)


if __name__ == '__main__':
    main()
