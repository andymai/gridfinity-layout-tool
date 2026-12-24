#!/usr/bin/env bash
# Names the READMEs above the staged source files that are not staged themselves.
# A reminder only: it always exits 0.
trap 'exit 0' ERR

STAGED=$(git diff --cached --name-only --diff-filter=ACMR)

# One line for each README above each source file. The README at the root is
# above every file, so it is left out.
readmes_above() {
  while IFS= read -r file; do
    dir="$file"
    while [ "${dir%/*}" != "$dir" ]; do
      dir="${dir%/*}"
      if [ -f "$dir/README.md" ]; then echo "$dir/README.md"; fi
    done
  done
}

REMINDERS=$(
  printf '%s\n' "$STAGED" |
    grep -E '\.tsx?$' |
    grep -vE '\.(test|spec|d)\.tsx?$' |
    readmes_above |
    grep -vxF "$(printf '%s\n' "$STAGED" | grep -E '/README\.md$' || echo /)" |
    sort | uniq -c
)

if [ -n "$REMINDERS" ]; then
  printf '\n📘 README review reminder (staged files, README):\n%s\n' "$REMINDERS"
  printf '  (Review these READMEs if your changes affect architecture, key files, or gotchas)\n\n'
fi
