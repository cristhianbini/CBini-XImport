#!/usr/bin/env bash
# Pré-verificação SOMENTE LEITURA da VPS. Não instala, não altera, não precisa de root.
# Saída: 0 = pronto · 1 = há bloqueios · 2 = há avisos.  Uso: bash deploy/preflight.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"; set +e
log "CBini XImport ${XIMPORT_VERSION} — pré-verificação (somente leitura). Log: ${LOG_FILE}"
FAIL=0; WARN=0
f() { bad "$*"; FAIL=$((FAIL+1)); }; w() { warn "$*"; WARN=$((WARN+1)); }
has() { command -v "$1" >/dev/null 2>&1; }
ver() { "$@" 2>/dev/null | head -1; }

step "Sistema"
if [ -r /etc/os-release ]; then . /etc/os-release; ok "Distribuição: ${PRETTY_NAME:-desconhecida}"
  [ "${ID:-}" = "ubuntu" ] && [ "${VERSION_ID:-}" = "24.04" ] || w "Plataforma homologada primeiro: Ubuntu 24.04 LTS (detectado ${ID:-?} ${VERSION_ID:-?})."
else f "Sem /etc/os-release: distribuição não identificada."; fi
arch="$(uname -m)"; case "$arch" in x86_64|aarch64) ok "Arquitetura: $arch";; *) f "Arquitetura não suportada: $arch";; esac
ok "Kernel: $(uname -r)"

step "Recursos"
cpus="$(nproc 2>/dev/null || echo 0)"; [ "$cpus" -ge 2 ] && ok "CPUs: $cpus" || w "CPUs: $cpus (recomendado ≥ 2)"
mem_kb="$(awk '/MemTotal/ {print $2}' /proc/meminfo 2>/dev/null || echo 0)"; mem_mb=$((mem_kb/1024))
if [ "$mem_mb" -ge 3800 ]; then ok "RAM: ${mem_mb} MiB"; elif [ "$mem_mb" -ge 1800 ]; then w "RAM: ${mem_mb} MiB (mínimo 2 GiB; recomendado 4 GiB para builds em sandbox)"; else f "RAM: ${mem_mb} MiB (mínimo 2 GiB)"; fi
target="$(dirname "$DATA_DIR")"; [ -d "$target" ] || target=/
avail_mb="$(df -Pm "$target" 2>/dev/null | awk 'NR==2 {print $4}')"
if [ "${avail_mb:-0}" -ge 20000 ]; then ok "Disco livre em $target: ${avail_mb} MiB"; elif [ "${avail_mb:-0}" -ge 8000 ]; then w "Disco livre: ${avail_mb} MiB (recomendado ≥ 20 GiB)"; else f "Disco livre: ${avail_mb:-?} MiB (mínimo 8 GiB)"; fi

step "Portas (somente leitura)"
if has ss; then
  for p in 80 443 "$PORT"; do if ss -ltnH "sport = :$p" 2>/dev/null | grep -q .; then w "Porta $p já está em uso (possível conflito com serviço existente)."; else ok "Porta $p livre"; fi; done
else w "Comando ss ausente: portas não verificadas."; fi

step "Software"
if has docker; then ok "Docker: $(ver docker --version)"; docker compose version >/dev/null 2>&1 && ok "Docker Compose: $(ver docker compose version)" || w "Docker Compose v2 ausente"
else w "Docker ausente (modalidade padrão proposta: Docker Compose; alternativa: Node 24 + systemd)."; fi
if has node; then nv="$(node -v)"; major="${nv#v}"; major="${major%%.*}"; [ "${major:-0}" -ge 24 ] 2>/dev/null && ok "Node.js: $nv" || w "Node.js $nv (requer ≥ 24 na modalidade sem Docker)"; else w "Node.js ausente (não necessário na modalidade Docker)."; fi
for b in python3 psql redis-server nginx caddy traefik cloudflared git curl; do has "$b" && ok "$b: $(ver $b --version 2>&1 || echo presente)" || log "  · $b: não encontrado"; done
has systemctl && ok "systemd presente" || w "systemd ausente"

step "Serviços existentes (inventário, sem alterar)"
if has systemctl; then for s in nginx apache2 caddy docker postgresql redis-server cloudflared; do systemctl is-active --quiet "$s" 2>/dev/null && w "Serviço ativo: $s (o instalador não deve interferir)"; done; fi
[ -e "$PREFIX" ] && w "$PREFIX já existe (instalação anterior?)" || ok "$PREFIX livre"
[ -e "$DATA_DIR" ] && w "$DATA_DIR já existe (dados preservados em atualização)" || ok "$DATA_DIR livre"

step "Resumo"
log "  bloqueios: $FAIL · avisos: $WARN"
[ "$FAIL" -gt 0 ] && { bad "VPS não atende aos requisitos mínimos."; exit 1; }
[ "$WARN" -gt 0 ] && { warn "Revise os avisos antes de instalar."; exit 2; }
ok "VPS pronta para a instalação."; exit 0
