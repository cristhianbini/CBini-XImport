#!/usr/bin/env bash
# Coleta de EVIDÊNCIAS da homologação (somente leitura). Gera um relatório de texto para anexar ao handoff.
#   sudo bash deploy/collect-evidence.sh            → ./ximport-evidencias-<data>.txt
# Não altera nada. Segredos são mascarados (token inicial, senhas, cookies). Revise o arquivo antes de compartilhar.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; set +e
OUT="${1:-./ximport-evidencias-$(date +%Y%m%d-%H%M%S).txt}"
mask() { sed -E 's/(token|Token|TOKEN|password|senha|cookie|Cookie|Authorization)([^A-Za-z0-9]{1,4})[A-Za-z0-9_\-\.]{8,}/\1\2***mascarado***/g'; }
sec() { printf '\n===== %s =====\n' "$1"; }
{
  sec "Identificação"; date -Is; uname -a; . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"
  sec "Recursos"; nproc; free -m; df -h / "$DATA_DIR" 2>/dev/null
  sec "Pré-verificação"; XIMPORT_DATA="$DATA_DIR" bash "$here/preflight.sh" 2>&1
  sec "Versão instalada"; cat "$CONF_DIR/installed-version" 2>/dev/null; readlink "$PREFIX/current"; cat "$PREFIX/current/VERSION_COMMIT" 2>/dev/null
  sec "Docker"; docker --version 2>&1; docker compose version 2>&1; systemctl is-enabled docker 2>&1; systemctl is-active docker 2>&1
  sec "Container"; docker compose -p "$PROJECT" ps 2>&1; docker inspect --format 'restart={{.HostConfig.RestartPolicy.Name}} readonly={{.HostConfig.ReadonlyRootfs}} user={{.Config.User}} health={{if .State.Health}}{{.State.Health.Status}}{{end}}' "$(docker compose -p "$PROJECT" ps -q 2>/dev/null | head -1)" 2>&1
  sec "Rede (porta deve estar só em 127.0.0.1)"; ss -ltnp 2>/dev/null | grep -E ":${PORT}\b" || echo "porta ${PORT} não está em escuta"
  sec "Health (sem sessão: mínimo)"; curl -s --max-time 5 "http://127.0.0.1:${PORT}/api/health"; echo
  sec "Permissões"; stat -c '%a %U:%G %n' "$DATA_DIR" "$DATA_DIR/ximport.db" "$CONF_DIR/ximport.env" 2>&1
  sec "Token inicial pendente?"; [ -f "$DATA_DIR/bootstrap-token" ] && echo "SIM (administrador ainda não configurado)" || echo "não"
  sec "Backups"; ls -la "$DATA_DIR/backups" 2>&1 | tail -n 10
  sec "Doctor"; bash "$here/doctor.sh" 2>&1
  sec "Log de implantação (últimas 60 linhas)"; tail -n 60 "$LOG_FILE" 2>&1
  sec "Logs do container (últimas 80 linhas)"; docker compose -p "$PROJECT" logs --no-color --tail 80 2>&1
  sec "Executor do sandbox"; systemctl is-enabled ximport-runner 2>&1; systemctl is-active ximport-runner 2>&1; podman --version 2>&1
  sec "Executor: batimento e autoteste de isolamento"; cat "$DATA_DIR/runner/heartbeat.json" 2>&1; echo; cat "$DATA_DIR/runner/selftest.json" 2>&1; echo
  sec "Executor: contêineres (usuário ximport-runner)"; id -u ximport-runner >/dev/null 2>&1 && sudo -u ximport-runner -H env XDG_RUNTIME_DIR="/run/user/$(id -u ximport-runner)" podman ps --all --format '{{.Names}} {{.Status}} {{.Ports}}' 2>&1
  sec "Executor: portas de aplicações (devem estar só em 127.0.0.1)"; ss -ltn 2>/dev/null | grep -E ':(1[89][0-9]{3})\b' || echo "nenhuma aplicação em escuta"
  sec "Executor: releases e últimos resultados"; cat "$DATA_DIR"/runner/releases/*.json 2>&1; for f in $(ls -t "$DATA_DIR"/runner/results/*.json 2>/dev/null | head -5); do echo "--- $f"; grep -E '"(id|kind|mode|state|verified|summary|evidenceSha256)"' "$f"; done
  sec "Executor: log do serviço (últimas 60 linhas)"; journalctl -u ximport-runner --no-pager -n 60 2>&1
} 2>&1 | mask > "$OUT"
chmod 600 "$OUT" 2>/dev/null
echo "Relatório gerado: $OUT (revise antes de compartilhar)."
