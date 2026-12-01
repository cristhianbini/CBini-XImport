#!/usr/bin/env bash
# Atualização sem perda de dados: backup obrigatório → nova release ao lado da atual → troca → verificação → rollback automático.
#   Na pasta do código NOVO:  sudo bash deploy/update.sh --apply
# As migrations são aditivas: a versão anterior continua lendo o banco em caso de rollback.
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"
parse_common "$@"
NEW="$PREFIX/releases/$XIMPORT_VERSION"
if [ "$APPLY" = "1" ]; then [ -f "$CONF_DIR/installed-version" ] || die "XImport não instalado (use install.sh)." 3; fi
CUR_VER="$(cat "$CONF_DIR/installed-version" 2>/dev/null || echo '?')"; PREV="$(readlink "$PREFIX/current" 2>/dev/null || echo '')"
log "  Versão instalada: $CUR_VER → nova: $XIMPORT_VERSION"
confirm "Atualizar para $XIMPORT_VERSION (com backup prévio)?"
step "1. Backup obrigatório"
if [ "$APPLY" = "1" ]; then bash "$here/backup.sh" --apply --yes || die "Backup falhou; atualização cancelada (nada foi alterado)." 1
else log "  [simulação] bash deploy/backup.sh --apply --yes  (falha ⇒ atualização cancelada)"; fi
step "2. Nova release ao lado da atual"
if [ -d "$NEW" ] && [ "$NEW" != "$PREV" ]; then ok "Release $XIMPORT_VERSION já copiada"
elif [ "$NEW" = "$PREV" ]; then warn "Esta versão já é a atual; reconstruindo."
else run_sh "tar -C '$SRC_DIR' --exclude=./data --exclude=./node_modules --exclude=./app/dist --exclude=./.git --exclude=./logs -cf - . | (install -d -m 0755 '$NEW' && tar -C '$NEW' -xf -)"; fi
# Identificação do build: pacotes de `git archive` já trazem VERSION_COMMIT preenchido; em clones, grava o commit aqui.
if grep -q '^\$Format' "$SRC_DIR/VERSION_COMMIT" 2>/dev/null && command -v git >/dev/null 2>&1 && git -C "$SRC_DIR" rev-parse HEAD >/dev/null 2>&1; then
  run_sh "git -C '$SRC_DIR' log -1 --format='%H %cI' > $NEW/VERSION_COMMIT"
fi
step "3. Troca e reinício"
run ln -sfn "$NEW" "$PREFIX/current"
compose build --pull
compose up -d
step "4. Verificação"
if wait_health; then run_sh "echo '$XIMPORT_VERSION' > '$CONF_DIR/installed-version'"; ok "Atualizado para $XIMPORT_VERSION."
else
  bad "Nova versão não respondeu — rollback para ${PREV:-anterior}."
  [ -n "$PREV" ] || die "Sem release anterior registrada. Restaure com restore.sh." 1
  run ln -sfn "$PREV" "$PREFIX/current"; compose build; compose up -d
  wait_health && warn "Versão anterior restabelecida. Se necessário: restore.sh --apply --file <último backup>." || die "Rollback não respondeu. Use restore.sh e doctor.sh." 1
  exit 1
fi
