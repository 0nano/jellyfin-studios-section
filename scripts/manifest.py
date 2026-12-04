#!/usr/bin/env python3
"""Release helpers for the Jellyfin plugin repository manifest.

The manifest (manifest.json) is the file added to Jellyfin in
Dashboard > Plugins > Repositories. It lists every released version of the
plugin, from the most recent to the oldest.

Commands:
  version  <raw>                         normalize a version / tag (v1.2 -> 1.2.0.0)
  meta     --version V --changelog C --out meta.json
                                         write the meta.json shipped in the zip
  add      --manifest manifest.json --version V --source-url URL --checksum MD5
           --changelog C [--timestamp ISO]
                                         add (or replace) a version in the manifest

Only the Python standard library is used (no PyYAML): build.yaml is read with
a tiny parser supporting the subset used by this repository.
"""

import argparse
import datetime
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD_YAML = os.path.join(ROOT, "build.yaml")
VERSION_RE = re.compile(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?$")


def normalize_version(raw):
    """'v1.2' -> '1.2.0.0'. Raises ValueError for anything else."""
    match = VERSION_RE.match((raw or "").strip())
    if not match:
        raise ValueError("Invalid version '%s': expected 1.2.3.4 (or v1.2.3)" % raw)
    return ".".join(str(int(part or 0)) for part in match.groups())


def version_key(version):
    return tuple(int(part) for part in normalize_version(version).split("."))


def read_build_yaml(path=BUILD_YAML):
    """Reads the scalar keys of build.yaml ("key: value" and folded "key: >" blocks)."""
    data = {}
    key = None
    folded = []
    with open(path, encoding="utf-8") as handle:
        lines = handle.read().splitlines()

    def flush():
        if key is not None and folded is not None:
            data[key] = " ".join(line.strip() for line in folded if line.strip())

    for line in lines:
        if line.strip() in ("", "---") or line.lstrip().startswith("#"):
            continue
        if line.startswith((" ", "\t", "-")):
            if key is not None:
                folded.append(line)
            continue
        flush()
        key, folded = None, None
        name, _, value = line.partition(":")
        value = value.strip()
        if value in (">", "|", ">-", "|-"):
            key, folded = name.strip(), []
        elif value == "":
            data[name.strip()] = None
        else:
            data[name.strip()] = value.strip('"').strip("'")
    flush()
    return data


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def build_meta(build, version, changelog, timestamp):
    """meta.json read by Jellyfin for a manually installed plugin."""
    return {
        "category": build.get("category", "General"),
        "changelog": changelog,
        "description": build.get("description", ""),
        "guid": build["guid"],
        "name": build["name"],
        "overview": build.get("overview", ""),
        "owner": build.get("owner", ""),
        "targetAbi": build["targetAbi"],
        "timestamp": timestamp,
        "version": version,
        "status": "Active",
        "autoUpdate": True,
        "imagePath": "",
        "assemblies": [],
    }


def add_version(manifest, build, version, source_url, checksum, changelog, timestamp):
    """Adds or replaces a version; versions are sorted from the most recent to the oldest."""
    version = normalize_version(version)
    plugin = next((p for p in manifest if str(p.get("guid", "")).lower() == build["guid"].lower()), None)
    if plugin is None:
        plugin = {"guid": build["guid"], "versions": []}
        manifest.append(plugin)

    # Plugin information always follows build.yaml.
    plugin.update({
        "name": build["name"],
        "description": build.get("description", ""),
        "overview": build.get("overview", ""),
        "owner": build.get("owner", ""),
        "category": build.get("category", "General"),
    })
    plugin.setdefault("imageUrl", "")

    versions = [v for v in plugin.get("versions", []) if normalize_version(v["version"]) != version]
    versions.append({
        "version": version,
        "changelog": changelog,
        "targetAbi": build["targetAbi"],
        "sourceUrl": source_url,
        "checksum": checksum.lower(),
        "timestamp": timestamp,
    })
    versions.sort(key=lambda v: version_key(v["version"]), reverse=True)
    # Keep the key order of Jellyfin's PackageInfo for readability.
    plugin["versions"] = versions
    ordered = {k: plugin[k] for k in ("guid", "name", "description", "overview", "owner", "category", "imageUrl", "versions")}
    ordered.update({k: v for k, v in plugin.items() if k not in ordered})
    manifest[manifest.index(plugin)] = ordered
    return manifest


def load_manifest(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as handle:
        content = handle.read().strip()
    manifest = json.loads(content) if content else []
    if not isinstance(manifest, list):
        raise ValueError("%s must contain a JSON array" % path)
    return manifest


def write_json(path, value):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(value, handle, indent=2, ensure_ascii=False)
        handle.write("\n")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--build-yaml", default=BUILD_YAML)
    commands = parser.add_subparsers(dest="command", required=True)

    version_cmd = commands.add_parser("version")
    version_cmd.add_argument("raw")

    meta_cmd = commands.add_parser("meta")
    meta_cmd.add_argument("--version", required=True)
    meta_cmd.add_argument("--changelog", default="")
    meta_cmd.add_argument("--timestamp", default=None)
    meta_cmd.add_argument("--out", required=True)

    add_cmd = commands.add_parser("add")
    add_cmd.add_argument("--manifest", required=True)
    add_cmd.add_argument("--version", required=True)
    add_cmd.add_argument("--source-url", required=True)
    add_cmd.add_argument("--checksum", required=True)
    add_cmd.add_argument("--changelog", default="")
    add_cmd.add_argument("--timestamp", default=None)

    args = parser.parse_args(argv)
    if args.command == "version":
        print(normalize_version(args.raw))
        return 0

    build = read_build_yaml(args.build_yaml)
    timestamp = args.timestamp or utc_now()
    if args.command == "meta":
        write_json(args.out, build_meta(build, normalize_version(args.version), args.changelog, timestamp))
    else:
        if not re.match(r"^[0-9a-fA-F]{32}$", args.checksum):
            raise ValueError("The checksum must be an MD5 hash (32 hexadecimal characters)")
        manifest = add_version(load_manifest(args.manifest), build, args.version, args.source_url, args.checksum, args.changelog, timestamp)
        write_json(args.manifest, manifest)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except ValueError as error:
        print("error: %s" % error, file=sys.stderr)
        sys.exit(1)
