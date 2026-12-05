#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  base45-*) git fetch -q origin feature/visual-redesign; git checkout FETCH_HEAD -- src; sed -i 's/SOLVE_IN_EDIT_UP_TO = 24;/SOLVE_IN_EDIT_UP_TO = 45;/' src/app/services/mechanism.service.ts; grep -n "SOLVE_IN_EDIT_UP_TO =" src/app/services/mechanism.service.ts ;;
  new-*) ;;
esac
git status --short | head -5
