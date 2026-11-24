#!/usr/bin/env bash
# review.sh — orchestrator status snapshot: sessions, progress, size, tests per module. Read-only.
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/node/bin:$PATH"
echo "=== $(TZ=Asia/Baghdad date '+%H:%M:%S')  sessions"
for f in .orchestra/runs/*.sessions; do n=$(basename "$f" .sessions); echo "$n | $(tail -1 "$f" | cut -c1-110) | starts=$(grep -c 'start' "$f")"; done
echo "=== quota/errors (last session err tails)"
for f in .orchestra/runs/*.err; do [ -s "$f" ] && echo "$(basename "$f"): $(tail -c 300 "$f" | tr '\n' ' ' | cut -c1-200)"; done 2>/dev/null | tail -15
echo "=== size per module (files / lines)"
for d in app/core app/engine/analog app/engine/devices app/engine/digital app/catalog app/model app/examples app/editor app/flow app/instruments app/labs app/verify app/ui app/runtime site; do
  [ -d "$d" ] || continue
  nf=$(find "$d" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.html' -o -name '*.css' -o -name '*.json' -o -name '*.barq' -o -name '*.svg' -o -name '*.md' \) | wc -l)
  nl=$(find "$d" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.html' -o -name '*.css' \) -exec cat {} + 2>/dev/null | wc -l)
  printf '%-22s %4s files %7s lines\n' "$d" "$nf" "$nl"
done
if [ "${1:-}" = "tests" ]; then
  echo "=== tests"
  for d in app/core app/engine/analog app/engine/devices app/engine/digital app/catalog app/model app/editor app/flow app/instruments app/labs app/verify app/runtime; do
    [ -d "$d/test" ] || continue
    out=$(timeout 180 node --test "$d/test/**/*.test.mjs" "$d/test/**/*.test.js" 2>&1 | tail -12)
    pass=$(echo "$out" | grep -E '^# pass' | awk '{print $3}'); fail=$(echo "$out" | grep -E '^# fail' | awk '{print $3}')
    printf '%-22s pass=%s fail=%s\n' "$d" "${pass:-?}" "${fail:-?}"
  done
fi
echo "=== requests"
for f in .orchestra/requests/*.md; do [ -f "$f" ] && echo "$(basename "$f"): $(wc -l < "$f") lines"; done
