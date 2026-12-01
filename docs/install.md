# Instalação e homologação — Ubuntu Server 24.04 LTS

> Estado 0.6.1: scripts **validados por testes automatizados e simulação**; **nenhuma instalação real homologada ainda**. A primeira homologação será feita pelo fundador numa VM VirtualBox (este roteiro). Ubuntu 26.04: avaliação futura.
> Regra: `--apply` **somente** na VM/servidor de homologação — nunca no ambiente de desenvolvimento.

## 1. Requisitos
| | Mínimo | Recomendado (VirtualBox) |
|---|---|---|
| Sistema | Ubuntu Server 24.04 LTS (64 bits) | idem |
| CPU | 2 vCPU | 4 vCPU |
| RAM | 4 GiB (XImport + executor do sandbox) | 8 GiB |
| Disco | 20 GiB livres | 60 GiB dinâmico |
| Rede | saída para o arquivo do Ubuntu, Docker Hub (`node:24-bookworm-slim`) e registro npm (build da imagem do XImport) | NAT |

O XImport não depende do OpenCode, do ambiente de desenvolvimento da CBini nem de outros sistemas.

## 2. Componentes instalados
| Componente | Onde roda | Script |
|---|---|---|
| XImport (painel + API) | contêiner Docker Compose, `127.0.0.1:8787`, somente leitura, sem capabilities | `deploy/install.sh` |
| Executor do sandbox | host, usuário `ximport-runner`, Podman rootless, serviço `ximport-runner` | `deploy/runner-setup.sh` |
| Aplicações implantadas | contêineres rootless do executor, `127.0.0.1:18000–19999` | painel → Adaptação e implantação |
Dados: `/var/lib/ximport` · configuração: `/etc/ximport` · código: `/opt/ximport/releases/<versão>` (link `current`) · log: `/var/log/ximport-deploy.log`.

## 3. Operação
| Ação | Comando |
|---|---|
| Diagnóstico (somente leitura) | `sudo bash /opt/ximport/current/deploy/doctor.sh` |
| Backup verificado | `sudo bash /opt/ximport/current/deploy/backup.sh --apply` |
| Restaurar | `sudo bash /opt/ximport/current/deploy/restore.sh --apply --file /var/lib/ximport/backups/<arquivo>.db` |
| Atualizar (na pasta do código novo) | `sudo bash deploy/update.sh --apply` — backup obrigatório, troca de release, rollback se o health falhar |
| Desinstalar (preserva dados) | `sudo bash /opt/ximport/current/deploy/uninstall.sh --apply` (`--purge-data` + digitar `APAGAR DADOS` apaga) |
| Executor: estado / logs / autoteste | `systemctl status ximport-runner` · `journalctl -u ximport-runner -f` · `/var/lib/ximport/runner/selftest.json` |
| Executor: remover | `sudo bash /opt/ximport/current/deploy/runner-setup.sh --apply --remove` |
| Senha esquecida / conta bloqueada | `sudo docker compose -p ximport exec ximport node scripts/admin.ts reset-password <email>` · `… unlock <email>` |
| Evidências | `sudo bash /opt/ximport/current/deploy/collect-evidence.sh ~/ximport-evidencias.txt` |

## 4. Roteiro completo de homologação (copiar e colar)
Registre o resultado de cada fase (OK/FALHA + observação) na tabela do §5. Em caso de falha, **não contorne proteções**: colete as evidências e devolva.

### Fase A — Preparar a VM (VirtualBox)
1. Nova VM: Linux / Ubuntu 64-bit, 4 vCPU, 8 GiB, VDI dinâmico de 60 GiB, rede **NAT**.
2. Instale o Ubuntu Server 24.04 LTS com **OpenSSH server**; crie seu usuário (não use root). Depois: `sudo apt update && sudo apt -y full-upgrade && sudo reboot`.
3. Rede → Avançado → Redirecionamento de portas: `SSH`, TCP, hospedeiro `2222` → convidado `22`.
4. Do seu computador: `ssh -p 2222 <usuario-vm>@127.0.0.1`.
5. **Tire um snapshot da VM** ("limpa") para repetir do zero.

### Fase B — Obter o código e o app de referência (na VM)
Repositório público (após a publicação):
```
git clone https://github.com/cristhianbini/ximport.git ~/ximport && cd ~/ximport
git checkout v0.6.1 && git log -1 --format='%H %cI'
```
Alternativa sem Git (pacote gerado no ambiente de desenvolvimento): `git archive --format=tar.gz -o ximport.tar.gz v0.6.1`, copie por `scp -P 2222` e extraia com `mkdir -p ~/ximport && tar -xzf ximport.tar.gz -C ~/ximport`.
ZIP do app fictício (para importar pelo painel; copie-o depois para o seu computador com `scp -P 2222 <usuario-vm>@127.0.0.1:reference-app.zip .`):
```
cd ~/ximport/examples && python3 -m zipfile -c ~/reference-app.zip reference-app/ && cd ~/ximport
```

### Fase C — Instalação automática do XImport
```
bash deploy/preflight.sh                # 0 = pronto · 2 = avisos · 1 = bloqueios
bash deploy/install.sh                  # SIMULAÇÃO: confira o plano
sudo bash deploy/install.sh --apply     # anote o TOKEN de configuração inicial exibido
sudo bash /opt/ximport/current/deploy/doctor.sh
sudo bash deploy/install.sh --apply     # reexecução: nada deve mudar (idempotência)
```
Evidência: `doctor.sh` verde; `ss -ltn | grep 8787` mostra **só** `127.0.0.1:8787`.

### Fase D — Autenticação
1. No seu computador (outro terminal): `ssh -p 2222 -N -L 8787:127.0.0.1:8787 <usuario-vm>@127.0.0.1` → abra `http://localhost:8787`.
2. **Configuração inicial**: cole o token, informe nome, e-mail e senha forte (≥ 12 caracteres, 3 tipos). O token é de uso único.
3. Sair e entrar novamente; 5 senhas erradas devem bloquear a conta (desbloqueio: `admin.ts unlock`).
4. Sem sessão, `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/api/projects` na VM deve retornar `401`.

### Fase E — Sandbox Podman rootless
```
bash deploy/runner-setup.sh                   # SIMULAÇÃO
sudo bash deploy/runner-setup.sh --apply      # instala; roda doctor + AUTOTESTE; só ativa se todas as barreiras segurarem
systemctl status ximport-runner --no-pager
sudo cat /var/lib/ximport/runner/selftest.json
```
Evidência: autoteste com as 4 sondas **OK** (rede/DNS bloqueados, raiz somente leitura, sem capabilities, sem socket; memória contida; PIDs contidos; tempo limite). No painel (aba **Adaptação e implantação** de qualquer projeto): "Executor conectado … rootless: sim".
Se o autoteste falhar (ex.: `newuidmap`/userns negado pelo AppArmor): **não desative proteções**; colete as evidências (Fase K) e devolva.

### Fase F — Importação e análise
1. Painel → Importar → ZIP `reference-app.zip`, nome **"Pedido Fácil"**. Importação concluída (progresso real por etapa).
2. Projeto → Resumo/Diagnóstico: stack estática; variável `PUBLIC_APP_TITLE` (pública); nenhuma credencial; aba Plano com o plano.
3. Opcional: importar `https://github.com/octocat/Hello-World` (repositório público) e conferir a detecção de duplicidade ao repetir.

### Fase G — Adaptação, build e testes reais
1. Aba **Adaptação e implantação**: prontidão toda verde → `PUBLIC_APP_TITLE` = `Pedido Fácil v1` → **Gerar versão adaptada** → **Ver o que mudou** (`index.html` sem `gptengineer.js`; `.env.production`; relatório).
2. **Simular build**: 3 fases com o comando `podman run … --network=none --read-only --cap-drop=ALL …` (nada executado).
3. **Solicitar build real** → **Aprovar execução real** → aguardar: install/build/test com `exit 0`, todas as verificações OK, selo **Verificado**, hash do artefato e da evidência. Abra os logs de cada fase.

### Fase H — Implantação e validação funcional
1. No job verificado: **Simular implantação** → **Solicitar implantação em homologação** → **Aprovar**. Resultado **Verificado**; painel mostra "Em homologação" com `http://127.0.0.1:180xx/`; aba **Evolução** mostra marco **Homologado**.
2. No seu computador: `ssh -p 2222 -N -L 180xx:127.0.0.1:180xx <usuario-vm>@127.0.0.1` → `http://localhost:180xx`.
3. Valide: título **"Pedido Fácil v1"**; 2 × R$ 19,90 = **R$ 39,80**; cupom `CBINI10` aplica 10 %; rodapé com versão e horário do build; `http://localhost:180xx/__ximport/health` informa o mesmo hash do artefato mostrado no painel.

### Fase I — Segunda versão e rollback
1. Gere nova adaptação com `Pedido Fácil v2` → build real → implantação. A página mostra **v2**.
2. **Solicitar rollback** → Aprovar → a página volta a **v1**; job Verificado.

### Fase J — Recuperação após reinicialização
```
sudo reboot
```
Após voltar: o painel abre (contêiner `restart: unless-stopped`); `journalctl -u ximport-runner -b | grep release` mostra "release … restaurada"; a aplicação responde com **v1**. Faça também `backup.sh --apply`, altere algo e `restore.sh --apply` para provar a restauração.

### Fase K — Ativação controlada dos agentes de IA (somente após autorização)
Pré-requisitos decididos pelo fundador: provedor, modelo, chave de API própria, orçamento. Procedimento: `docs/ai-activation.md` §6 (OpenCode dedicado na VM com usuário próprio e diretório vazio; `XIMPORT_ENGINE_EXECUTION=enabled`; tetos de custo). Execute **apenas** a tarefa T01 (Analista, somente leitura) de uma missão do projeto "Pedido Fácil" e confira consumo, eventos, entregável, permissão negada e cancelamento. Sem autorização, registre "não executada".

### Fase L — Evidências e encerramento
```
sudo bash /opt/ximport/current/deploy/collect-evidence.sh ~/ximport-evidencias.txt
```
Revise o arquivo (segredos são mascarados) e devolva-o com a tabela do §5. Opcional: `uninstall.sh --apply` preserva `/var/lib/ximport`; reinstalar recupera os dados; depois restaure o snapshot "limpa" da VM e repita com `--purge-data`.

## 5. Registro da homologação
| Fase | Comprova | Resultado | Observação |
|---|---|---|---|
| C | instalação automática, idempotência, loopback | | |
| D | autenticação, bloqueio, API fechada sem sessão | | |
| E | sandbox Podman rootless + autoteste | | |
| F | importação e análise | | |
| G | adaptação, build e testes reais verificados | | |
| H | implantação e validação funcional | | |
| I | segunda versão e rollback | | |
| J | recuperação após reinício; backup/restore | | |
| K | IA controlada (se autorizada) | | |
| L | relatório de evidências | | |
A homologação só é considerada concluída com este registro e `ximport-evidencias.txt`. Até lá, toda documentação deve continuar dizendo "não homologado".
