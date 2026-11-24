#!/usr/bin/env bash
# tar snapshot of barq/ every 5 minutes when something changed; never deletes old ones. Stops on STOP-CHECKPOINTS or 08:30.
cd "$(dirname "$0")/../.."
DEST="barq-checkpoints"; mkdir -p "$DEST"
end=$(date -d '2026-11-25T08:30:00+03:00' +%s)
while [ "$(date +%s)" -lt "$end" ]; do
  [ -f barq/STOP-CHECKPOINTS ] && exit 0
  changed=$(find barq -path barq/.orchestra/shots -prune -o -path barq/.orchestra/runs -prune -o -type f -newer "$DEST/.stamp" -print 2>/dev/null | head -1)
  if [ ! -f "$DEST/.stamp" ] || [ -n "$changed" ]; then
    ts=$(TZ=Asia/Baghdad date +%Y%m%d-%H%M%S)
    touch "$DEST/.stamp.new"
    tar --exclude='barq/.orchestra/shots' --exclude='barq/app/vendor' -czf "$DEST/code-$ts.tgz" barq 2>/dev/null \
      && mv "$DEST/.stamp.new" "$DEST/.stamp" && echo "snap $ts $(du -h "$DEST/code-$ts.tgz" | cut -f1)" >> "$DEST/snapshots.log"
  fi
  sleep 300
done
