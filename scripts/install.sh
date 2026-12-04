#!/bin/sh
# Installs this repo's mods into the Herdr app: each mods/<name> becomes
# ~/.config/herdr-app/mods/<name> (or $HERDR_APP_HOME/mods/<name>). With no mod
# names, each themes/<name>.json also becomes themes/<name>.json there.
#
# Usage: sh scripts/install.sh [--link] [--force] [--no-layout] [--prune] [mod ...]
#   --link       make a symlink to this repo instead of a copy. Herdr app 0.1.16
#                does not load a symlinked mod folder, so copy is the default.
#   --force      replace an existing folder or theme that this script did not make
#   --no-layout  with no mod names, copy the mods and themes only: no Argus layout build
#   --prune      remove installed Argus mods and themes that this repo no longer has
#   mod          names under mods/ (default: all)
#
# It first checks the Herdr version with node (when node is found). With no mod
# names, it then builds the Argus layout with node, and shows it on the first
# install.

set -eu

repo=$(cd "$(dirname "$0")/.." && pwd)
target="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods"
link=
force=
no_layout=
prune=

while [ $# -gt 0 ]; do
  case $1 in
    --link) link=1 ;;
    --force) force=1 ;;
    --no-layout) no_layout=1 ;;
    --prune) prune=1 ;;
    -*) echo "install.sh: unknown option: $1" >&2; exit 2 ;;
    *) break ;;
  esac
  shift
done

layout=
all=
if [ $# -eq 0 ]; then
  all=1
  [ -n "$no_layout" ] || layout=1
fi

if command -v node >/dev/null 2>&1; then
  node "$repo/scripts/herdr-version.mjs" || exit 1
elif [ -n "$layout" ]; then
  echo "install.sh: node is needed to build the Argus layout; install Node.js, or add --no-layout to copy the mods and themes only" >&2
  exit 1
fi

if [ $# -eq 0 ]; then
  set --
  for dir in "$repo"/mods/*/; do
    set -- "$@" "$(basename "$dir")"
  done
fi

mkdir -p "$target"

# Copies the files of a mod folder into a new folder. A failing find fails the copy.
copy_mod() {
  list=$(mktemp "${TMPDIR:-/tmp}/argus-files.XXXXXX") || return 1
  if ! (cd "$1" && find . -type f ! -name gpui-kit.d.ts ! -name jsconfig.json ! -name .DS_Store) > "$list"; then
    rm -f "$list"
    return 1
  fi
  while IFS= read -r file; do
    mkdir -p "$2/$(dirname "$file")" && cp -p "$1/$file" "$2/$file" || { rm -f "$list"; return 1; }
  done < "$list"
  rm -f "$list"
}

# Moves the folder or link at $dest that the checks above allowed to go to $aside.
set_old_aside() {
  [ -n "$old" ] || return 0
  mv "$dest" "$aside"
}

# Deletes the old copy that set_old_aside moved.
drop_old() {
  case $old in
    link) rm "$aside" ;;
    dir) rm -rf "$aside" ;;
  esac
}

# Removes the folder or link at $dest that the checks above allowed to go.
remove_old() {
  case $old in
    link) rm "$dest" ;;
    dir) rm -rf "$dest" ;;
  esac
}

for name in "$@"; do
  # Tab completion adds a trailing slash; with it, a test or rm on the
  # destination follows a symlink into this repo.
  while [ "${name%/}" != "$name" ]; do
    name=${name%/}
  done
  case $name in
    '' | . | .. | */*)
      echo "install.sh: invalid mod name: $name" >&2
      exit 1
      ;;
  esac

  old=
  src="$repo/mods/$name"
  dest="$target/$name"
  if [ ! -f "$src/main.js" ]; then
    echo "install.sh: no mod named $name" >&2
    exit 1
  fi

  if [ -L "$dest" ]; then
    # A link into this repo is one --link made; any other link needs --force.
    case $(readlink "$dest") in
      "$repo"/*) ;;
      *)
        if [ -z "$force" ]; then
          echo "install.sh: $dest is a link to somewhere else; use --force to replace it" >&2
          exit 1
        fi
        ;;
    esac
    old=link
  elif [ -e "$dest" ]; then
    if [ -z "$force" ] && [ ! -f "$dest/.installed-from-argus" ]; then
      echo "install.sh: $dest exists and was not installed by this script; use --force to replace it" >&2
      exit 1
    fi
    old=dir
  fi

  if [ -z "$link" ]; then
    # Copy into a folder beside mods/ first, so Herdr never loads a half copy.
    # The old folder stays until the copy is whole.
    new=$(mktemp -d "${target%/*}/.argus-install.XXXXXX") || exit 1
    trap 'rm -rf "$new"' EXIT
    : > "$new/.installed-from-argus"
    if ! copy_mod "$src" "$new"; then
      echo "install.sh: could not copy $name; $dest is unchanged" >&2
      exit 1
    fi
    # mktemp makes the folder 0700; give it the mode that mkdir would.
    chmod "$(printf '%o' $((0777 & ~0$(umask))))" "$new"
    aside="$dest.argus-old.$$"
    if ! set_old_aside; then
      echo "install.sh: could not move $dest aside; it is unchanged" >&2
      exit 1
    fi
    if ! mv "$new" "$dest"; then
      if [ -n "$old" ] && ! mv "$aside" "$dest"; then
        echo "install.sh: could not install $name, and the old copy is at $aside" >&2
        trap - EXIT
        exit 1
      fi
      echo "install.sh: could not install $name; $dest is unchanged" >&2
      exit 1
    fi
    drop_old
    trap - EXIT
    echo "copied $name -> $dest"
  else
    remove_old
    ln -s "$src" "$dest"
    echo "linked $name -> $dest"
  fi
done

# The themes this script copied, one file name per line. A theme file that is
# not listed and differs from the repo's was made by someone else.
themes="${target%/*}/themes"
owned="$themes/.installed-from-argus"

# Says whether the theme file $1 is listed in $owned.
owns_theme() {
  [ -f "$owned" ] && grep -qxF "$1" "$owned"
}

if [ -n "$all" ]; then
  for src in "$repo"/themes/*.json; do
    [ -f "$src" ] || continue
    file=$(basename "$src")
    dest="$themes/$file"
    mkdir -p "$themes"
    if [ -e "$dest" ] && [ -z "$force" ] && ! owns_theme "$file" && ! cmp -s "$src" "$dest"; then
      echo "install.sh: kept $dest: it was not installed by this script; use --force to replace it" >&2
      continue
    fi
    # Write beside the theme first, so Herdr never reads a half file.
    new=$(mktemp "$themes/.argus-theme.XXXXXX") || exit 1
    if ! cp "$src" "$new" || ! chmod "$(printf '%o' $((0666 & ~0$(umask))))" "$new" || ! mv "$new" "$dest"; then
      rm -f "$new"
      echo "install.sh: could not install themes/$file; it is unchanged" >&2
      exit 1
    fi
    owns_theme "$file" || echo "$file" >> "$owned"
    echo "copied themes/$file -> $dest"
  done
fi

if [ -n "$prune" ]; then
  if [ -f "$owned" ]; then
    kept=$(mktemp "$themes/.argus-theme.XXXXXX") || exit 1
    while IFS= read -r file; do
      case $file in '' | */*) continue ;; esac
      if [ -f "$repo/themes/$file" ]; then
        echo "$file" >> "$kept"
      else
        rm -f "$themes/$file"
        echo "removed themes/$file"
      fi
    done < "$owned"
    mv "$kept" "$owned"
  fi
  for dir in "$target"/*; do
    [ -e "$dir" ] || [ -L "$dir" ] || continue
    gone=$(basename "$dir")
    # Only a folder or link this script made, and only when the repo has no mod by that name.
    if [ -L "$target/$gone" ]; then
      if [ "$(readlink "$target/$gone")" = "$repo/mods/$gone" ] && [ ! -d "$repo/mods/$gone" ]; then
        rm "$target/$gone"
        echo "removed $gone"
      fi
      continue
    fi
    [ -d "$target/$gone" ] || continue
    [ -f "$target/$gone/.installed-from-argus" ] || continue
    [ -d "$repo/mods/$gone" ] && continue
    rm -rf "${target:?}/$gone"
    echo "removed $gone"
  done
fi

if [ -n "$layout" ]; then
  # The first install also shows the layout; later ones keep the shown layout.
  if [ -e "${target%/*}/layouts/Argus.json" ]; then
    node "$repo/scripts/build-layout.mjs"
  else
    node "$repo/scripts/build-layout.mjs" --switch
  fi
fi
