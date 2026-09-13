#!/usr/bin/env python3
"""Download an OSM extract, verify publisher MD5, and record reproducible origin.

Prefer a dated Geofabrik URL for a reproducible refresh. Existing files are
protected unless --overwrite is explicit. No GIS package is needed to download.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.request import Request, urlopen

DEFAULT_URL = "https://download.geofabrik.de/asia/china/shanghai-latest.osm.pbf"
SOURCE_PAGE = "https://download.geofabrik.de/asia/china/shanghai.html"


def download_file(url, output, source, overwrite=False):
    output, source = Path(output), Path(source)
    if output.resolve() == source.resolve():
        raise ValueError("PBF output and source manifest must use different paths")
    if not overwrite and (output.exists() or source.exists()):
        raise FileExistsError("Source output exists; use new filenames or explicitly pass --overwrite")
    output.parent.mkdir(parents=True, exist_ok=True)
    source.parent.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": "GTA-SH-OSM-Foundation/1.0"}
    with urlopen(Request(url + ".md5", headers=headers), timeout=60) as response:
        text = response.read(4096).decode("ascii")
    checksum = re.search(r"\b[0-9a-fA-F]{32}\b", text)
    if not checksum:
        raise ValueError("Publisher checksum response did not contain an MD5 digest")
    expected_md5 = checksum[0].lower()
    temporary = temporary_manifest = None
    try:
        sha256, md5, count = hashlib.sha256(), hashlib.md5(), 0
        with tempfile.NamedTemporaryFile(mode="wb", dir=output.parent, prefix=output.name + ".", suffix=".tmp", delete=False) as stream:
            temporary = Path(stream.name)
            with urlopen(Request(url, headers=headers), timeout=90) as response:
                final_url = response.geturl()
                modified = response.headers.get("Last-Modified", "")
                while block := response.read(1024 * 1024):
                    stream.write(block)
                    sha256.update(block)
                    md5.update(block)
                    count += len(block)
            stream.flush()
            os.fsync(stream.fileno())
        if md5.hexdigest() != expected_md5:
            raise ValueError("Downloaded extract MD5 checksum does not match the publisher; existing outputs were preserved")
        metadata = {"source": "OpenStreetMap contributors / Geofabrik", "url": final_url,
                    "sourcePage": SOURCE_PAGE, "downloadedAt": datetime.now(timezone.utc).isoformat(),
                    "md5": expected_md5, "sha256": sha256.hexdigest(), "bytes": count,
                    "license": "ODbL-1.0", "attribution": "© OpenStreetMap contributors", "checksumVerified": True}
        if modified:
            metadata["lastModified"] = modified
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=source.parent, prefix=source.name + ".", suffix=".tmp", delete=False) as stream:
            temporary_manifest = Path(stream.name)
            json.dump(metadata, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        # Each replacement is atomic. The prep command checks the matching
        # SHA-256 before processing, including after an interrupted refresh.
        os.replace(temporary, output)
        os.replace(temporary_manifest, source)
        print(json.dumps({"output": str(output), "source": str(source), "bytes": count, "sha256": metadata["sha256"]}, ensure_ascii=True))
        return metadata
    finally:
        for path in (temporary, temporary_manifest):
            if path and path.exists():
                path.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default=DEFAULT_URL, help="Geofabrik .osm.pbf URL; a publisher .md5 must exist")
    parser.add_argument("--output", required=True, type=Path, help="Raw extract destination")
    parser.add_argument("--source", required=True, type=Path, help="JSON provenance manifest destination")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing destinations after successful checksum verification")
    args = parser.parse_args()
    try:
        download_file(args.url, args.output, args.source, args.overwrite)
    except (ValueError, OSError) as error:
        print(f"Shanghai download failed: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
