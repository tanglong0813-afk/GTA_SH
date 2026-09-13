"""Run inside Blender with --background --factory-startup --python-exit-code 1."""

import argparse
import json
import os
from pathlib import Path
import struct
import sys
import uuid

import bpy


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--output-root', required=True)
    arguments = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    args = parser.parse_args(arguments)
    if bpy.app.version[:2] != (5, 2):
        raise RuntimeError(f'Expected Blender 5.2, got {bpy.app.version_string}')

    output_directory = Path(args.output_root).resolve() / 'artifacts' / 'environment-smoke'
    output_directory.mkdir(parents=True, exist_ok=True)
    output = output_directory / 'cube.glb'
    # Reserve a new file atomically; a prior export or user file is never replaced.
    while True:
        try:
            descriptor = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            os.close(descriptor)
            break
        except FileExistsError:
            output = output_directory / f'cube-{uuid.uuid4().hex}.glb'

    try:
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.object.delete(use_global=False)
        bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, 0))
        bpy.context.active_object.name = 'EnvironmentSmokeCube'
        result = bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', use_selection=True)
        if 'FINISHED' not in result:
            raise RuntimeError(f'GLB exporter did not finish: {result}')
        byte_count = output.stat().st_size
        with output.open('rb') as handle:
            header = handle.read(12)
        if len(header) != 12:
            raise RuntimeError('GLB header is incomplete.')
        magic, version, declared_size = struct.unpack('<4sII', header)
        if magic != b'glTF' or version != 2 or declared_size != byte_count or byte_count <= 100:
            raise RuntimeError(f'Invalid GLB header or byte count: {header!r}, {byte_count}')
    except Exception:
        # Only this invocation's exclusively reserved file can be removed here.
        output.unlink(missing_ok=True)
        raise

    print(json.dumps({'blender': bpy.app.version_string, 'output': str(output),
                      'bytes': byte_count, 'glb_magic': 'glTF', 'glb_version': version,
                      'export_smoke': 'passed'}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
