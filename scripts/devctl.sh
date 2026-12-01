#!/usr/bin/env bash
# Controle da instância de DESENVOLVIMENTO do XImport (esta VPS). Não usa systemd, Docker, SSH nem Cloudflare.
#   bash scripts/devctl.sh status     → processo, versão/commit em execução, painel atualizado?
#   bash scripts/devctl.sh start      → inicia em segundo plano (sobrevive ao fechamento do terminal)
#   bash scripts/devctl.sh stop       → encerra a instância iniciada por este script
#   bash scripts/devctl.sh restart    → stop + build do painel + start
#   bash scripts/devctl.sh logs       → últimas linhas do log
# Produção usa deploy/ (Docker Compose), nunca este script.
set -uo pipefail
cd "$(dirname "$0")/.."
PORT="${XIMPORT_PORT:-8787}"; RUN=data/run; PIDF="$RUN/ximport.pid"; LOG=logs/ximport.log
mkdir -p "$RUN" logs
alive() { [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; }
health() { curl -fsS --max-time 3 "http://127.0.0.1:${PORT}/api/health" 2>/dev/null; }

status() {
  if alive; then echo "processo: em execução (PID $(cat "$PIDF"), iniciado por devctl)"; else echo "processo devctl: nenhum (pode haver instância iniciada manualmente)"; fi
  h="$(health)"; if [ -z "$h" ]; then echo "porta $PORT: sem resposta"; return 1; fi
  node -e '
    const h = JSON.parse(process.argv[1]); const head = process.argv[2];
    console.log(`em execução: v${h.version} · regras ${h.rulesVersion ?? "?"} · commit ${h.build?.server?.commit?.slice(0, 7) ?? "?"} · acesso ${h.authMode ?? "?"}`);
    if (h.build && head && h.build.server.commit && h.build.server.commit !== head) console.log(`ATENÇÃO: o código no disco (${head.slice(0, 7)}) é mais novo que o em execução — reinicie com: bash scripts/devctl.sh restart`);
    if (h.build && h.build.uiMatches === false) console.log("ATENÇÃO: painel (app/dist) desatualizado — rode: npm run build:app e recarregue o navegador");
    if (!h.build) console.log("(a instância em execução é anterior à 0.5 e não informa o commit)");
  ' "$h" "$(git rev-parse HEAD 2>/dev/null || true)"
  echo "acesso: http://localhost:${PORT} (do seu computador: ssh -N -L ${PORT}:127.0.0.1:${PORT} <usuario>@<vps>)"
}
start() {
  if alive || health >/dev/null; then echo "Já existe uma instância respondendo na porta $PORT."; status; return 1; fi
  nohup node --disable-warning=ExperimentalWarning scripts/start.ts >> "$LOG" 2>&1 &
  echo $! > "$PIDF"
  for _ in $(seq 1 30); do health >/dev/null && { status; return 0; }; sleep 1; done
  echo "Não respondeu em 30 s. Veja: bash scripts/devctl.sh logs"; return 1
}
stop() {
  if ! alive; then echo "Nenhuma instância iniciada por devctl. (Instâncias manuais: encerre no terminal de origem.)"; return 0; fi
  kill "$(cat "$PIDF")"; for _ in $(seq 1 20); do alive || break; sleep 0.5; done
  rm -f "$PIDF"; echo "Encerrado."
}
case "${1:-status}" in
  status) status ;; start) start ;; stop) stop ;;
  restart) stop; npm run build:app && start ;;
  logs) tail -n "${2:-80}" "$LOG" ;;
  *) echo "Uso: bash scripts/devctl.sh status|start|stop|restart|logs [n]"; exit 2 ;;
esac
