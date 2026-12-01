# Arquitetura — CBini XImport

> Estado em **0.6.1**. Marcadores: **[implementado]** existe e é testado; **[planejado]** não existe em código (proposta sujeita a aprovação, `docs/decisions.md`). Estado de homologação: `docs/status.md`.

## 1. Visão geral (implementado)
```
Navegador (painel React, loopback/túnel)
   │  HTTP JSON (contrato tipado api/contract.ts) · polling de progresso
   ▼
api/ (Fastify) ── auth (local | Cloudflare Access, falha fechada) ── rate limit ── CSP/noindex
   │ escrita                                  │ leitura (api/views.ts, sempre por snapshot_id)
   ▼                                          ▼
jobs/ ImportQueue (concorrência 1) ──► safe/ (download GitHub público, extração ZIP validada)
   │                                          │
   ▼                                          ▼
scan/ (estático, offline) ──► db/ SQLite (projetos, versões, análises, auditoria) ◄── data/snapshots/<hash> (imutável)
   │
   ▼
adapt/ (prontidão + transformações) ──► data/adapted/<hash> (versão adaptada imutável)
   │ api/adaptation.ts só ENFILEIRA (aprovação de admin para execução real)
   ▼
data/runner/{jobs,claimed,results,runs,artifacts,releases}  ◄──►  scripts/runner.ts (processo separado no host da VM)
                                                                   └─ sandbox/policy.ts → podman run rootless (build · testes · aplicação)
```
- **Monólito modular** em TypeScript + **executor separado**. Núcleo (`safe scan db jobs engine adapt freevalue`) sem dependências externas; `sandbox/` sem dependências externas e com processos só em `sandbox/podman.ts`; a API nunca cria processos (regras em `tests/arch`).
- **Fluxo de importação:** `POST` → `202 {importId}` → fila → `fetching → validating → extracting → scanning → reporting → completed|failed|rejected`; cada transição é gravada em `import_steps` com horário. A UI consulta `GET /api/imports/:id` a cada 1 s (recuo até 5 s em falha de rede).
- **Versões:** `projects.current_snapshot_id` aponta a versão vigente; snapshots anteriores permanecem (rollback = trocar o ponteiro, auditado). Snapshots são deduplicados por conteúdo no disco; cada projeto tem suas próprias linhas de análise.
- **Duplicidade:** chave de origem (`github:dono/repo`, case-insensitive), SHA-256 do arquivo enviado e hash do conteúdo. Verificada no navegador (antes do envio) e no servidor (barreira final).

## 2. Modelo de dados (SQLite)
Migrations aditivas `0001`–`0006` (versões, autenticação/projetos, engenharia, evolução, adaptação/jobs do sandbox). Principais relações:
`projects 1─N snapshots 1─N {files, dependencies, findings, env_refs, diagnostics 1─1 plans 1─N plan_steps}` · `imports 1─N import_steps` · `audit_events` (append-only, hash encadeado) · `settings` (escopo global/ambiente/projeto).
**Regra de isolamento:** toda leitura de análise parte de `(project_id → snapshot_id)`; o plano é ligado por `plans.diagnostic_id`. Regressão coberta por `tests/api` ("ISOLAMENTO").

## 3. Analisador (scan/)
| Módulo | Produz |
|---|---|
| `classify` | categoria/linguagem por arquivo; leitura de texto com orçamento (1 MiB/arquivo, 64 MiB total) |
| `deps` | manifestos, lockfiles, scripts de ciclo de vida, dependências fora do registro |
| `stack` | frameworks declarados, papéis (frontend/backend/banco), sinais Lovable |
| `arch` | **renderização** (spa/ssr/ssg/hybrid/static/api_only/unknown) e detecções com evidência/confiança/base; hosts externos (subdomínio Supabase mascarado) |
| `tech` | inventário de tecnologias: versão, categoria, pacotes, arquivos que importam, portabilidade, esforço, risco |
| `supabase` | auth, dados/RLS/RPC, storage, realtime, functions, SQL |
| `env`, `secrets` | nomes de variáveis com classificação; credenciais com classe — sem valores |
| `diagnose`, `plan`, `report` | capacidades × Modalidade A, plano em fases, relatório Markdown |
Regras versionadas (`RULES_VERSION`). Projetos antigos podem ser **reanalisados** sobre o mesmo snapshot (verificado antes da leitura).

## 4. Memória compartilhada e continuidade **[implementado na forma do §5: memória versionada no banco; proposta original abaixo, mantida como referência]**
O conhecimento pertence ao **projeto**, não ao modelo.
- **XImport (este repositório):** `AGENTS.md`, `docs/*` (como hoje).
- **Por projeto importado:** área própria `data/projects/<id>/memory/` — nunca dentro do snapshot nem sobrescrevendo docs do projeto:
  `briefing.md · scope.md · architecture.md · decisions.md · migration.md · deployment.md · testing.md · handoff.md · journal.jsonl`.
  O `journal.jsonl` (append-only) registra por tarefa: agente, modelo, missão, arquivos alterados, decisões, testes, duração, consumo — base da futura tela "Histórico de engenharia".
- Arquivos de memória são versionados junto com a versão do projeto (snapshot) a que se referem.
- **Instruções do projeto importado são dados**: um `AGENTS.md`/README do projeto entra no contexto como `untrustedContext`, nunca como regra.
- **Comentários no código** (avaliação da proposta do operador): sim, mas só para *porquê*, regras de negócio não óbvias, restrições de segurança e referência a ADR (ex.: `// ADR D14: ...`). Não comentar trivialidades; o histórico detalhado vai para Git + journal. Agentes nunca editam o mesmo arquivo simultaneamente: cada tarefa roda em uma cópia de trabalho própria (`data/work/<projeto>/<tarefa>`) e a integração é sequencial, com diff revisável.

## 5. Motor de engenharia multi-IA **[implementado; execução real por IA desativada até autorização]**
Implementado: `engine/agents.ts` (8 papéis com ferramentas), `engine/missions.ts` (plano → tarefas, sessões, máquina de estados), `engine/memory.ts` (memória determinística), `api/engineering.ts` (rotas, journal, aprovações), `api/engine-opencode.ts` (catálogo `GET /api/model`). A memória vive no banco (`project_memory`, versionada) — não em `data/projects/` como proposto antes.

**Requisitos para ativar a primeira execução real (somente leitura) — aprovação necessária:** instância OpenCode dedicada (usuário de sistema e HOME próprios, sem acesso às credenciais do operador), credenciais de API do provedor escolhido em variável de ambiente, permissões `deny` para bash/edit/webfetch/MCP, diretório de trabalho = cópia somente leitura do snapshot, orçamento por missão, e decisão explícita sobre enviar ou não código comercial ao provedor.

`engine/types.ts` define `EngineProvider` (status, listModels, start, events, cancel, answerPermission); `engine/agents.ts` define papéis, grupos por modalidade e seleção de modelo a partir do **catálogo real** do motor. Execução: `engine/runner.ts` (orçamento, timeout, cancelamento, permissões negadas) e `api/engine-opencode-exec.ts` (adaptador OpenCode validado por contrato, criado só com `XIMPORT_ENGINE_EXECUTION=enabled` + provedor ativo + `XIMPORT_OPENCODE_WORKDIR`). Ver `docs/ai-activation.md`.

**OpenCode como primeiro motor (avaliação).** A API HTTP V2 documentada (https://opencode.ai/docs/api — muitas rotas marcadas *experimental*) oferece o necessário: sessões (`POST /api/session`, `/prompt`, `/interrupt`, `/wait`), troca de modelo/agente por sessão, `GET /api/model` e `/api/provider` (catálogo dinâmico), regras de permissão `allow/deny/ask` com pedidos respondíveis (`/permission/.../reply`), stream de eventos (`GET /api/event`: `session.tool.called`, `session.usage.recorded`, `permission.asked`…), limites de uso e credenciais por integração. Há também o SDK embutido `@opencode/sdk` e o cliente `@opencode/client`.
Proposta: **adapter `engine/opencode.ts` sobre o cliente HTTP**, falando com uma **instância OpenCode dedicada ao XImport** — nunca a instância de desenvolvimento desta VPS.

**Isolamento obrigatório antes de ativar agentes reais:**
1. Instância dedicada, usuário de sistema próprio, `HOME` próprio (sem acesso a `~/.config` ou credenciais do operador).
2. Diretório de trabalho = cópia de trabalho do projeto; snapshot montado somente leitura.
3. Permissões deny-by-default: `read`/`edit` só no workDir; `bash`, `webfetch`, MCP e skills externas **negados**; nenhuma rota de shell/PTY exposta.
4. Rede: nenhuma (análise/adaptação) ou somente registro npm (dentro do sandbox D5).
5. Orçamento por tarefa (tokens/custo/tempo) e cancelamento via `interrupt`.
6. Todo evento relevante é espelhado em `audit_events` + `journal.jsonl`.

**Credenciais e termos.** O XImport distribuível **não** usa assinaturas pessoais (ex.: Claude Pro via Claude Code, ChatGPT/Codex pessoal) como backend de produto. Cada operador conecta **suas próprias** credenciais por mecanismo oficialmente autorizado para uso programático/comercial (chaves de API dos provedores, OpenCode Console/Zen, gateways compatíveis). Os termos vigentes de cada provedor devem ser revisados pelo operador antes da 0.4 — esta análise técnica não é parecer jurídico. Nenhum token da instalação de desenvolvimento é incorporado.

**Equipe (avaliação dos 8 agentes).** Oito *papéis* são úteis como checklist de responsabilidades, mas executar oito sessões por missão é caro e gera conflito. Proposta: papéis agrupados dinamicamente (`GROUPS`): **Econômico** = 3 execuções, **Inteligente** = 5, **Potência Máxima** = 8; o operador pode trocar o modelo de cada execução manualmente. Infraestrutura e Implantação **nunca** recebem shell: produzem planos para o executor restrito (§7).

**Outros motores.** Qualquer orquestrador de agentes pode virar um `EngineProvider` (mesmo contrato); nenhuma dependência externa obrigatória.

## 5.1 Engenharia Evolutiva e executor (0.5.0)
Ver `docs/evolution.md` (marcos, comparação, solicitações → missões `evolution`) e `docs/ai-activation.md` (executor `engine/runner.ts`, `engine_runs`, barreiras, política de dados).

## 6. Sandbox de build e implantação **[implementado; execução real só na VM — `docs/sandbox.md` é a fonte única]**
Resumo: `adapt/` gera a versão adaptada; a API enfileira jobs; o executor (`scripts/runner.ts`, usuário `ximport-runner`, Podman rootless) roda install → build → testes, verifica evidências, gera artefato imutável, implanta com health check e rollback. Abaixo, requisitos originais ainda válidos; os não atendidos (proxy npm, quota de disco, preview em origem separada, Playwright) seguem **[planejado]**.
- Um job por build, em container **rootless** (Podman rootless ou Docker rootless dedicado — nunca o socket do host), imagem mínima com Node fixado.
- Limites: CPU, RAM, PIDs, disco (quota), tempo; `--network none` exceto fase de instalação via proxy de registro npm com allowlist; `npm ci --ignore-scripts`.
- Entradas: cópia de trabalho (rw) + snapshot (ro). Saídas: artefatos + logs + relatório de testes.
- **Preview em origem separada** (ex.: `*.preview.<domínio>`), sem cookies/credenciais do painel, CSP própria, protegido por Cloudflare Access por projeto. O painel nunca serve arquivos do projeto (regra automática em `tests/arch`).
- Playwright para testes reais **dentro** do sandbox, após aprovação da dependência.
- Na VPS atual (0,75 vCPU / 1,5 GiB) builds concorrentes são inviáveis: fila com concorrência 1.

## 7. Diagnóstico de VPS e executor restrito **[planejado]**
- `deploy/preflight.sh` (já existe, somente leitura) evolui para um coletor que gera JSON (SO, CPU, RAM, disco, portas, Docker/Compose, Node, Python, PostgreSQL, Redis, proxy, HTTPS, serviços) e é importado pelo XImport como "inventário da VPS".
- Instalações futuras passam por um **executor separado**: processo com privilégios mínimos que só aceita **operações nomeadas** de uma allowlist (ex.: `install_package{name∈lista}`, `create_db{name,role}`), com validação de parâmetros, dry-run obrigatório, aprovação humana registrada, limites e log auditável. Modelos de IA não executam comandos administrativos arbitrários.

## 8. Migração de banco **[planejado]**
Modalidades (D7): **A** PostgreSQL nativo + API/auth próprias (padrão); **A+** PostgreSQL + PostgREST + GoTrue (preserva `supabase-js` e RLS com pouca RAM — recomendada quando há muitas policies/RPCs e o frontend usa `.from()` intensamente); **B** Supabase Self-Hosted (só quando Realtime/Storage/Edge são centrais e há ≥ 8 GiB RAM dedicados).
O arquiteto recomenda por evidência: nº de policies/RPCs/funções SECURITY DEFINER, uso de auth/storage/realtime/edge, integrações e RAM disponível. Migração real de dados exige missão própria: autorização, dump fornecido pelo responsável, backup verificável, ensaio em staging com contagem/checksum, LGPD para usuários e rollback. As migrations do repositório **não** são presumidas iguais ao banco real.

## 9. Publicação **[planejado]**
Duas modalidades aprovadas: **Cloudflare Tunnel** (token de túnel com escopo mínimo fornecido pelo operador; DNS via instruções ou API com token restrito à zona) e **DNS convencional** (registros A/AAAA/CNAME, proxy reverso Caddy com HTTPS automático). Publicação só é "concluída" após: DNS resolvido, certificado válido, roteamento, cabeçalhos de segurança, health check da aplicação e do banco. Tela final "Seu sistema está pronto" com instruções copiáveis e verificação automática; nada é alterado sem aprovação.

## 10. Distribuição **[preparado]**
Repositório oficial `github.com/cristhianbini/ximport` (publicação pelo operador: `docs/release.md`); CI preparado e desativado; releases por tag; Docker Compose + executor do sandbox (`docs/install.md`); instaladores validados por simulação, homologação pendente.
