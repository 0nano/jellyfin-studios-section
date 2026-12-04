#!/usr/bin/env bash
# Builds the plugin and packages it as a zip installable by Jellyfin
# (Jellyfin.Plugin.StudiosSection.dll + meta.json).
#
# Usage: scripts/package.sh [version] [changelog]
#   version   default: the version of build.yaml (v1.2.3 and 1.2.3 are accepted)
# Output (stdout, last lines): ZIP=<path> and CHECKSUM=<md5>
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RAW_VERSION="${1:-$(sed -n 's/^version: *"\{0,1\}\([^"]*\)"\{0,1\} *$/\1/p' "$ROOT/build.yaml")}"
CHANGELOG="${2:-}"
VERSION="$(python3 "$ROOT/scripts/manifest.py" version "$RAW_VERSION")"
OUT="$ROOT/artifacts"
STAGING="$OUT/staging/$VERSION"
ZIP="$OUT/studios-section_$VERSION.zip"

rm -rf "$STAGING" "$ZIP"
mkdir -p "$STAGING"

dotnet publish "$ROOT/Jellyfin.Plugin.StudiosSection/Jellyfin.Plugin.StudiosSection.csproj" \
    --configuration Release --output "$OUT/publish/$VERSION" \
    -p:Version="$VERSION" -p:AssemblyVersion="$VERSION" -p:FileVersion="$VERSION" >&2

# Only the plugin assembly: the Jellyfin assemblies are provided by the server (ExcludeAssets=runtime).
cp "$OUT/publish/$VERSION/Jellyfin.Plugin.StudiosSection.dll" "$STAGING/"
python3 "$ROOT/scripts/manifest.py" meta --version "$VERSION" --changelog "$CHANGELOG" --out "$STAGING/meta.json"

(cd "$STAGING" && zip -q -X "$ZIP" Jellyfin.Plugin.StudiosSection.dll meta.json)
CHECKSUM="$(md5sum "$ZIP" | cut -d' ' -f1)"

echo "VERSION=$VERSION"
echo "ZIP=$ZIP"
echo "CHECKSUM=$CHECKSUM"
