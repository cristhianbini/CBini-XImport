#!/usr/bin/env bash
# Funções comuns dos scripts de implantação do CBini XImport.
#
# Padrão de segurança: TODO comando que altera o sistema passa por `run`. Em --dry-run (padrão) ele só imprime;
# em --apply executa. Assim a simulação percorre exatamente a mesma lógica da execução real.
# --apply exige root e confirmação (ou --yes). Nada aqui toca firewall, DNS, SSH ou serviços que não sejam do XImport.
set -euo pipefail

XIMPORT_VERSION="0.6.1"
PREFIX="${XIMPORT_PREFIX:-/opt/ximport}"
DATA_DIR="${XIMPORT_DATA:-/var/lib/ximport}"
CONF_DIR="${XIMPORT_CONF:-/etc/ximport}"
ENV_FILE="${CONF_DIR}/ximport.env"
PORT="${XIMPORT_PORT:-8787}"
CONTAINER_UID="${XIMPORT_CONTAINER_UID:-1000}"   # usuário "node" da imagem oficial
PROJECT="ximport"
APPLY=0; YES=0; FORCE_PLATFORM=0; PURGE_DATA=0; ARG_FILE=""
LOG_FILE="${XIMPORT_INSTALL_LOG:-/var/log/ximport-deploy.log}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -t 1 ]; then C_OK=$'\e[32m'; C_WARN=$'\e[33m'; C_BAD=$'\e[31m'; C_DIM=$'\e[2m'; C_0=$'\e[0m'; else C_OK=; C_WARN=; C_BAD=; C_DIM=; C_0=; fi
_logfile() { if [ "$APPLY" = "1" ]; then printf '%s %s\n' "$(date -Is)" "$*" >> "$LOG_FILE" 2>/dev/null || true; fi; }
log()  { printf '%s\n' "$*"; _logfile "$*"; }
ok()   { log "  ${C_OK}✔${C_0} $*"; }
warn() { log "  ${C_WARN}!${C_0} $*"; }
bad()  { log "  ${C_BAD}✖${C_0} $*"; }
step() { log ""; log "▸ $*"; }
die()  { bad "$1"; exit "${2:-1}"; }

# Executa (--apply) ou apenas mostra (--dry-run) um comando que altera o sistema.
run() {
  if [ "$APPLY" = "1" ]; then _logfile "exec: $*"; "$@"; else printf '  %s[simulação]%s %s\n' "$C_DIM" "$C_0" "$*"; fi
}
# Variante para trechos com pipes/redirecionamentos (string avaliada por bash -c somente em --apply).
run_sh() {
  if [ "$APPLY" = "1" ]; then _logfile "exec: $1"; bash -c "$1"; else printf '  %s[simulação]%s %s\n' "$C_DIM" "$C_0" "$1"; fi
}

require_root() { [ "$(id -u)" -eq 0 ] || die "Este comando precisa ser executado como root (use sudo)." 4; }

require_platform() {
  [ -r /etc/os-release ] || die "Distribuição não identificada." 5
  # shellcheck disable=SC1091
  . /etc/os-release
  if [ "${ID:-}" != "ubuntu" ] || [ "${VERSION_ID:-}" != "24.04" ]; then
    [ "$FORCE_PLATFORM" = "1" ] && warn "Plataforma ${ID:-?} ${VERSION_ID:-?} não homologada (--force-platform)." || die "Plataforma homologada: Ubuntu 24.04 LTS (detectado ${ID:-?} ${VERSION_ID:-?}). Use --force-platform por sua conta." 5
  fi
}

confirm() {
  [ "$APPLY" = "1" ] || return 0
  [ "$YES" = "1" ] && return 0
  [ -t 0 ] || die "Confirmação necessária: execute em terminal interativo ou use --yes." 6
  read -r -p "  $1 [digite SIM para continuar] " ans
  [ "$ans" = "SIM" ] || die "Cancelado pelo operador." 7
}

compose() { run docker compose -p "$PROJECT" -f "$PREFIX/current/deploy/compose.yaml" --env-file "$ENV_FILE" "$@"; }

wait_health() {
  [ "$APPLY" = "1" ] || { printf '  %s[simulação]%s aguardar http://127.0.0.1:%s/api/health (até 180 s)\n' "$C_DIM" "$C_0" "$PORT"; return 0; }
  for _ in $(seq 1 90); do curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1 && return 0; sleep 2; done
  return 1
}

usage() {
  cat <<EOF
Uso: $(basename "$0") [--dry-run | --apply] [--yes] [--force-platform] [opções do script]
  --dry-run   (padrão) mostra exatamente o que seria feito, sem alterar nada
  --apply     executa (requer root e confirmação; --yes dispensa a confirmação interativa)
EOF
}

parse_common() {
  while [ $# -gt 0 ]; do
    case "$1" in
      --dry-run) APPLY=0 ;;
      --apply) APPLY=1 ;;
      --yes|-y) YES=1 ;;
      --force-platform) FORCE_PLATFORM=1 ;;
      --purge-data) PURGE_DATA=1 ;;
      --file) ARG_FILE="${2:-}"; shift ;;
      --source) SRC_DIR="$(cd "${2:?}" && pwd)"; shift ;;
      -h|--help) usage; exit 0 ;;
      *) die "Opção desconhecida: $1" 2 ;;
    esac
    shift
  done
  if [ "$APPLY" = "1" ]; then
    require_root
    mkdir -p "$(dirname "$LOG_FILE")" && touch "$LOG_FILE" && chmod 600 "$LOG_FILE"
    log "CBini XImport ${XIMPORT_VERSION} — $(basename "$0") EXECUTANDO. Log: ${LOG_FILE}"
  else
    log "CBini XImport ${XIMPORT_VERSION} — $(basename "$0") em SIMULAÇÃO (nada será alterado; use --apply para executar)."
  fi
}
