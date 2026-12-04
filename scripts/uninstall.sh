#!/bin/sh
# Removes Argus from the Herdr app: every mod folder and theme install.sh made,
# every copy of a Herdr mod and every layout that build-layout.mjs wrote. When an Argus
# layout shows, Herdr switches to its main layout first. argus.json and the
# mods' saved state stay.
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
  # A layout that shows cannot go away under Herdr's feet.
  if command -v herdr-app >/dev/null 2>&1 && herdr-app status 2>/dev/null | grep -q "\"layout\": *\"$name\""; then
    herdr-app do layout.switch '{"name":"main"}' >/dev/null || true
  fi
  rm -f "$file" "$app/layouts/$name.svg"
  echo "removed layouts/$name.json"
done

# The themes install.sh copied, one file name per line.
owned="$app/themes/.installed-from-argus"
if [ -f "$owned" ]; then
  while IFS= read -r file; do
    case $file in '' | */*) continue ;; esac
    if [ -f "$app/themes/$file" ]; then
      rm -f "$app/themes/$file"
      echo "removed themes/$file"
    fi
  done < "$owned"
  rm -f "$owned"
fi

echo "argus.json stays in $app; delete it by hand if you no longer want it."
