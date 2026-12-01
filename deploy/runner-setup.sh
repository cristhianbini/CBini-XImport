#!/usr/bin/env bash
# Executor do sandbox (D39/D40) na VM de homologação — Ubuntu 24.04, DEPOIS do install.sh.
#   Simular:   bash deploy/runner-setup.sh
#   Instalar:  sudo bash deploy/runner-setup.sh --apply
#   Remover:   sudo bash deploy/runner-setup.sh --apply --remove   (preserva artefatos, releases e evidências)
# O que faz: Podman rootless + usuário próprio (ximport-runner, sem login) + ACLs mínimas no diretório de dados +
# imagem de build fixada por digest + Node para o executor (extraído da mesma imagem) + serviço systemd + autoteste.
# Nunca: socket Docker/Podman, rodar como root, abrir portas na rede (aplicações só em 127.0.0.1:18000-19999).
here="$(cd "$(dirname "$0")" && pwd)"; source "$here/lib.sh"
REMOVE=0; args=()
for a in "$@"; do if [ "$a" = "--remove" ]; then REMOVE=1; else args+=("$a"); fi; done
parse_common "${args[@]+"${args[@]}"}"

RUNNER_USER="ximport-runner"
RUNNER_HOME="/var/lib/ximport-runner"
IMAGE_TAG="${XIMPORT_RUNNER_IMAGE_TAG:-docker.io/library/node:24-bookworm-slim}"
RUNNER_ENV="$CONF_DIR/runner.env"
NODE_BIN="$PREFIX/bin/node"
UNIT="/etc/systemd/system/ximport-runner.service"
as_runner() { run sudo -u "$RUNNER_USER" -H env XDG_RUNTIME_DIR="/run/user/$(id -u "$RUNNER_USER" 2>/dev/null || echo UID)" "$@"; }

if [ "$REMOVE" = "1" ]; then
  confirm "Remover o executor do sandbox (serviço, contêineres de aplicação e usuário $RUNNER_USER)? Artefatos e evidências em $DATA_DIR/runner são preservados."
  step "Remoção do executor"
  if [ -f "$UNIT" ]; then run systemctl disable --now ximport-runner; run rm -f "$UNIT"; run systemctl daemon-reload; else ok "Serviço não instalado"; fi
  if id "$RUNNER_USER" >/dev/null 2>&1; then
    as_runner podman rm --all --force
    run loginctl disable-linger "$RUNNER_USER"
    run userdel -r "$RUNNER_USER"
  else ok "Usuário $RUNNER_USER não existe"; fi
  run rm -f "$NODE_BIN" "$RUNNER_ENV"
  ok "Executor removido. Pacotes (podman, acl) mantidos."
  exit 0
fi

step "1. Pré-requisitos"
if [ "$APPLY" = "1" ]; then
  require_platform
  [ -f "$PREFIX/current/scripts/runner.ts" ] || die "XImport não instalado em $PREFIX (rode antes: sudo bash deploy/install.sh --apply)." 3
  [ -d "$DATA_DIR" ] || die "Diretório de dados $DATA_DIR ausente." 3
  [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -ge 3500 ] || warn "Menos de 4 GiB de RAM: builds maiores podem falhar por memória."
fi
confirm "Instalar o executor do sandbox (Podman rootless, usuário $RUNNER_USER)?"

step "2. Pacotes (repositório oficial do Ubuntu)"
if command -v podman >/dev/null 2>&1 && command -v setfacl >/dev/null 2>&1 && command -v pasta >/dev/null 2>&1; then ok "podman $(podman --version 2>/dev/null | awk '{print $3}'), acl e passt presentes"
else
  run apt-get update
  run env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends podman uidmap passt slirp4netns acl curl
fi

step "3. Usuário do executor (sem login, com faixa de UIDs para rootless)"
if id "$RUNNER_USER" >/dev/null 2>&1; then ok "$RUNNER_USER já existe"
else run useradd --create-home --home-dir "$RUNNER_HOME" --shell /usr/sbin/nologin --comment "CBini XImport sandbox runner" "$RUNNER_USER"; fi
if [ "$APPLY" = "1" ] && ! grep -q "^$RUNNER_USER:" /etc/subuid; then run usermod --add-subuids 200000-265535 --add-subgids 200000-265535 "$RUNNER_USER"; else ok "Faixa subuid/subgid presente (ou simulação)"; fi
run loginctl enable-linger "$RUNNER_USER"
[ "$APPLY" = "1" ] && for _ in $(seq 1 20); do [ -d "/run/user/$(id -u "$RUNNER_USER")" ] && break; sleep 0.5; done

step "4. Permissões mínimas no diretório de dados (ACL; nenhum acesso ao banco ou à configuração)"
run install -d -m 0770 -o "$CONTAINER_UID" -g "$CONTAINER_UID" "$DATA_DIR/runner" "$DATA_DIR/adapted"
for d in jobs claimed results runs artifacts releases; do run install -d -m 0770 -o "$CONTAINER_UID" -g "$CONTAINER_UID" "$DATA_DIR/runner/$d"; done
run setfacl -m "u:$RUNNER_USER:--x" "$DATA_DIR"
run setfacl -R -m "u:$RUNNER_USER:rwX,u:$CONTAINER_UID:rwX,m::rwx,d:u:$RUNNER_USER:rwX,d:u:$CONTAINER_UID:rwX,d:m::rwx" "$DATA_DIR/runner"
run setfacl -R -m "u:$RUNNER_USER:rX,d:u:$RUNNER_USER:rX" "$DATA_DIR/adapted"

step "5. Imagem de build (baixada uma vez; o executor usa --pull=never e a referência por digest)"
as_runner podman pull "$IMAGE_TAG"
DIGEST="sha256:SIMULACAO"
if [ "$APPLY" = "1" ]; then DIGEST="$(sudo -u "$RUNNER_USER" -H env XDG_RUNTIME_DIR="/run/user/$(id -u "$RUNNER_USER")" podman image inspect --format '{{.Digest}}' "$IMAGE_TAG")"; fi
IMAGE_REF="${IMAGE_TAG}@${DIGEST}"
ok "Imagem fixada: $IMAGE_REF"

step "6. Node 24 para o executor (extraído da mesma imagem; sem repositórios extras)"
if [ -x "$NODE_BIN" ] && "$NODE_BIN" --version 2>/dev/null | grep -q '^v24\.'; then ok "$NODE_BIN $("$NODE_BIN" --version)"
else
  run install -d -m 0755 "$PREFIX/bin"
  as_runner podman create --name ximport-node-extract "$IMAGE_REF"
  as_runner podman cp ximport-node-extract:/usr/local/bin/node "$RUNNER_HOME/node"
  as_runner podman rm ximport-node-extract
  run install -m 0755 -o root -g root "$RUNNER_HOME/node" "$NODE_BIN"
  run rm -f "$RUNNER_HOME/node"
  [ "$APPLY" = "1" ] && { "$NODE_BIN" --version | grep -q '^v24\.' || die "Node extraído não executa neste sistema." 8; }
fi

step "7. Configuração e serviço"
run_sh "umask 027; printf '%s\n' 'XIMPORT_DATA_DIR=$DATA_DIR' 'XIMPORT_RUNNER_IMAGE=$IMAGE_REF' > '$RUNNER_ENV' && chgrp '$RUNNER_USER' '$RUNNER_ENV'"
run_sh "cat > '$UNIT' <<'UNIT'
[Unit]
Description=CBini XImport — executor do sandbox (Podman rootless)
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=$RUNNER_USER
EnvironmentFile=$RUNNER_ENV
Environment=XDG_RUNTIME_DIR=/run/user/%U HOME=$RUNNER_HOME
WorkingDirectory=$PREFIX/current
ExecStart=$NODE_BIN --disable-warning=ExperimentalWarning scripts/runner.ts watch
Restart=on-failure
RestartSec=5
# Podman rootless usa newuidmap (setuid): NoNewPrivileges precisa ficar desligado NO SERVIÇO; cada contêiner roda com no-new-privileges.
ProtectSystem=full
PrivateTmp=yes
ProtectKernelTunables=yes
ProtectControlGroups=no

[Install]
WantedBy=multi-user.target
UNIT"
run systemctl daemon-reload

step "8. Verificação e autoteste de isolamento (contêineres reais)"
as_runner env XIMPORT_DATA_DIR="$DATA_DIR" XIMPORT_RUNNER_IMAGE="$IMAGE_REF" "$NODE_BIN" --disable-warning=ExperimentalWarning "$PREFIX/current/scripts/runner.ts" doctor
if [ "$APPLY" = "1" ]; then
  if sudo -u "$RUNNER_USER" -H env XDG_RUNTIME_DIR="/run/user/$(id -u "$RUNNER_USER")" XIMPORT_DATA_DIR="$DATA_DIR" XIMPORT_RUNNER_IMAGE="$IMAGE_REF" "$NODE_BIN" --disable-warning=ExperimentalWarning "$PREFIX/current/scripts/runner.ts" selftest; then ok "Autoteste de isolamento aprovado"
  else die "Autoteste de isolamento REPROVADO: o serviço NÃO foi ativado. Envie a saída acima (e $DATA_DIR/runner/selftest.json)." 9; fi
else log "  [simulação] node scripts/runner.ts selftest  → só ativa o serviço se TODAS as barreiras segurarem"; fi
run systemctl enable --now ximport-runner
cat <<EOF

  Executor ativo. O painel (aba "Adaptação e implantação") passa a mostrar "Executor conectado".
  Aplicações implantadas escutam SOMENTE em 127.0.0.1:18000-19999 da VM; acesse por túnel SSH, por exemplo:
      ssh -p 2222 -L 18001:127.0.0.1:18001 <usuario>@127.0.0.1
  Logs:  journalctl -u ximport-runner -f        Autoteste: $DATA_DIR/runner/selftest.json
EOF
ok "Concluído."
