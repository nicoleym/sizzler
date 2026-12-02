#!/bin/sh
# Keeps each editor request undoable, so "Not right" can take the change back
# out of the film's code without touching anything done since.
#
#   undo.sh <film> snap <id> <file>...   before editing: remember these files (paths from the film's root)
#   undo.sh <film> seal <id>             after editing: record what changed
#   undo.sh <film> revert <id>           take that change back out (the inbox runs this on "Not right")
set -e
here=$(cd "$(dirname "$0")" && pwd)
film="$1"
[ -f "$here/films/$film/film.json" ] || { echo "no such film: $film" >&2; exit 2; }
root=$(node -p "require('$here/films/$film/film.json').root")
dir="$here/films/$film/.undo/$3"
cd "$root"

case "$2" in
  snap)
    shift 3
    mkdir -p "$dir/before"
    for file in "$@"; do
      grep -qxF "$file" "$dir/files" 2>/dev/null && continue
      echo "$file" >> "$dir/files"
      if [ -f "$file" ]; then
        mkdir -p "$dir/before/$(dirname "$file")"
        cp "$file" "$dir/before/$file"
      else
        echo "$file" >> "$dir/created"
      fi
    done
    ;;
  seal)
    : > "$dir/change.patch"
    while read -r file; do
      [ -f "$dir/before/$file" ] || continue
      diff -u --label "$file" --label "$file" "$dir/before/$file" "$file" >> "$dir/change.patch" || true
    done < "$dir/files"
    ;;
  revert)
    [ -e "$dir/reverted" ] && exit 0
    [ -d "$dir" ] || { echo "nothing recorded for request $3" >&2; exit 2; }
    if [ -s "$dir/change.patch" ]; then
      patch -R -p0 -s --no-backup-if-mismatch -i "$dir/change.patch"
    fi
    if [ -f "$dir/created" ]; then
      while read -r file; do rm -f "$file"; done < "$dir/created"
    fi
    touch "$dir/reverted"
    ;;
  *)
    echo "usage: undo.sh <film> snap <id> <file>... | seal <id> | revert <id>" >&2
    exit 2
    ;;
esac
