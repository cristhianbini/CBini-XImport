#!/usr/bin/env bash
# Diagnóstico SOMENTE LEITURA de uma instalação do XImport. Uso: bash deploy/doctor.sh [--data DIR] [--port N]
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; set +e
while [ $# -gt 0 ]; do case "$1" in --data) DATA_DIR="$2"; shift 2;; --port) PORT="$2"; shift 2;; *) shift;; esac; done
log "CBini XImport — doctor (somente leitura). Dados: ${DATA_DIR} · porta: ${PORT}"
FAIL=0
step "Serviço"
if command -v curl >/dev/null; then
  h="$(curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/api/health" 2>/dev/null)"
  [ -n "$h" ] && ok "Health: $(printf '%s' "$h" | head -c 120)" || { bad "API não responde em 127.0.0.1:${PORT}"; FAIL=1; }
else warn "curl ausente"; fi
step "Instalação"
[ -f "$CONF_DIR/installed-version" ] && ok "Versão instalada: $(cat "$CONF_DIR/installed-version")" || warn "installed-version ausente (instalação manual ou desenvolvimento)"
if command -v docker >/dev/null 2>&1; then st="$(docker compose -p ximport ps --format '{{.Name}} {{.State}} {{.Health}}' 2>/dev/null)"; [ -n "$st" ] && ok "Container: $st" || warn "Nenhum container do projeto ximport em execução"; fi
[ -f "$DATA_DIR/bootstrap-token" ] && warn "Administrador ainda não configurado (token em $DATA_DIR/bootstrap-token)"
[ -f "$CONF_DIR/ximport.env" ] && { p="$(stat -c '%a' "$CONF_DIR/ximport.env")"; [ "$p" = "600" ] && ok "ximport.env com permissão 600" || warn "ximport.env com permissão $p (recomendado 600)"; }
step "Dados"
if [ -d "$DATA_DIR" ]; then
  perm="$(stat -c '%a' "$DATA_DIR" 2>/dev/null)"; { [ "$perm" = "700" ] || [ "$perm" = "750" ]; } && ok "Permissão de ${DATA_DIR}: 700" || warn "Permissão de ${DATA_DIR}: ${perm} (recomendado 700)"
  [ -f "$DATA_DIR/ximport.db" ] && ok "Banco: $(du -h "$DATA_DIR/ximport.db" | cut -f1)" || warn "Banco não encontrado em ${DATA_DIR}/ximport.db"
  last="$(ls -1t "$DATA_DIR"/backups/*.db 2>/dev/null | head -1)"; [ -n "$last" ] && ok "Último backup: $(basename "$last")" || warn "Nenhum backup em ${DATA_DIR}/backups"
  ok "Snapshots: $(ls -1 "$DATA_DIR/snapshots" 2>/dev/null | wc -l) · uso: $(du -sh "$DATA_DIR" 2>/dev/null | cut -f1)"
else bad "${DATA_DIR} não existe"; FAIL=1; fi
step "Disco"
ok "$(df -Ph "$DATA_DIR" 2>/dev/null | awk 'NR==2 {print "Livre: "$4" de "$2" ("$5" usado)"}')"
exit $FAIL
