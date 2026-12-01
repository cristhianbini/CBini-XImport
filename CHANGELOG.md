# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versionamento semântico.

## [0.6.1] — 2026-12 — Development Preview (first public release)
Same product as 0.6.0. This release prepares the first public, open-source publication.

### Changed
- **License: Apache License 2.0** (official text in `LICENSE`, attributions in `NOTICE`). FreeValue remains only a philosophy of voluntary contribution; the custom license, financial service, supporter certificates, payments and activation were **suspended** (dormant code in `freevalue/` is not used by the product).
- FreeValue portal: no activation, certificate or payment UI; states that use is free under Apache 2.0.
- International READMEs (en/pt-BR/es): Development Preview status, real scope (Supabase projects are analyzed and planned, not yet adapted), technological autonomy, contributors, official logo; updated social image (`app/public/og.svg`).
- Collaboration: `CONTRIBUTING.md` (Apache 2.0 inbound = outbound, DCO sign-off), `SECURITY.md`, `CONTRIBUTORS.md`, `PROVENANCE.md`, CODEOWNERS, PR template; CI hardened (actions pinned by SHA, read-only token) and kept disabled.
- Documentation consolidated (`AGENTS.md` as entry point, status, handoff, install script for homologation, release process).
- Internal references to non-public CBini systems and infrastructure removed from versioned content.

### Not changed
No new features. Nothing has been homologated on real infrastructure yet.

## [0.6.0] — internal — Missão 007 — adaptação, sandbox, implantação controlada e benchmark

> O ponta a ponta está implementado, mas **não homologado**: build, testes, implantação e rollback reais só ocorrem no executor Podman rootless da VM. Nada disso foi executado de verdade nesta VPS.

### Adicionado
- **Adaptação** (`adapt/`): prontidão para a stack de referência (web estática com npm), com bloqueios explicados (Supabase, SSR, funções, segredos expostos, sem lockfile); versão adaptada imutável e reprodutível em `data/adapted/<hash>` (remove script/plugin da plataforma de origem, grava só variáveis públicas, relatório); diff do que mudou; marco "adaptado".
- **Sandbox** (`sandbox/`): política Podman rootless testada adversarialmente (`--network=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, limites, `--pull=never`, imagem por digest, montagens restritas, nunca socket); fila em diretório API ↔ executor; executor separado (`scripts/runner.ts`) com build → testes verificados pelo sistema, artefato imutável e evidência com SHA-256; implantação com health check que confirma o hash servido, rollback automático e manual, reconciliação após reboot; autoteste de isolamento com contêineres reais; servidor estático para a aplicação implantada.
- **API e painel**: aba "Adaptação e implantação" — prontidão, versão adaptada, diff, simulação (comandos exatos), execução real com aprovação de admin, fases/logs/verificações, release em homologação, rollback; marco "homologado" após implantação verificada. Migração aditiva `0006_adaptation.sql`.
- **IA**: adaptador OpenCode de execução validado contra a especificação oficial (sessão com ferramentas negadas, SSE aberto antes do prompt, consumo, entregáveis, permissão rejeitada, interrupt) e testes de contrato; prompt independente de fornecedor com contexto delimitado como não confiável. **Não ativado.**
- **Instalação**: `deploy/runner-setup.sh` (simulação/--apply/--remove; autoteste obrigatório antes de ativar); `collect-evidence.sh` inclui o executor; `docs/install.md` §10–§11 (executor e benchmark de 12 etapas).
- `examples/reference-app`: app fictício sem dependências para o benchmark.

### Corrigido
- Rejeição não tratada no executor de IA ao interromper um stream.
- Remoção do script da plataforma consumia a indentação da linha seguinte (achado na fumaça HTTP).

## [0.5.0] — Missão 006 — Engenharia Evolutiva, executor de IA e portabilidade

> Não está pronto para distribuição comercial: homologação real na VM, ativação aprovada da IA, sandbox e formalização da CFVL continuam pendentes.

### Adicionado
- **Engenharia Evolutiva** (aba Evolução): marcos do ciclo de vida (`project_baselines`; importações registram "importado" automaticamente), comparação real entre versões por SHA-256 do inventário, divergência base × publicada, solicitações em linguagem natural (11 categorias, prioridade, versão-base, modalidade) que geram missões `evolution` com só os especialistas necessários e o fluxo de proteção da produção (análise → aprovação → desenvolvimento isolado → testes → preview → aprovação → atualização controlada → validação); banco/regra de negócio exigem plano expandir→migrar→contrair com recuperação.
- **Executor de IA** (`engine/runner.ts`): orçamento de tokens/custo, timeout, cancelamento, permissões negadas por padrão, entregáveis validados gravados como memória do agente; `engine_runs` com recuperação após reinício; execução por tarefa com 7 barreiras; política `engine.share_code` por projeto (padrão: código não é enviado). Motor sintético só em testes. **Nenhum motor real registrado.**
- **Identificação de build**: commit do servidor (via `VERSION_COMMIT`/`git archive` export-subst ou `.git`) e do painel (`build-info.json`) no `/api/health` e na barra lateral, com alerta de painel desatualizado.
- `scripts/devctl.sh` (instância de desenvolvimento em segundo plano), `deploy/collect-evidence.sh` (evidências de homologação, somente leitura), roteiro copiar-e-colar em `docs/install.md` §9.
- `scripts/secrets-audit.ts --history`; CI com auditoria do histórico e build/execução da imagem Docker em Ubuntu (glibc).
- Documentos: `docs/evolution.md` (parecer + XImport Studio), `docs/ai-activation.md`, `docs/sandbox.md`, `docs/preview.md`; `docs/deployment.md` reescrito.

### Corrigido
- Token inicial podia ser gravado no log de implantação (agora só na tela).
- `uninstall.sh` sem arquivo de compose.

### Verificado
- Lockfile contém binários nativos glibc (rolldown, Tailwind oxide, lightningcss, esbuild) para o build na VM Ubuntu.
- Migration aditiva `0005_evolution.sql`. Nenhuma dependência nova.

## [0.4.0] — Missão 005 — portabilidade, autenticação, Central de Engenharia e CBini FreeValue

> Não está pronto para distribuição comercial: faltam a homologação em VM/VPS nova, a validação de segurança independente e a formalização da CFVL.

### Corrigido (homologação da 0.3.0)
- Versões divergentes entre stack e inventário (React Hook Form): índice canônico único de declarações (`declaredIndex`).
- SDKs distintos (Stripe) não são mais agregados numa versão: `versions` por pacote.
- Detecção com confiança alta sem evidência (Nitro): invariante "sem evidência ⇒ baixa confiança / requer validação".
- Plano: fases sequenciais com fases omitidas explicadas; sem tarefas de Supabase em projetos sem Supabase; migrations ≠ arquivos .sql; fase "Runtime de servidor" para SSR/híbridos.
- Hosts/integrações presentes só em testes, fixtures, mocks ou exemplos não contam como reais; SQL de testes não entra no schema.
- Capacidade de credenciais rotulada como "verificação heurística". Regras de análise `0.4.0`.
- Indicadores com rótulos curtos de uma linha (Adaptar, Compatível, Não usado, Desconhecido, Substituir…) e dicas explicativas; chips sem quebra; grade de tecnologias que ocupa a largura.

### Adicionado
- **Git local** (branch `main`, tags `v0.3.0`, `v0.4.0`) com auditoria pré-commit; `.dockerignore`.
- **Autenticação administrativa** (`XIMPORT_AUTH=password`): token de configuração inicial de uso único (sem senha padrão), scrypt, sessões em cookie HttpOnly/SameSite=Strict (token só como hash no banco), expiração absoluta e por inatividade, bloqueio após 5 falhas + rate limit de login, troca de senha revoga outras sessões, senha temporária com troca obrigatória, CLI de recuperação (`scripts/admin.ts`). Modo `local` recusado fora de loopback. 401 sem sessão.
- **Gestão de projetos:** renomear (slug estável), lixeira recuperável, exclusão definitiva só por admin com confirmação digitada, preservando snapshots compartilhados e recuperando o espaço dos órfãos; auditoria; botão "Abrir projeto existente" no aviso de duplicidade.
- **Instalador** Ubuntu 24.04 + Docker Compose: `install/update/backup/restore/uninstall` com `--dry-run` (padrão) e `--apply` (root + confirmação), idempotente; update com backup obrigatório e rollback; restore preservando o banco anterior; uninstall preservando dados. Produção com Node puro (sem tsx/esbuild residente). Guia `docs/install.md` (VirtualBox).
- **Central de Engenharia:** 8 papéis com responsabilidades, ferramentas, entradas e entregáveis; modalidades Econômico (≤3 sessões), Inteligente (≤5), Potência Máxima (≤8) e Personalizado; plano → missão com tarefas, dependências, sessões, aprovações (tabela `approvals`), conclusão manual com evidência, pausa/retomada/cancelamento, journal append-only; tarefas que exigem sandbox nascem bloqueadas; memória de engenharia versionada por projeto (9 documentos, geração determinística + edição); catálogo real de modelos por OpenCode dedicado (somente leitura, credencial por nome de variável de ambiente). Execução por IA: indisponível (honesto).
- **CBini FreeValue:** Portal (pt/en/es) com Sobre, Manifesto, Licença CFVL (minuta), Minha licença, Apoiadores (VALOR | APOIADOR | DATA, rankings, anonimato e retirada de consentimento), Contribuir e Documentação; identificador de instalação aleatório; licença `CFVL1` assinada com Ed25519 e verificação local; lógica de referência da central (webhooks verificados e idempotentes, emissão única, valor/moeda/modo, estorno/contestação, transferência) testada com transações sintéticas. Nenhuma integração de pagamento real.
- Documentos: `MANIFESTO.md`, `CONTRIBUTING.md`, `docs/install.md`, `docs/freevalue.md`.
- Testes: auth, gestão de projetos, instalador (simulação/estático), missões, engenharia (servidor OpenCode falso local), FreeValue, regressões do analisador, i18n e renderização das novas páginas.

### Alterado
- `npm start` sem tsx. Migrations aditivas `0003_auth_projects.sql` e `0004_engineering.sql`. Nenhuma dependência nova.

## [0.3.0] — Missão 004 — auditoria independente, estabilização e preparação para distribuição

### Corrigido (causas raiz — ver docs/audit.md)
- **Isolamento entre projetos:** a consulta do plano usava `plan_id` inexistente em `diagnostics`; o SQLite resolvia para a tabela externa e devolvia os passos de **todos** os projetos. Leitura centralizada em `api/views.ts`, sempre por `snapshot_id`.
- **Relatório Markdown vazio** (0 achados, env e plano vazios): agora é gerado a partir das mesmas linhas do JSON (`toScanResult`), com arquitetura e inventário.
- **Resultado da importação sumia:** `App.tsx` remontava a página ao concluir (`key={bumped}`).
- **Nome do projeto ZIP ignorado:** o servidor só lia campos enviados antes do arquivo.
- Versão, rodapé e indicadores fixos; transbordamento horizontal em Configurações; contraste abaixo de AA.
- **26 erros de tipagem** no backend/testes que nenhum script verificava.

### Segurança
- Cloudflare Access **falha fechada**; emissor/JWKS somente da configuração (antes lidos de cabeçalho da requisição).
- Removida a rota `/api/projects/:slug/file/*` (serviria código importado na origem do painel) e o stub `/api/codes/:code`.
- Removido o bypass de rate limit por cabeçalho `x-import-internal`.
- **Anti-CSRF** (cabeçalho obrigatório + `Sec-Fetch-Site`) e **anti DNS rebinding** (allowlist de `Host`).
- Papel exigido em todas as rotas de dados; `X-Robots-Tag: noindex, nofollow` em todas as respostas.

### Adicionado
- **Importação assíncrona** (202 + fila com concorrência 1) com **linha do tempo real** (`import_steps`), histórico, tempo decorrido, retomada após navegação e falha explícita `INTERRUPTED` após reinício.
- **Duplicidade e versões:** detecção por origem/arquivo/conteúdo (navegador e servidor), diálogo *nova versão / projeto independente / cancelar*, histórico de versões, **rollback** auditado, impacto de exclusão (somente leitura).
- **Reanálise** com as regras atuais sobre o snapshot (verificado antes da leitura), preservando nomes vindos do `.env`.
- **Analisador 0.3.0:** classificação arquitetural (SPA/SSR/SSG/híbrida/API; Next.js, Nuxt, Nitro, TanStack Start, Remix, Astro, SvelteKit, Vike), Edge Functions, Cloudflare Workers, Netlify/Vercel, monorepo, containers, jobs/filas, webhooks, pagamentos (Stripe, Mercado Pago, Pagar.me, Asaas, PayPal, PagSeguro, Iugu, Efí, Braintree) e serviços externos — com evidência, confiança e base. Inventário de tecnologias (versão, categoria, uso real, portabilidade, esforço, risco), bytes por linguagem, hosts externos (Supabase mascarado).
- **Credenciais classificadas** (pública por design, segredo privado, token administrativo, exemplo/placeholder, referência); `.env.example` não é mais tratado como `.env` real; texto deixa claro que ausência de achados não significa segurança.
- **Painel:** logotipo do XImport, ícones coloridos por seção, menu responsivo (gaveta), Visão geral só com dados reais, lista de projetos com diagnóstico/severidade/versões/duplicidade, detalhe com abas (Resumo, Engenharia com mapa de arquitetura e inventário visual, Achados, Variáveis, Plano, Versões e histórico), medidores de armazenamento, mensagens de erro em português, título oficial.
- `api/contract.ts` (contrato tipado compartilhado), migration aditiva `0002_versions.sql`, `npm run backup`, `scripts/secrets-audit.ts`.
- `engine/`: contratos do motor multi-IA (`EngineProvider`, papéis, equipes Econômico/Inteligente/Potência, seleção de modelo pelo catálogo real, motor indisponível honesto).
- `deploy/`: `preflight.sh` e `doctor.sh` (somente leitura), `install/update/backup/restore/uninstall.sh` (simulação; `--apply` recusado), `Dockerfile`, `compose.yaml`, `ximport.env.example`; `.github/workflows/ci.yml`; `SECURITY.md`.
- Testes: isolamento, relatório = JSON, duplicidade, versões, reanálise, interrupção, migração de banco legado, arquitetura, credenciais, motor, CSRF/rebinding, regras arquiteturais e **renderização real dos componentes** (`npm run test:ui`).
- Documentação: `docs/architecture.md`, `docs/roadmap.md`, `docs/testing.md`, `docs/deployment.md`; AGENTS/README/decisões/segurança atualizados.

### Alterado
- API de importação: `POST /api/imports/*` responde **202** `{importId}`; acompanhar por `GET /api/imports/:id`. Formato de `/api/projects` e `/api/projects/:slug` passou a seguir `api/contract.ts`.
- Rate limit padrão 300 req/min; concorrência de importação padrão 1. Regras de análise `0.3.0` (diagnósticos antigos aparecem como "reanalisar").
- Nenhuma dependência nova.

## [0.2.1] — Missão 003.1 — correção de frontend, identidade e preparação SEO

### Corrigido
- `Uncaught ReferenceError: Github is not defined` no Chrome DevTools. O ícone de marca do GitHub foi removido da biblioteca `lucide-react 1.x` por questões de licença; substituído pelo componente `<GithubMark/>` (`app/src/components/GithubMark.tsx`) e aplicado em `Sidebar.tsx` e `ImportPage.tsx`. Não há mais nenhuma referência a `Github`/`FileArchive2` no bundle final.
- CSP bloqueando `fonts.googleapis.com`/`fonts.gstatic.com`: removidos `preconnect` e o `<link rel="stylesheet">` para o Google Fonts, sem enfraquecer a política. Substituímos por **pilha de fontes nativas** (`Inter var`, `Inter`, `system-ui`, `-apple-system`, `Segoe UI`, `Roboto`, `Helvetica Neue`, `Arial`) — CSP continua em `default-src 'self'`.

### Adicionado
- **Identidade e SEO** no `app/index.html`:
  - `<title>` e `<meta name="description">` oficiais.
  - `<meta name="application-name">` = `CBini XImport`, `<meta name="author">` = `CBini Soluções em TI`, `<meta charset>` = `UTF-8`.
  - `<html lang="pt-BR">`, `<meta name="theme-color">` = `#07070a`.
  - Open Graph completo (`og:type`, `og:site_name`, `og:locale=pt_BR`, `og:title`, `og:description`, `og:url`, `og:image`, `og:image:alt`).
  - Twitter Card (`twitter:card=summary_large_image`).
  - `<meta name="robots" content="noindex, nofollow">` — painel operacional é privado.
  - `<link rel="canonical" href="https://ximport.cbini.com.br/">` (reservado, sem publicar agora).
  - `<noscript>` educativo com link para `www.cbini.com.br`.
  - Estrutura semântica (`<main id="main" role="main">`, `<a class="visually-hidden">` para pular conteúdo).
  - `prefers-reduced-motion` honrado no skeleton de boot.
  - Status A11y no boot (`role="status"`, `aria-live="polite"`).
- **Favicon próprio** em SVG (`app/public/favicon.svg`) com a identidade CBini. Servido pelo Vite em `/favicon.svg`. Sem CDN externo.
- **Imagem Open Graph** em SVG (`app/public/og.svg`, 1200×630, identidade CBini completa). Servido em `/og.svg`.
- **`ErrorBoundary.tsx`** na raiz da SPA em `app/src/main.tsx`. Captura falhas de renderização do React, mostra tela premium CBini com botão "Recarregar painel" e **não vaza stack** ao usuário.
- **Type-check integrado ao build**: `npm run build:app` agora executa `tsc --noEmit -p app/tsconfig.json` antes de `vite build`. **0 erros de tipagem** com `@types/react 19.3.3` e `@types/react-dom 19.3.0` adicionados em `devDependencies` (apenas anotações).

### Não modificado
- Backend, snapshot, banco SQLite (preservado entre reinícios), pipeline, limites, papéis, auditoria, regras arquiteturais em `tests/arch/rules.test.ts`. Nenhuma rota nova. Nenhuma dependência de runtime adicionada.

### Preservação
- O banco SQLite (`data/ximport.db`) continua válido; o snapshot imutável `651b1a03…` da validação anterior permanece em `data/snapshots/` (somente leitura).
- Infraestrutura, Docker, SSH, firewall, DNS, Cloudflare e outros sistemas: nenhum foi tocado.
- O túnel SSH reverso do operador continua funcional — o servidor da 0.2.1 escuta em `127.0.0.1:8787`, mesmo endereço da 0.2.0.

## [0.2.0] — Missão 003 — primeira interface funcional e validação prática

### Adicionado
- **Backend HTTP (Fastify 5.12.8)** em `api/`:
  - `GET /api/health`, `GET /api/me`, `GET /api/projects`, `GET /api/projects/:slug`,
    `POST /api/imports/github`, `POST /api/imports/upload`, `GET /api/projects/:slug/report.md`,
    `GET /api/audit`, `GET /api/storage`, `GET /api/settings`.
  - CABEÇALHOS de segurança via `@fastify/helmet`: CSP restritiva (`default-src 'self'`,
    `frame-ancestors 'none'`, `object-src 'none'`, `style-src 'self' 'unsafe-inline'`),
    `hidePoweredBy`, `referrerPolicy: no-referrer`, `crossOriginOpenerPolicy: same-origin`.
  - Rate limiting (60 req/min por padrão).
  - `XIMPORT_NET_OFFLINE=1` desabilita saída de rede (para testes).
  - Autenticação opcional via Cloudflare Access usando `jose 6.2.19` (biblioteca madura, nenhum JWT próprio); desativada por padrão na 0.2.
- **Frontend React 19.3.1 + Vite 8.4.0 + TailwindCSS 4.3.5 + Radix Slot + Lucide 1.84.0**
  em `app/`: layout premium com paleta CBini (preto/grafite/vermelho/prata/branco),
  sidebar fixa, roteamento por hash, 5 páginas:
  - **Importar** com cards de GitHub e ZIP (drag-and-drop, status em tempo real);
  - **Visão geral** com cards de estado, recursos e pendências humanas;
  - **Projetos** com tabela e click-to-open;
  - **Detalhe do projeto** com diagnóstico por capacidade, achados, dependências,
    variáveis de ambiente (nomes), plano de migração por fase e limitações;
  - **Diagnósticos** e **Migrações** com vistas agregadas;
  - **Relatórios** (baixa o Markdown);
  - **Configurações** (limites vigentes e proteções ativas).
- **Scripts** `scripts/start.ts` e `scripts/dev.ts` (auto-reload de TS).
- **12 testes de integração** em `tests/api/api.test.ts` (rotas, multipart,
  anti SSRF, anti ZIP Slip via API, canários em DB/relatório/auditoria, HELMET,
  SPA estático servido).
- **Regras arquiteturais atualizadas** em `tests/arch/rules.test.ts`:
  núcleo (`safe scan db jobs`) permanece **zero dependências**; `api/` e
  `app/src` validadas contra listas **explícitas** de pacotes aprovados.
- **Documentação atualizada**: `README.md`, `AGENTS.md`, `docs/handoff.md`,
  `docs/status.md`, `docs/decisions.md`, `docs/audit.md`.

### Como executar
```
npm install --ignore-scripts --no-audit --no-fund
npm run build:app       # gera app/dist (SPA estática)
npm start               # API + SPA em http://127.0.0.1:8787
```
Para abrir de outra máquina, peça ao operador o acesso via Cloudflare Access
(D3) ou um túnel SSH reverso local (`ssh -L 8787:127.0.0.1:8787`). Nada foi
publicado.

### Não incluído (decisão consciente)
Publicação automática, sandbox de build, preview funcional em navegador real
e migração real para PostgreSQL (dependem de aprovações ainda em aberto).

## [0.1.0] — Missão 002 — fundação técnica (não liberada para uso; aguardando aprovação)

### Adicionado
- `safe/`: validação de caminhos, extração ZIP segura (limites sobre bytes reais,
  anti ZIP Slip/symlink/especiais/sobreposição/duplicatas), `.env` e chaves nunca
  gravados (só nomes), parser estrito de URL do GitHub, classificação de IPs,
  GET seguro com pinagem de IP e redirecionamentos controlados, snapshots imutáveis
  com verificação, cópia de trabalho, cota lógica x física.
- `scan/`: classificação de arquivos, auditoria estática de dependências, stack,
  Supabase (auth, dados/RLS, storage, realtime, functions, SQL), variáveis de
  ambiente (nomes), segredos (sem valores) e redação; diagnóstico por capacidade;
  plano de migração; relatório Markdown.
- `db/`: schema SQLite (STRICT) com 15 tabelas, migrations com checksum, auditoria
  append-only com hash encadeado, backup consistente em WAL.
- `jobs/pipeline.ts`: importação de ZIP e de GitHub público ponta a ponta.
- `tests/`: 127 testes (safe, scan, db, pipeline, regras arquiteturais) e fixture
  sintética Lovable+Supabase.
- Documentação permanente (`AGENTS.md`, `README.md`, `docs/*`).
