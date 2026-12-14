#!/bin/sh
# Removes Argus from the Herdr app: every mod folder install.sh made, every copy
# of a Herdr mod and every layout that build-layout.mjs wrote. When an Argus
# layout shows, Herdr switches to its main layout first. A layout stays when
# herdr-app is missing, its status cannot be read, or the switch fails. It also
# removes the argus-cache folder (drawn diagrams). argus.json and the mods' saved
# state stay.
#
# Usage: sh scripts/uninstall.sh

set -eu

app="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
MARKER='"generated_by": *"argus"'

repo=$(cd "$(dirname "$0")/.." && pwd)

for path in "$app"/mods/*; do
  [ -e "$path" ] || [ -L "$path" ] || continue
  name=$(basename "$path")
  if [ -L "$path" ]; then
    # Only a link that install.sh --link made: remove the link, never its target.
    if [ "$(readlink "$path")" = "$repo/mods/$name" ]; then
      rm "$path"
      echo "removed mods/$name"
    fi
    continue
  fi
  [ -d "$path" ] || continue
  if [ -f "$path/.installed-from-argus" ] || grep -q "$MARKER" "$path/mod.json" 2>/dev/null; then
    rm -rf "${path:?}"
    echo "removed mods/$name"
  fi
done

for file in "$app"/layouts/*.json; do
  [ -f "$file" ] || continue
  grep -q "$MARKER" "$file" || continue
  name=$(basename "$file" .json)
  keep=
  if ! command -v herdr-app >/dev/null 2>&1; then
    keep="herdr-app not found, so the shown layout is unknown"
  elif ! status=$(herdr-app status 2>/dev/null); then
    keep="herdr-app status failed, so the shown layout is unknown"
  elif printf '%s\n' "$status" | tr -d ' ' | grep -qF "\"layout\":\"$name\""; then
    # A layout that shows cannot go away under Herdr's feet.
    herdr-app do layout.switch '{"name":"main"}' >/dev/null 2>&1 || keep="the switch to main failed"
  fi
  if [ -n "$keep" ]; then
    echo "kept layouts/$name.json: $keep; remove it by hand when Herdr shows another layout: rm \"$file\" \"$app/layouts/$name.svg\""
    continue
  fi
  rm -f "$file" "$app/layouts/$name.svg"
  echo "removed layouts/$name.json"
done

if [ -d "$app/argus-cache" ]; then
  rm -rf "${app:?}/argus-cache"
  echo "removed argus-cache"
fi

echo "argus.json stays in $app; delete it by hand if you no longer want it."
