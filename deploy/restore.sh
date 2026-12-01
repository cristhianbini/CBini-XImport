#!/usr/bin/env bash
# Restauração de um backup do banco. O banco atual é PRESERVADO como pre-restore-<data>.db; falha ⇒ volta ao anterior.
#   sudo bash deploy/restore.sh --apply --file /var/lib/ximport/backups/ximport-....db
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"
parse_common "$@"
[ -n "$ARG_FILE" ] || die "Informe o backup com --file <arquivo.db>." 2
if [ "$APPLY" = "1" ]; then [ -f "$ARG_FILE" ] || die "Arquivo não encontrado: $ARG_FILE" 2; fi
TS="$(date +%Y%m%d-%H%M%S)"; PRE="$DATA_DIR/backups/pre-restore-$TS.db"
confirm "Restaurar $ARG_FILE? O banco atual será guardado em $PRE."
step "1. Parar o serviço";        compose stop
step "2. Preservar o banco atual"
run mv "$DATA_DIR/ximport.db" "$PRE"
run_sh "for x in -wal -shm; do [ -f '$DATA_DIR/ximport.db'\$x ] && mv '$DATA_DIR/ximport.db'\$x '$PRE'\$x; done; true"
step "3. Restaurar";               run install -m 0600 -o "$CONTAINER_UID" -g "$CONTAINER_UID" "$ARG_FILE" "$DATA_DIR/ximport.db"
step "4. Iniciar e verificar";     compose start
if wait_health && compose exec -T ximport node --disable-warning=ExperimentalWarning scripts/admin.ts verify-backup /data/ximport.db; then ok "Restauração concluída. Anterior preservado em $PRE."
else
  bad "Verificação falhou — voltando ao banco anterior."
  compose stop; run mv "$PRE" "$DATA_DIR/ximport.db"; compose start; exit 1
fi
