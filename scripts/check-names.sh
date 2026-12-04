#!/usr/bin/env bash
# Fails when the repository cannot be checked out and built on macOS or
# Windows because of how its files are named.
#
# Their file systems treat "Notes.md" and "notes.md" as one file, so of two
# tracked paths that differ only in letter case one is lost on checkout. A
# TypeScript import names a module without its extension and tries ".ts"
# before ".tsx": with SlashMenu.tsx beside slashMenu.ts, "./SlashMenu" opened
# slashMenu.ts there, and the web app did not build. So under web/ two modules
# may not differ only in case and extension either. Windows also refuses some
# names outright: its device names, a trailing dot or space, and < > : " | ? *.
#
# It reads the index (git ls-files), so stage a new file before running it.
set -euo pipefail
cd "$(dirname "$0")/.."

bad="$(
  git -c core.quotePath=false ls-files | awk '
    {
      p = $0
      l = tolower(p)
      if (l in whole) print "differ only in case: " whole[l] " and " p
      else whole[l] = p
      if (p ~ /^web\// && p ~ /\.(ts|tsx|js|jsx|mjs|cjs)$/) {
        m = l
        sub(/\.[a-z]+$/, "", m)
        if (m in module) print "the same module on a case-folding file system: " module[m] " and " p
        else module[m] = p
      }
      n = split(p, part, "/")
      for (i = 1; i <= n; i++) {
        s = part[i]
        b = toupper(s)
        sub(/\..*$/, "", b)
        if (b ~ /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])$/ || s ~ /[. ]$/ || s ~ /[<>:"|?*]/) {
          print "not a file name on Windows: " p
          break
        }
      }
    }'
)"
if [ -n "$bad" ]; then
  echo "$bad" >&2
  exit 1
fi
