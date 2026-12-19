#!/usr/bin/env bash
# Läuft alle 5 min per systemd-Timer (coach-sync.timer) auf dem Pi.
# Holt den Stand von origin/main. Bei neuem Stand: docker compose up -d --build.
# Die Datenbank (data/), .env und Backups liegen nicht im Git und bleiben unberührt.
set -uo pipefail

cd "$(dirname "$0")/../.." || exit 1
log() { echo "[$(date -Iseconds)] $*"; }

# Vergleich gegen den zuletzt gebauten Stand (.deployed_rev), nicht gegen HEAD:
# Dieses Verzeichnis ist zugleich Entwicklungs-Clone, dort liegt HEAD oft schon auf dem neuen Stand.
DEPLOYED=$(cat .deployed_rev 2>/dev/null || echo none)
if git fetch -q origin main; then
  git reset -q --hard origin/main
else
  log "WARN: git fetch fehlgeschlagen"
fi
AFTER=$(git rev-parse HEAD)

running=$(docker compose -f deploy/docker-compose.yml ps --status running -q 2>/dev/null | wc -l)
if [ "$DEPLOYED" != "$AFTER" ] || [ "$running" -eq 0 ]; then
  log "Build + Start (${AFTER:0:7}) ..."
  if docker compose -f deploy/docker-compose.yml up -d --build --remove-orphans >.last_build.log 2>&1; then
    log "OK"
    echo "$AFTER" > .deployed_rev
    docker image prune -f >/dev/null 2>&1
  else
    log "FEHLER beim Build/Start, siehe .last_build.log"
  fi
fi
