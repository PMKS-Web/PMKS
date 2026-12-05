#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  old-*) git fetch -q --depth=50 origin e3996f05fb0b0f0000000000000000000000000 2>/dev/null || true; git fetch -q origin perf/stutters; git checkout e3996f05 -- src ;;
  new-*) ;;
esac
git log --oneline -1; git status --short | head -5
