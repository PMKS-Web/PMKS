#!/usr/bin/env bash
set -euo pipefail
M=src/app/services/mechanism.service.ts
case "$1" in
  base) ;;
  limit24) sed -i 's/SOLVE_IN_EDIT_UP_TO = 45;/SOLVE_IN_EDIT_UP_TO = 24;/' $M ;;
  nowarm) sed -i 's/^  warmKinematics(): void {$/  warmKinematics(): void { if (Date.now() > 0) return;/' $M ;;
  noforce) sed -i 's/^  private workOutForceIssuesLater(): void {$/  private workOutForceIssuesLater(): void { if (Date.now() > 0) return;/' $M ;;
esac
git diff --stat
