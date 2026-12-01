#!/usr/bin/env bash
# Instalador do CBini XImport — Ubuntu 24.04 LTS + Docker Compose.
#   Simular:  bash deploy/install.sh
#   Instalar: sudo bash deploy/install.sh --apply
# Idempotente: reexecutar não duplica nada, não sobrescreve configuração nem dados.
# Nunca: senha padrão, porta pública, alteração de firewall/DNS/SSH, remoção de serviços existentes.
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"
parse_common "$@"
RELEASE="$PREFIX/releases/$XIMPORT_VERSION"

step "1. Plataforma e pré-verificação"
if [ "$APPLY" = "1" ]; then
  require_platform
  set +e; XIMPORT_PREFIX="$PREFIX" XIMPORT_DATA="$DATA_DIR" bash "$here/preflight.sh" --for-install; pf=$?; set -e
  [ "$pf" = "1" ] && die "Pré-verificação encontrou bloqueios. Nada foi alterado." 1
  [ "$pf" = "2" ] && confirm "Há avisos na pré-verificação (veja acima). Continuar mesmo assim?"
else
  log "  [simulação] bash deploy/preflight.sh  → bloqueios interrompem; avisos pedem confirmação"
fi
confirm "Instalar o CBini XImport ${XIMPORT_VERSION} em ${PREFIX} (dados em ${DATA_DIR})?"

step "2. Docker Engine e Compose (pacotes oficiais do Ubuntu)"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then ok "Docker e Compose já instalados: $(docker --version 2>/dev/null)"
else
  run apt-get update
  run env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends docker.io docker-compose-v2 curl ca-certificates openssl
fi
if command -v systemctl >/dev/null 2>&1 && ! systemctl is-active --quiet docker 2>/dev/null; then run systemctl enable --now docker; else ok "Serviço docker ativo (ou systemd ausente)"; fi

step "3. Código da versão ${XIMPORT_VERSION}"
if [ -d "$RELEASE" ]; then ok "Release já presente em $RELEASE (mantida)"
else
  run install -d -m 0755 "$PREFIX/releases"
  # Copia o código SEM dados, dependências, builds, Git ou logs (somente o que está versionado no pacote).
  run_sh "tar -C '$SRC_DIR' --exclude=./data --exclude=./node_modules --exclude=./app/dist --exclude=./.git --exclude=./logs --exclude='*.log' -cf - . | (install -d -m 0755 '$RELEASE' && tar -C '$RELEASE' -xf -)"
fi
# Identificação do build: pacotes de `git archive` já trazem VERSION_COMMIT preenchido; em clones, grava o commit aqui.
if grep -q '^\$Format' "$SRC_DIR/VERSION_COMMIT" 2>/dev/null && command -v git >/dev/null 2>&1 && git -C "$SRC_DIR" rev-parse HEAD >/dev/null 2>&1; then
  run_sh "git -C '$SRC_DIR' log -1 --format='%H %cI' > $RELEASE/VERSION_COMMIT"
fi
run ln -sfn "$RELEASE" "$PREFIX/current"

step "4. Dados persistentes (fora do código)"
run install -d -m 0700 "$DATA_DIR" "$DATA_DIR/backups"
run chown -R "$CONTAINER_UID:$CONTAINER_UID" "$DATA_DIR"

step "5. Configuração"
if [ -f "$ENV_FILE" ]; then ok "$ENV_FILE já existe (preservado, nunca sobrescrito)"
else
  run install -d -m 0750 "$CONF_DIR"
  run_sh "sed -e 's/^XIMPORT_AUTH=.*/XIMPORT_AUTH=password/' '$SRC_DIR/deploy/ximport.env.example' > '$ENV_FILE' && chmod 600 '$ENV_FILE'"
fi

step "6. Construção e início (Docker Compose)"
compose build --pull
compose up -d
if wait_health; then ok "Serviço respondendo em 127.0.0.1:${PORT}"
else bad "O serviço não respondeu. Diagnóstico: docker compose -p $PROJECT logs --tail 100"; exit 1; fi
run_sh "echo '$XIMPORT_VERSION' > '$CONF_DIR/installed-version'"

step "7. Primeiro acesso"
if [ "$APPLY" = "1" ] && [ -f "$DATA_DIR/bootstrap-token" ]; then
  # Só na tela (printf), NUNCA via log(): o token não pode ficar gravado no log de implantação.
  printf '  Token de configuração inicial (uso único, 24 h): %s\n' "$(cat "$DATA_DIR/bootstrap-token")"
  log "  O token também está em $DATA_DIR/bootstrap-token (apagado automaticamente após o uso)."
else
  log "  Se ainda não houver administrador, o token estará em $DATA_DIR/bootstrap-token."
fi
cat <<EOF

  O painel escuta SOMENTE em 127.0.0.1:${PORT} (não fica exposto na rede).
  Do seu computador, abra um túnel SSH e acesse http://localhost:${PORT}:
      ssh -L ${PORT}:127.0.0.1:${PORT} <usuario>@<servidor>
  (VirtualBox com NAT: encaminhe a porta 2222→22 e use  ssh -p 2222 -L ${PORT}:127.0.0.1:${PORT} <usuario>@127.0.0.1)
  Diagnóstico a qualquer momento:  sudo bash ${PREFIX}/current/deploy/doctor.sh
EOF
ok "Concluído."
