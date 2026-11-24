#!/usr/bin/env bash
# review-shots.sh <tag> — queue orchestrator screenshots of every BARQ surface, wait, print a one-line result per page.
cd "$(dirname "$0")/.."
tag="${1:-r$(date +%H%M)}"
q=.orchestra/shots/queue; o=.orchestra/shots/out
pages=(
  "app|/app/?lang=ar&theme=night|1600|1000|night"
  "app-day|/app/?lang=ar&theme=day|1600|1000|light"
  "app-en|/app/?lang=en&theme=night|1600|1000|night"
  "editor|/app/dev/editor.html?demo=1|1600|1000|night"
  "flow|/app/dev/flow.html|1600|1000|night"
  "instr|/app/dev/instruments.html|1600|1000|night"
  "runtime|/app/dev/runtime.html|1400|900|night"
  "labs|/app/dev/labs.html|1400|900|night"
  "kit|/app/dev/kit.html|1600|1000|night"
  "site|/site/|1600|1000|night"
  "site-phone|/site/|390|844|night"
  "accuracy|/app/verify/accuracy.html|1400|900|night"
)
names=()
for p in "${pages[@]}"; do
  IFS='|' read -r n url w h cs <<< "$p"
  f="ORCH-$tag-$n"; names+=("$f")
  printf '{"url":"%s","w":%s,"h":%s,"wait":6000,"colorScheme":"%s","eval":"JSON.stringify({title:document.title,dir:document.documentElement.dir,lang:document.documentElement.lang,nodes:document.querySelectorAll(\\"*\\").length})"}' \
    "$url" "$w" "$h" "$( [ "$cs" = light ] && echo light || echo dark )" > "$q/$f.json"
done
for i in $(seq 1 60); do
  left=0; for f in "${names[@]}"; do [ -f "$o/$f.json" ] || left=$((left+1)); done
  [ $left -eq 0 ] && break; sleep 5
done
for f in "${names[@]}"; do
  if [ -f "$o/$f.json" ]; then
    python3 -c "import json,sys;d=json.load(open('$o/$f.json'));print('$f', 'ok' if d.get('ok') else 'FAIL', 'errors=%d'%len(d.get('errors',[])), (d.get('eval') or d.get('error') or '')[:120]); [print('   !', e[:220]) for e in d.get('errors',[])[:3]]"
  else echo "$f MISSING"; fi
done
