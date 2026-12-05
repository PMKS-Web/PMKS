#!/usr/bin/env bash
set -euo pipefail
L=src/app/services/canvas-labels.service.ts
case "$1" in
  nolabels-*) python3 - "$L" <<'PY'
import sys,re
p=sys.argv[1]; s=open(p).read()
i=s.index('  private relayIfChanged('); j=s.index('): void {', i)+len('): void {')
s=s[:j]+' if (Date.now() > 0) return;'+s[j:]
open(p,'w').write(s)
PY
  ;;
  nostroke-*) sed -i 's/canvas\.isPointInStroke(/false \&\& canvas.isPointInStroke(/g' $L ;;
  nopath-*) sed -i 's/canvas\.isPointInPath(/false \&\& canvas.isPointInPath(/g' $L ;;
  new-*) ;;
esac
git diff --stat
