#!/usr/bin/env bash
# Desinstalação. Por padrão PRESERVA dados e configuração. --purge-data exige digitar a confirmação (nem --yes dispensa).
#   sudo bash deploy/uninstall.sh --apply [--purge-data]
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"
parse_common "$@"
# Barreira contra variáveis vazias/adulteradas: só remove caminhos que contenham "ximport" e não sejam a raiz.
safe_path() { case "$1" in /|"") return 1;; *ximport*) return 0;; *) return 1;; esac; }
safe_path "$PREFIX" || die "PREFIX inseguro: $PREFIX" 2
confirm "Remover o CBini XImport de $PREFIX? (dados em $DATA_DIR serão $( [ "$PURGE_DATA" = 1 ] && echo APAGADOS || echo preservados ))"
step "1. Backup final"
if [ "$APPLY" = "1" ] && docker compose -p "$PROJECT" ps -q 2>/dev/null | grep -q .; then bash "$here/backup.sh" --apply --yes || warn "Backup final falhou."
else log "  [simulação/sem serviço] bash deploy/backup.sh --apply --yes"; fi
step "2. Parar e remover os containers do XImport (somente o projeto '$PROJECT')"
if [ -f "$PREFIX/current/deploy/compose.yaml" ]; then compose down --remove-orphans; else run docker compose -p "$PROJECT" down --remove-orphans; fi
step "3. Remover o código"
run rm -rf -- "${PREFIX:?}"
step "4. Dados e configuração"
if [ "$PURGE_DATA" = "1" ]; then
  safe_path "$DATA_DIR" && safe_path "$CONF_DIR" || die "Caminho de dados inseguro." 2
  if [ "$APPLY" = "1" ]; then read -r -p "  Digite APAGAR DADOS para remover $DATA_DIR e $CONF_DIR definitivamente: " a; [ "$a" = "APAGAR DADOS" ] || die "Dados preservados." 7; fi
  run rm -rf -- "${DATA_DIR:?}" "${CONF_DIR:?}"
else ok "Preservados: $DATA_DIR e $CONF_DIR (para reinstalar ou restaurar depois)."; fi
ok "Concluído."
