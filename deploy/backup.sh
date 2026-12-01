#!/usr/bin/env bash
# Backup verificado do banco (API online do SQLite, seguro com o serviço no ar) + snapshots (imutáveis) + retenção.
#   sudo bash deploy/backup.sh --apply
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"
parse_common "$@"
TS="$(date +%Y%m%d-%H%M%S)"
step "1. Banco administrativo"
compose exec -T ximport node --disable-warning=ExperimentalWarning scripts/backup.ts
step "2. Verificação do backup"
if [ "$APPLY" = "1" ]; then
  last="$(ls -1t "$DATA_DIR"/backups/ximport-*.db | head -1)"; [ -n "$last" ] || die "Backup não encontrado." 1
  compose exec -T ximport node --disable-warning=ExperimentalWarning scripts/admin.ts verify-backup "/data/backups/$(basename "$last")"
else log "  [simulação] verificar integrity_check do backup mais recente"; fi
step "3. Snapshots (endereçados por hash; cópia a quente é segura)"
run_sh "tar -C '$DATA_DIR' -czf '$DATA_DIR/backups/snapshots-$TS.tar.gz' snapshots && chmod 600 '$DATA_DIR/backups/snapshots-$TS.tar.gz'"
step "4. Retenção (14 bancos e 7 pacotes de snapshots mais recentes)"
run_sh "ls -1t '$DATA_DIR'/backups/ximport-*.db 2>/dev/null | tail -n +15 | xargs -r rm -f --"
run_sh "ls -1t '$DATA_DIR'/backups/snapshots-*.tar.gz 2>/dev/null | tail -n +8 | xargs -r rm -f --"
ok "Backup concluído em $DATA_DIR/backups. Copie-o também para fora do servidor."
