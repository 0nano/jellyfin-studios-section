#!/usr/bin/env bash
# End-to-end tests on a real Jellyfin server (official Docker image), in three configurations:
#   vanilla  : this plugin only (the client script is injected in index.html)
#   ft       : + File Transformation (the client script is injected by File Transformation)
#   hss      : + File Transformation + Plugin Pages + Home Screen Sections (enabled)
#
# Requirements: docker, dotnet SDK 10, git, node 22 and Playwright with Chromium.
# Usage: tests/e2e/run-e2e.sh [vanilla|ft|hss ...]   (default: all)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="$HERE/.work"
IMAGE="${JELLYFIN_IMAGE:-jellyfin/jellyfin:12.4}"
JELLYFIN_VERSION="${JELLYFIN_VERSION:-12.4.0}"
PORT="${E2E_PORT:-8096}"
SCENARIOS=("$@")
if [ ${#SCENARIOS[@]} -eq 0 ]; then
    SCENARIOS=(vanilla ft hss)
fi

mkdir -p "$WORK"

echo "### Building the plugin"
dotnet publish "$ROOT/Jellyfin.Plugin.StudiosSection/Jellyfin.Plugin.StudiosSection.csproj" -c Release -o "$WORK/plugin" >/dev/null

# Isolate the third-party sources from the settings of this repository (analyzers, version).
mkdir -p "$WORK/src"
printf 'root = true\n' > "$WORK/src/.editorconfig"
printf '<Project></Project>\n' > "$WORK/src/Directory.Build.props"

build_third_party() {
    local name="$1" repo="$2"
    local src="$WORK/src/$name"
    if [ ! -f "$WORK/third-party/$name/Jellyfin.Plugin.$name.dll" ]; then
        echo "### Building $name from $repo"
        [ -d "$src" ] || git clone -q --depth 1 "$repo" "$src"
        local project
        project="$(ls "$src"/src/*/*.csproj | head -1)"
        dotnet publish "$project" -c Release -p:JellyfinVersion="$JELLYFIN_VERSION" -o "$WORK/build/$name" >/dev/null
        mkdir -p "$WORK/third-party/$name"
        cp "$WORK/build/$name/Jellyfin.Plugin.$name.dll" "$WORK/third-party/$name/"
    fi
}

build_third_party FileTransformation https://github.com/IAmParadox27/jellyfin-plugin-file-transformation.git
build_third_party PluginPages https://github.com/IAmParadox27/jellyfin-plugin-pages.git
build_third_party HomeScreenSections https://github.com/IAmParadox27/jellyfin-plugin-home-sections.git

echo "### Preparing the test libraries"
MEDIA="$WORK/media"
if [ ! -f "$MEDIA/.ready" ]; then
    rm -rf "$MEDIA"
    mkdir -p "$MEDIA/movies" "$MEDIA/tv"
    docker run --rm --entrypoint /usr/lib/jellyfin-ffmpeg/ffmpeg -v "$MEDIA:/media" "$IMAGE" \
        -loglevel error -f lavfi -i color=c=black:s=320x240:d=2 -c:v libx264 -pix_fmt yuv420p /media/sample.mp4

    movie() { # title year studio...
        local title="$1" year="$2"; shift 2
        local dir="$MEDIA/movies/$title ($year)"
        mkdir -p "$dir"
        cp "$MEDIA/sample.mp4" "$dir/$title ($year).mp4"
        {
            echo '<?xml version="1.0" encoding="utf-8" standalone="yes"?>'
            echo "<movie><title>$title</title><year>$year</year><premiered>$year-06-01</premiered>"
            for studio in "$@"; do echo "  <studio>$studio</studio>"; done
            echo '</movie>'
        } > "$dir/$title ($year).nfo"
    }
    series() { # title year studio...
        local title="$1" year="$2"; shift 2
        local dir="$MEDIA/tv/$title"
        mkdir -p "$dir/Season 01"
        cp "$MEDIA/sample.mp4" "$dir/Season 01/$title S01E01.mp4"
        {
            echo '<?xml version="1.0" encoding="utf-8" standalone="yes"?>'
            echo "<tvshow><title>$title</title><year>$year</year><premiered>$year-01-01</premiered>"
            for studio in "$@"; do echo "  <studio>$studio</studio>"; done
            echo '</tvshow>'
        } > "$dir/tvshow.nfo"
    }

    movie "Toy Story" 1995 "Pixar Animation Studios" "Walt Disney Pictures"
    movie "Frozen" 2013 "Walt Disney Animation Studios"
    movie "Glass Onion" 2022 "Netflix" "T-Street"
    movie "Jurassic Park" 1993 "Universal Pictures" "Amblin Entertainment"
    movie "The Matrix" 1999 "Warner Bros. Pictures" "Village Roadshow Pictures"
    movie "Spirited Away" 2001 "Studio Ghibli"
    movie "Indie Film" 2010 "Some Indie Studio"
    series "Stranger Things" 2016 "21 Laps Entertainment" "Netflix"
    series "The Mandalorian" 2019 "Lucasfilm Ltd." "Disney+"
    series "Game of Thrones" 2011 "HBO"
    series "The Office" 2005 "Universal Television"
    rm "$MEDIA/sample.mp4"
    touch "$MEDIA/.ready"
fi

FAILED=0
for scenario in "${SCENARIOS[@]}"; do
    echo "### Scenario: $scenario"
    name="studios-section-e2e-$scenario"
    config="$WORK/$scenario/config"
    docker rm -f "$name" >/dev/null 2>&1 || true
    rm -rf "$WORK/$scenario"
    mkdir -p "$config/plugins/StudiosSection_1.0.0.0"
    cp "$WORK/plugin/Jellyfin.Plugin.StudiosSection.dll" "$config/plugins/StudiosSection_1.0.0.0/"
    case "$scenario" in
        vanilla) ;;
        ft) cp -r "$WORK/third-party/FileTransformation" "$config/plugins/FileTransformation_1.0.0.0" ;;
        hss)
            cp -r "$WORK/third-party/FileTransformation" "$config/plugins/FileTransformation_1.0.0.0"
            cp -r "$WORK/third-party/PluginPages" "$config/plugins/PluginPages_1.0.0.0"
            cp -r "$WORK/third-party/HomeScreenSections" "$config/plugins/HomeScreenSections_1.0.0.0"
            ;;
        *) echo "Unknown scenario $scenario"; exit 2 ;;
    esac

    docker run -d --name "$name" -p "$PORT:8096" \
        -v "$config:/config" -v "$WORK/$scenario/cache:/cache" -v "$MEDIA:/media:ro" \
        "$IMAGE" >/dev/null

    if ! E2E_SCENARIO="$scenario" E2E_BASE_URL="http://127.0.0.1:$PORT" E2E_CONTAINER="$name" \
        E2E_OUTPUT="$WORK/results/$scenario" node --test "$HERE/e2e.test.mjs"; then
        FAILED=1
        docker logs "$name" > "$WORK/results/$scenario-jellyfin.log" 2>&1 || true
        echo "Jellyfin logs: $WORK/results/$scenario-jellyfin.log"
    fi
    docker logs "$name" 2>&1 | grep -i "studios section" || true
    if [ "${E2E_KEEP:-0}" = "1" ]; then
        echo "Container $name kept on port $PORT (E2E_KEEP=1)"
    else
        docker rm -f "$name" >/dev/null
    fi
done

exit $FAILED
