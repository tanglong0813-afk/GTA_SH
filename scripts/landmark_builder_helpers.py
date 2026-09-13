"""Dependency-free geometry and GLB validation for authored Shanghai landmarks.

Vertices use metres, X/Y horizontal and Z up until Blender's glTF exporter.
The builder keeps one buffer per material, equivalent to joining by material.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
from collections import defaultdict
from pathlib import Path

TAU = math.tau


def add(a, b):
    return tuple(x + y for x, y in zip(a, b))


def sub(a, b):
    return tuple(x - y for x, y in zip(a, b))


def mul(a, scalar):
    return tuple(x * scalar for x in a)


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def unit(a):
    length = math.sqrt(dot(a, a))
    if length < 1e-10:
        raise ValueError("Cannot normalize a zero length vector")
    return mul(a, 1 / length)


def lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


class Geometry:
    """Accumulated triangulated geometry, grouped by material before export."""

    def __init__(self):
        self.buffers = defaultdict(lambda: {"vertices": [], "faces": [], "smooth": []})

    def mesh(self, material, vertices, faces, smooth=False):
        buffer = self.buffers[material]
        offset = len(buffer["vertices"])
        buffer["vertices"].extend(tuple(v) for v in vertices)
        for face in faces:
            # Our surfaces are convex quads, triangles, or convex caps.
            for index in range(1, len(face) - 1):
                tri = (face[0], face[index], face[index + 1])
                a, b, c = (vertices[i] for i in tri)
                if dot(cross(sub(b, a), sub(c, a)), cross(sub(b, a), sub(c, a))) < 1e-14:
                    continue
                buffer["faces"].append(tuple(offset + i for i in tri))
                buffer["smooth"].append(smooth)

    def quad(self, material, a, b, c, d):
        self.mesh(material, [a, b, c, d], [(0, 1, 2, 3)])

    def loft(self, material, rings, caps=True, smooth=False):
        count = len(rings[0])
        if any(len(ring) != count for ring in rings):
            raise ValueError("Loft rings must have equal point counts")
        vertices = [vertex for ring in rings for vertex in ring]
        faces = []
        for level in range(len(rings) - 1):
            for index in range(count):
                other = (index + 1) % count
                faces.append((level * count + index, level * count + other, (level + 1) * count + other, (level + 1) * count + index))
        if caps:
            faces.extend([tuple(reversed(range(count))), tuple((len(rings) - 1) * count + i for i in range(count))])
        self.mesh(material, vertices, faces, smooth)

    def tube(self, material, start, end, radius, end_radius=None, sides=10):
        axis = unit(sub(end, start))
        tangent = unit(cross(axis, (0, 0, 1) if abs(axis[2]) < 0.95 else (0, 1, 0)))
        bitangent = cross(axis, tangent)
        end_radius = radius if end_radius is None else end_radius
        rings = []
        for center, size in [(start, radius), (end, end_radius)]:
            rings.append([add(center, add(mul(tangent, size * math.cos(TAU * i / sides)), mul(bitangent, size * math.sin(TAU * i / sides)))) for i in range(sides)])
        self.loft(material, rings, smooth=True)

    def torus(self, material, center_z, major_radius, minor_radius, major_steps=48, minor_steps=6):
        vertices = []
        for i in range(major_steps):
            angle = TAU * i / major_steps
            for j in range(minor_steps):
                lat = TAU * j / minor_steps
                radius = major_radius + minor_radius * math.cos(lat)
                vertices.append((radius * math.cos(angle), radius * math.sin(angle), center_z + minor_radius * math.sin(lat)))
        faces = []
        for i in range(major_steps):
            for j in range(minor_steps):
                faces.append((i * minor_steps + j, ((i + 1) % major_steps) * minor_steps + j, ((i + 1) % major_steps) * minor_steps + (j + 1) % minor_steps, i * minor_steps + (j + 1) % minor_steps))
        self.mesh(material, vertices, faces, smooth=True)

    def sphere(self, center_z, radius, material_for_band, segments=48, latitude_steps=28):
        for j in range(latitude_steps):
            rings = []
            for level in [j, j + 1]:
                lat = -math.pi / 2 + math.pi * level / latitude_steps
                r = radius * math.cos(lat)
                rings.append([(r * math.cos(TAU * i / segments), r * math.sin(TAU * i / segments), center_z + radius * math.sin(lat)) for i in range(segments)])
            self.loft(material_for_band(j / latitude_steps), rings, caps=False, smooth=True)

    def validate(self, expected_height):
        vertices = [v for buffer in self.buffers.values() for v in buffer["vertices"]]
        if not vertices:
            raise ValueError("Empty landmark")
        if not all(math.isfinite(c) for vertex in vertices for c in vertex):
            raise ValueError("Nonfinite vertex")
        low = [min(v[axis] for v in vertices) for axis in range(3)]
        high = [max(v[axis] for v in vertices) for axis in range(3)]
        if abs(low[2]) > 1e-5 or abs(high[2] - expected_height) > 1e-5:
            raise ValueError(f"Height/ground mismatch: {low[2]}..{high[2]}, expected 0..{expected_height}")
        triangles = sum(len(buffer["faces"]) for buffer in self.buffers.values())
        if triangles >= 40000:
            raise ValueError(f"Triangle budget exceeded: {triangles}")
        if len(self.buffers) > 12:
            raise ValueError("Material budget exceeded")
        return {"min": low, "max": high, "triangles": triangles, "materials": len(self.buffers)}

    def ray_hits(self, origin, direction):
        """Moller-Trumbore intersections, used to verify the SWFC aperture."""
        hits = []
        for buffer in self.buffers.values():
            vertices = buffer["vertices"]
            for face in buffer["faces"]:
                a, b, c = (vertices[i] for i in face)
                edge1, edge2 = sub(b, a), sub(c, a)
                p = cross(direction, edge2)
                determinant = dot(edge1, p)
                if abs(determinant) < 1e-9:
                    continue
                inverse = 1 / determinant
                displacement = sub(origin, a)
                u = dot(displacement, p) * inverse
                if u < -1e-7 or u > 1 + 1e-7:
                    continue
                q = cross(displacement, edge1)
                v = dot(direction, q) * inverse
                if v < -1e-7 or u + v > 1 + 1e-7:
                    continue
                distance = dot(edge2, q) * inverse
                if distance >= 0:
                    hits.append(distance)
        return sorted(hits)


def circle(radius, z, sides=48, rotation=0):
    return [(radius * math.cos(TAU * i / sides + rotation), radius * math.sin(TAU * i / sides + rotation), z) for i in range(sides)]


def rectangle(half_width, half_depth, z):
    return [(-half_width, -half_depth, z), (half_width, -half_depth, z), (half_width, half_depth, z), (-half_width, half_depth, z)]


def strip_on_rings(geometry, material, lower, upper, widths=0.5, divisions=1):
    """Projected vertical frame strips, independent of facade triangulation."""
    for i in range(len(lower)):
        j = (i + 1) % len(lower)
        edge_length = math.sqrt(dot(sub(lower[j], lower[i]), sub(lower[j], lower[i])))
        half = widths / edge_length / 2
        for division in range(divisions + 1):
            position = division / divisions if divisions else 0
            left, right = max(0, position - half), min(1, position + half)
            if left == right:
                continue
            a, b = lerp(lower[i], lower[j], left), lerp(lower[i], lower[j], right)
            c, d = lerp(upper[i], upper[j], right), lerp(upper[i], upper[j], left)
            normal = unit((lower[j][1] - lower[i][1], lower[i][0] - lower[j][0], 0))
            push = mul(normal, 0.12)
            geometry.quad(material, add(a, push), add(b, push), add(c, push), add(d, push))


def inspect_glb(path):
    """Read actual exported accessors/counts, rejecting unexpected transforms."""
    blob = Path(path).read_bytes()
    if len(blob) < 20:
        raise ValueError("Truncated GLB")
    magic, version, length = struct.unpack_from("<4sII", blob, 0)
    if magic != b"glTF" or version != 2 or length != len(blob):
        raise ValueError("Invalid GLB header/length")
    json_length, chunk_type = struct.unpack_from("<II", blob, 12)
    if chunk_type != 0x4E4F534A:
        raise ValueError("First GLB chunk is not JSON")
    document = json.loads(blob[20:20 + json_length])
    low, high = [math.inf] * 3, [-math.inf] * 3
    triangles, primitives = 0, 0
    for node in document.get("nodes", []):
        for key, identity in [("translation", [0, 0, 0]), ("rotation", [0, 0, 0, 1]), ("scale", [1, 1, 1])]:
            if key in node and any(abs(x - y) > 1e-6 for x, y in zip(node[key], identity)):
                raise ValueError(f"Unexpected node transform {key}; cannot use accessor bounds directly")
        if "matrix" in node:
            raise ValueError("Unexpected node matrix")
    for mesh in document.get("meshes", []):
        for primitive in mesh["primitives"]:
            if primitive.get("mode", 4) != 4:
                raise ValueError("Expected triangular glTF primitives")
            accessor = document["accessors"][primitive["attributes"]["POSITION"]]
            for axis in range(3):
                low[axis] = min(low[axis], accessor["min"][axis])
                high[axis] = max(high[axis], accessor["max"][axis])
            index_count = document["accessors"][primitive["indices"]]["count"] if "indices" in primitive else accessor["count"]
            if index_count % 3:
                raise ValueError("Incomplete triangle index buffer")
            triangles += index_count // 3
            primitives += 1
    return {
        "triangles": triangles, "meshes": len(document.get("meshes", [])),
        "materialGroups": primitives, "materials": len(document.get("materials", [])),
        "bytes": len(blob), "sha256": hashlib.sha256(blob).hexdigest(),
        "localBounds": {"min": low, "max": high, "coordinateSystem": "glTF: X/Y/Z, Y up, metres"},
        "height": high[1] - low[1], "width": high[0] - low[0], "depth": high[2] - low[2],
    }
