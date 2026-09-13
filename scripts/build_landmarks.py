"""Build four original, reference-based Shanghai landmark reconstructions.

Blender invocation:
  blender --background --factory-startup --python-exit-code 1 \
    --python scripts/build_landmarks.py -- --output-dir public/landmarks

Dependency-free geometry checks (no Blender required):
  python scripts/build_landmarks.py --self-check

Only published total heights are treated as factual dimensions. All other
dimensions and positions below are authored reconstruction estimates, not a
survey, photogrammetry, an official architectural model, or external assets.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from landmark_builder_helpers import Geometry, TAU, add, circle, inspect_glb, lerp, mul, rectangle, strip_on_rings


MATERIALS = {
    "silver": {"color": (0.57, 0.63, 0.66, 1), "metallic": 0.64, "roughness": 0.31},
    "warm-silver": {"color": (0.53, 0.49, 0.39, 1), "metallic": 0.47, "roughness": 0.38},
    "glass": {"color": (0.055, 0.145, 0.205, 1), "metallic": 0.46, "roughness": 0.25},
    "light-glass": {"color": (0.14, 0.27, 0.32, 1), "metallic": 0.40, "roughness": 0.29},
    "dark-glass": {"color": (0.023, 0.048, 0.073, 1), "metallic": 0.32, "roughness": 0.28},
    "pearl-magenta": {"color": (0.56, 0.07, 0.23, 1), "metallic": 0.30, "roughness": 0.36},
    "pearl-pink": {"color": (0.69, 0.23, 0.34, 1), "metallic": 0.34, "roughness": 0.36},
    "concrete": {"color": (0.51, 0.52, 0.50, 1), "metallic": 0.06, "roughness": 0.76},
}

COMMON_LIMITATIONS = [
    "Original procedural reference reconstruction, not a surveyed or photogrammetric building model.",
    "Total height follows the cited source; other dimensions, levels, facade panels and structural details are reconstruction estimates.",
    "Opaque artistic PBR glass; no photographic textures, interiors, logos, downloaded models or copied third-party geometry.",
    "Ground-centred local metres only; geographic placement and replacement footprint IDs are maintained separately.",
]


def pearl_band(t):
    if 0.31 < t < 0.39 or 0.58 < t < 0.64:
        return "dark-glass"
    if 0.47 < t < 0.53:
        return "silver"
    return "pearl-magenta" if int(t * 20) % 3 else "pearl-pink"


def build_oriental_pearl():
    g = Geometry()
    g.loft("concrete", [circle(37.5, 0), circle(37.5, 2.2)])
    g.loft("silver", [circle(20, 2.2), circle(18, 5)])
    for index in range(3):
        angle = TAU * index / 3 + math.pi / 2
        ux, uy = math.cos(angle), math.sin(angle)
        # Three independent straight columns remain visible between the spheres.
        g.tube("silver", (13.4 * ux, 13.4 * uy, 2.2), (13.4 * ux, 13.4 * uy, 302), 3.55, sides=16)
        # Three diagonal legs meet the lower sphere's underside.
        g.tube("concrete", (32.4 * ux, 32.4 * uy, 5), (12.6 * ux, 12.6 * uy, 74), 4.25, 3.4, sides=16)
        g.tube("silver", (32.4 * ux, 32.4 * uy, 5), (12.6 * ux, 12.6 * uy, 74), 3.8, 3.05, sides=16)
        for z in (35, 62, 142, 178, 214, 307):
            if z < 302:
                g.tube("dark-glass", (13.4 * ux, 13.4 * uy, z), (13.4 * ux, 13.4 * uy, z + 1.0), 3.59, sides=16)
    g.tube("dark-glass", (0, 0, 5), (0, 0, 320), 5.0, sides=24)
    for center, radius in [(97, 25.2), (272, 20.4), (347, 7.5)]:
        g.sphere(center, radius, pearl_band, segments=48, latitude_steps=28 if radius > 10 else 20)
        for latitude in (-0.35, 0.0, 0.35):
            z = center + radius * latitude
            g.torus("silver", z, radius * math.sqrt(1 - latitude * latitude), 0.24 if radius > 10 else 0.16)
        # Meridian seams visibly follow real curved sphere geometry.
        for index in range(12 if radius > 10 else 8):
            angle = TAU * index / (12 if radius > 10 else 8)
            for j in range(12):
                points = []
                for step in (j, j + 1):
                    lat = -1.42 + 2.84 * step / 12
                    radial = (radius + 0.06) * math.cos(lat)
                    points.append((radial * math.cos(angle), radial * math.sin(angle), center + (radius + 0.06) * math.sin(lat)))
                g.tube("silver", points[0], points[1], 0.12, sides=4)
    g.tube("silver", (0, 0, 290), (0, 0, 336), 5.25, 4.0, sides=24)
    g.tube("silver", (0, 0, 354), (0, 0, 392), 3.7, 2.65, sides=24)
    for z in (311, 322, 332, 361, 368, 375, 383):
        radius = 5.35 - max(0, z - 290) * 0.028
        g.torus("dark-glass", z, max(2.9, radius), 0.3, major_steps=32)
    g.tube("dark-glass", (0, 0, 392), (0, 0, 405), 2.65, 2.0, sides=20)
    g.tube("silver", (0, 0, 405), (0, 0, 454), 1.5, 0.76, sides=16)
    g.tube("silver", (0, 0, 454), (0, 0, 468), 0.76, 0, sides=12)
    for z in (406, 416, 428, 440):
        g.torus("pearl-magenta", z, 1.42 - (z - 406) * 0.013, 0.12, major_steps=24)
    return g, {
        "id": "oriental-pearl", "file": "oriental-pearl.glb", "referenceHeight": 468,
        "features": ["three main vertical supports", "three diagonal ground braces", "three spherical volumes", "curved magenta/glass/silver sphere bands", "468m needle tip"],
        "referenceParameters": {"sphereCentersMeters": [97, 272, 347], "sphereDiametersMeters": [50.4, 40.8, 15], "dimensionStatus": "estimated except total height"},
        "sources": ["https://english.shanghai.gov.cn/en-ScenicSpots/20231205/19a5f5184eca45728fd57a4d4c8efc61.html"],
        "limitations": COMMON_LIMITATIONS + ["Ancillary small spheres, entrance buildings and structural connections are simplified or omitted."],
    }


def tower_ring(z, offset=0, count_per_corner=16):
    """Rounded triangle = a smaller equilateral triangle plus a circular offset."""
    t = z / 632
    radius = 47.0 * (1 - 0.57 * t) + offset
    rotation = math.radians(120) * t
    rounding = radius * 0.29
    corner_radius = radius - rounding
    points = []
    for corner in range(3):
        center_angle = math.pi / 2 + TAU * corner / 3
        cx, cy = corner_radius * math.cos(center_angle), corner_radius * math.sin(center_angle)
        for step in range(count_per_corner):
            # Three 120-degree arcs joined by tangent straight sides.
            angle = center_angle - math.pi / 3 + (2 * math.pi / 3) * step / (count_per_corner - 1)
            x, y = cx + rounding * math.cos(angle), cy + rounding * math.sin(angle)
            points.append((x * math.cos(rotation) - y * math.sin(rotation), x * math.sin(rotation) + y * math.cos(rotation), z))
    return points


def build_shanghai_tower():
    g = Geometry()
    levels = [632 * index / 80 for index in range(81)]
    for index, (z0, z1) in enumerate(zip(levels, levels[1:])):
        lower, upper = tower_ring(z0), tower_ring(z1)
        material = "light-glass" if index % 9 in (0, 1) else "glass"
        g.loft(material, [lower, upper], caps=index in (0, 79), smooth=True)
        # Thin silver seam ribbons follow the same progressive twist.
        for seam in range(0, len(lower), 4):
            previous, following = (seam - 1) % len(lower), (seam + 1) % len(lower)
            low_outer, high_outer = tower_ring(z0, 0.16), tower_ring(z1, 0.16)
            g.quad("silver", lerp(low_outer[seam], low_outer[previous], 0.075), lerp(low_outer[seam], low_outer[following], 0.075), lerp(high_outer[seam], high_outer[following], 0.075), lerp(high_outer[seam], high_outer[previous], 0.075))
    for floor in range(1, 149):
        z = floor * 4.18
        g.loft("silver", [tower_ring(z, 0.12), tower_ring(z + 0.20, 0.12)], caps=False)
    # A restrained opaque crown, with no extra height above the cited roofline.
    for z in (622, 626, 630.8):
        g.loft("silver", [tower_ring(z, 0.15), tower_ring(min(632, z + 0.7), 0.15)], caps=False)
    g.loft("dark-glass", [tower_ring(631.7), tower_ring(632)], caps=True)
    return g, {
        "id": "shanghai-tower", "file": "shanghai-tower.glb", "referenceHeight": 632,
        "features": ["tapering rounded triangular plan", "progressively twisted glass skin", "silver vertical seams", "horizontal floor rings", "632m crown"],
        "referenceParameters": {"totalTwistDegrees": 120, "twistStatus": "Gensler published design parameter; simplified linear distribution in this reconstruction", "cornerRoundingFraction": 0.29, "facadeFloorRingSpacingMeters": 4.18, "dimensionStatus": "estimated except total height and published total twist"},
        "sources": ["https://www.gensler.com/projects/shanghai-tower", "https://www.gensler.com/uploads/document/242/file/Shanghai_Tower_Facade_Design_Process_11_10_2011.pdf"],
        "limitations": COMMON_LIMITATIONS + ["Twist, taper, atrium divisions and individual floor locations are simplified reconstruction parameters; no interior double-skin cavity."],
    }


JINMAO_TIERS = [
    (0, 12, 31.4, 31.4), (12, 153, 29.8, 29.1), (153, 193, 29.1, 28.5),
    (193, 225, 27.8, 27.3), (225, 251, 26.0, 25.5), (251, 274, 24.0, 23.6),
    (274, 294, 22.0, 21.6), (294, 312, 20.0, 19.6), (312, 329, 18.0, 17.6),
    (329, 344, 15.8, 15.4), (344, 357, 13.7, 13.3), (357, 369, 11.7, 11.2),
    (369, 380, 9.5, 9.0), (380, 390, 7.4, 6.8), (390, 399, 5.2, 4.4),
]


def jinmao_ring(radius, z):
    return circle(radius, z, sides=8, rotation=math.pi / 8)


def build_jin_mao():
    g = Geometry()
    for index, (bottom, top, base_radius, top_radius) in enumerate(JINMAO_TIERS):
        lower, upper = jinmao_ring(base_radius, bottom), jinmao_ring(top_radius, top)
        g.loft("dark-glass" if index > 9 else "glass", [lower, upper])
        strip_on_rings(g, "warm-silver", lower, upper, widths=0.50 if index < 9 else 0.36, divisions=4 if index < 9 else 2)
        # Each roof extends beyond its upper shaft to give the pagoda silhouette.
        if index > 1:
            g.loft("warm-silver", [jinmao_ring(top_radius + 0.8, top - 1.4), jinmao_ring(top_radius + 0.8, top)], caps=True)
        z = bottom + 3.8
        while z < top - 0.6:
            t = (z - bottom) / (top - bottom)
            radius = base_radius + (top_radius - base_radius) * t
            g.loft("silver", [jinmao_ring(radius + 0.12, z), jinmao_ring(radius + 0.12, z + 0.24)], caps=False)
            z += 3.8
        # Eight projecting corner posts articulate the octagonal shaft.
        for a, b in zip(lower, upper):
            g.tube("warm-silver", a, b, 0.37 if index < 10 else 0.25, sides=6)
    g.loft("silver", [jinmao_ring(4.5, 399), jinmao_ring(2.25, 407)])
    g.tube("silver", (0, 0, 407), (0, 0, 416), 1.3, 0.7, sides=8)
    g.tube("silver", (0, 0, 416), (0, 0, 420.5), 0.7, 0, sides=8)
    return g, {
        "id": "jin-mao", "file": "jin-mao.glb", "referenceHeight": 420.5,
        "features": ["octagonal shaft", "successive pagoda setbacks", "tiered metallic crown and spire", "blue glass with warm silver vertical frame", "420.5m spire tip"],
        "referenceParameters": {"publishedFloors": 88, "facadeRingSpacingMeters": 3.8, "dimensionStatus": "estimated except total height and published floor count"},
        "sources": ["https://www.skyscrapercenter.com/building/jin-mao-tower/189", "https://www.som.com/projects/jin-mao-tower/"],
        "limitations": COMMON_LIMITATIONS + ["Tier elevations and facade rings do not reproduce all 88 individual occupied floors or the exact hotel atrium."],
    }


SWFC_SECTIONS = [(0, 29.0, 29.0), (160, 28.4, 22.3), (310, 26.9, 15.3), (418, 25.0, 10.0)]


def swfc_dims(z):
    for first, second in zip(SWFC_SECTIONS, SWFC_SECTIONS[1:]):
        if z <= second[0]:
            t = (z - first[0]) / (second[0] - first[0])
            return (first[1] + (second[1] - first[1]) * t, first[2] + (second[2] - first[2]) * t)
    t = (z - 418) / 74
    return (25 - t, 10 - t)


def swfc_pier_ring(z, side):
    half_width, half_depth = swfc_dims(z)
    inner = 11 + (18.2 - 11) * (z - 418) / 54
    left, right = (inner, half_width) if side > 0 else (-half_width, -inner)
    return [(left, -half_depth, z), (right, -half_depth, z), (right, half_depth, z), (left, half_depth, z)]


def build_world_financial_center():
    g = Geometry()
    for first, second in zip(SWFC_SECTIONS, SWFC_SECTIONS[1:]):
        lower, upper = rectangle(first[1], first[2], first[0]), rectangle(second[1], second[2], second[0])
        g.loft("light-glass", [lower, upper])
        strip_on_rings(g, "silver", lower, upper, widths=0.24, divisions=10)
        for a, b in zip(lower, upper):
            # Tapered rods have tilted end caps. Inset the ground endpoint so
            # their circular section cannot project below the local ground.
            g.tube("silver", lerp(a, b, 0.001) if a[2] == 0 else a, b, 0.37, sides=6)
    for floor in range(1, 100):
        z = floor * 4.18
        if z + 0.2 >= 418:
            continue
        w0, d0 = swfc_dims(z)
        w1, d1 = swfc_dims(z + 0.18)
        g.loft("silver", [rectangle(w0 + 0.08, d0 + 0.08, z), rectangle(w1 + 0.08, d1 + 0.08, z + 0.18)], caps=False)
    # The aperture is absent geometry, bounded by two disconnected solid piers.
    for side in (-1, 1):
        lower, upper = swfc_pier_ring(418, side), swfc_pier_ring(472, side)
        g.loft("glass", [lower, upper])
        strip_on_rings(g, "silver", lower, upper, widths=0.32, divisions=2)
        for z in range(422, 472, 4):
            g.loft("silver", [swfc_pier_ring(z, side), swfc_pier_ring(z + 0.22, side)], caps=False)
        for y_side in (-1, 1):
            w0, d0 = swfc_dims(418)
            w1, d1 = swfc_dims(472)
            # Silver inward-facing reveal frames the hole without filling it.
            g.tube("silver", (side * 11, y_side * d0, 418), (side * 18.2, y_side * d1, 472), 0.62, sides=6)
            g.tube("silver", (side * w0, y_side * d0, 418), (side * w1, y_side * d1, 472), 0.40, sides=6)
    bottom_width, bottom_depth = swfc_dims(472)
    top_width, top_depth = swfc_dims(492)
    g.loft("light-glass", [rectangle(bottom_width, bottom_depth, 472), rectangle(top_width, top_depth, 492)])
    strip_on_rings(g, "silver", rectangle(bottom_width, bottom_depth, 472), rectangle(top_width, top_depth, 492), widths=0.27, divisions=9)
    for z in (476, 480, 484, 488, 491.6):
        w, d = swfc_dims(z)
        w2, d2 = swfc_dims(min(492, z + 0.3))
        g.loft("silver", [rectangle(w + 0.10, d + 0.10, z), rectangle(w2 + 0.10, d2 + 0.10, min(492, z + 0.3))], caps=False)
    for z, aperture_width in [(418, 11), (472, 18.2)]:
        _, depth = swfc_dims(z)
        for side in (-1, 1):
            g.tube("silver", (-aperture_width, side * depth, z), (aperture_width, side * depth, z), 0.62, sides=6)
    # Sparse large facade diagonals stay strictly below the aperture.
    for y_side in (-1, 1):
        for start, end in [(12, 208), (208, 414)]:
            for slope in (-1, 1):
                for part in range(10):
                    points = []
                    for step in (part, part + 1):
                        t = step / 10
                        z = start + (end - start) * t
                        w, depth = swfc_dims(z)
                        points.append((slope * (2 * t - 1) * (w - 0.3), y_side * (depth + 0.17), z))
                    g.tube("silver", points[0], points[1], 0.17, sides=4)
    return g, {
        "id": "world-financial-center", "file": "world-financial-center.glb", "referenceHeight": 492,
        "features": ["tapering rectangular slab", "genuinely open trapezoidal aperture", "two solid side piers and top bridge", "silver facade floor/mullion grid and sparse diagonal braces", "492m flat crown"],
        "referenceParameters": {"apertureBottomMeters": 418, "apertureTopMeters": 472, "apertureBottomWidthMeters": 22, "apertureTopWidthMeters": 36.4, "dimensionStatus": "estimated except total height"},
        "sources": ["https://swfc-shanghai.com/about_intro.php?l=en"],
        "limitations": COMMON_LIMITATIONS + ["Aperture elevations, trapezoid dimensions, taper and facade braces are authored reference estimates."],
    }


BUILDERS = [build_oriental_pearl, build_shanghai_tower, build_jin_mao, build_world_financial_center]


def check_geometry(geometry, metadata):
    stats = geometry.validate(metadata["referenceHeight"])
    if metadata["id"] == "world-financial-center":
        for x, z in [(0, 422), (0, 445), (0, 468), (-9, 440), (9, 440)]:
            if geometry.ray_hits((x, -100, z), (0, 1, 0)):
                raise ValueError(f"SWFC aperture unexpectedly occluded at x={x}, z={z}")
        if not geometry.ray_hits((0, -100, 485), (0, 1, 0)):
            raise ValueError("SWFC top bridge is missing")
        if not geometry.ray_hits((22, -100, 440), (0, 1, 0)):
            raise ValueError("SWFC side pier is missing")
    print(f"GEOMETRY {metadata['id']}: {stats['triangles']} triangles, {stats['materials']} material groups, top={stats['max'][2]:.3f}m", flush=True)
    return stats


def export_blender(geometry, metadata, output_dir):
    import bpy

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.materials):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)
    for key, buffer in sorted(geometry.buffers.items()):
        definition = MATERIALS[key]
        material = bpy.data.materials.new(f"{metadata['id']}-{key}")
        material.use_nodes = True
        material.diffuse_color = definition["color"]
        shader = material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = definition["color"]
        shader.inputs["Metallic"].default_value = definition["metallic"]
        shader.inputs["Roughness"].default_value = definition["roughness"]
        shader.inputs["Alpha"].default_value = 1
        mesh = bpy.data.meshes.new(f"{metadata['id']}-{key}-geometry")
        mesh.from_pydata(buffer["vertices"], [], buffer["faces"])
        mesh.materials.append(material)
        mesh.update()
        for polygon, smooth in zip(mesh.polygons, buffer["smooth"]):
            polygon.use_smooth = smooth
        obj = bpy.data.objects.new(f"{metadata['id']}-{key}", mesh)
        bpy.context.collection.objects.link(obj)
        obj["authorship"] = "Original procedural reference reconstruction"
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1
    target = output_dir / metadata["file"]
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", export_yup=True, export_apply=True, export_animations=False, export_cameras=False, export_lights=False, export_extras=True)
    stats = inspect_glb(target)
    expected = metadata["referenceHeight"]
    if abs(stats["height"] - expected) > 0.001 or abs(stats["localBounds"]["min"][1]) > 0.001 or abs(stats["localBounds"]["max"][1] - expected) > 0.001:
        raise ValueError(f"Export height mismatch for {metadata['id']}: {stats['localBounds']}")
    if stats["triangles"] >= 40000 or stats["materials"] > 12 or stats["materialGroups"] > 12:
        raise ValueError(f"Export budget exceeded: {stats}")
    if stats["triangles"] != sum(len(buffer["faces"]) for buffer in geometry.buffers.values()):
        raise ValueError("Exported triangle count differs from generated geometry")
    result = {**metadata, **stats}
    print(f"EXPORTED {metadata['file']}: {stats['bytes']} bytes, sha256={stats['sha256']}", flush=True)
    return result


def main():
    arguments = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--self-check", action="store_true", help="Check original geometry without importing Blender")
    options = parser.parse_args(arguments)
    if not options.self_check and options.output_dir is None:
        parser.error("--output-dir is required for GLB export")
    if options.output_dir:
        options.output_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for builder in BUILDERS:
        geometry, metadata = builder()
        check_geometry(geometry, metadata)
        if not options.self_check:
            results.append(export_blender(geometry, metadata, options.output_dir))
    if not options.self_check:
        document = {"schemaVersion": 1, "generator": "scripts/build_landmarks.py", "authorship": "Original procedural geometry and PBR materials; no third-party model or texture assets", "coordinateSystem": "local metres, glTF Y up; origin on ground at the landmark centre", "assets": results}
        target = options.output_dir / "assets.json"
        target.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"ASSET_MANIFEST {target}", flush=True)


if __name__ == "__main__":
    main()
