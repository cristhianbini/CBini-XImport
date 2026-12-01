# Contexto — CBini XImport

## Filosofia
- **Autonomia tecnológica:** quem cria um sistema numa plataforma hospedada deve poder levá-lo para infraestrutura própria, sem reconstruir o que já funciona (preservar interface, funcionalidades e regras de negócio; adaptar só o necessário). *Seu código. Seu servidor. Sua autonomia.*
- **Engenharia, não geração de código:** o valor está em conhecer o sistema (memória, diagnóstico, decisões), proteger a produção e manter o histórico — não em competir com geradores de aplicativos.
- **Verificado, não declarado:** nada é "concluído" porque alguém (pessoa ou IA) disse; o sistema confere evidências. O que é simulação se chama simulação; o que não existe se chama indisponível.
- **Governança humana:** *a inteligência artificial executa, o humano decide.* Aprovação explícita para execução real, implantação, migração de dados, IA e publicação.
- **Acessibilidade e reconhecimento:** código aberto sob Apache License 2.0; FreeValue como filosofia — acesso igual, reconhecimento voluntário (`docs/freevalue.md`).

## Objetivos
1. Importar com segurança (ZIP, GitHub público) e compreender a engenharia do sistema por análise estática.
2. Planejar a migração por capacidade (frontend, auth, dados, storage, realtime, funções, segredos, dependências).
3. Gerar versões adaptadas independentes, construí-las e testá-las em sandbox isolado, implantá-las com health check e rollback.
4. Manter a evolução contínua do sistema migrado (Engenharia Evolutiva; futuro XImport Studio).
5. Ser instalável de forma independente (Ubuntu 24.04 + Docker Compose) sem depender do ambiente de desenvolvimento da CBini.

## Ambiente de desenvolvimento
Container isolado e com recursos limitados (ver limites em `AGENTS.md`), onde agentes de IA trabalham sem acesso a sistemas de produção, firewall, DNS ou outros projetos. A instância de desenvolvimento do XImport roda em loopback e é operada pelo fundador (`docs/deployment.md`). Execução real de builds/implantações acontece somente na VM de homologação.

## Arquitetura
Resumo e módulos em `docs/architecture.md` (fonte única).

## Camadas de uma migração (nunca confundir)
| Camada | Origem | Precisa de acesso externo? |
|---|---|---|
| Código | GitHub/ZIP | não (v0.1) |
| Schema | `supabase/migrations` (pode divergir do banco real) | ideal: dump |
| Dados | banco Supabase de produção | **sim**, aprovação humana |
| Usuários | `auth.users`/`identities` | **sim**, LGPD + aprovação |
| Arquivos | buckets do Storage | **sim**, aprovação humana |
Os dados do Supabase **não** estão no repositório. O diagnóstico sempre declara isso.

## Modalidades de destino (D7)
- **A — PostgreSQL nativo (padrão estratégico):** API/auth/storage próprios.
- **A+ — PostgreSQL + PostgREST + GoTrue:** alternativa de compatibilidade (preserva `supabase-js` e RLS com poucos serviços leves). A avaliar.
- **B — Supabase Self-Hosted:** somente por exceção, em infraestrutura dedicada (não cabe neste VPS).

## Diagnóstico (regras `0.3.0`, em `scan/diagnose.ts`)
Estados por capacidade (relativos à Modalidade A): `compatible`, `adaptation`, `blocking`, `unknown`, `not_used`. Esforço relativo S/M/L (priorização, não prazo).
| Capacidade | Regra principal |
|---|---|
| frontend | depende da arquitetura detectada (`scan/arch.ts`): SPA/SSG/estático ⇒ compatible; SSR/híbrida ⇒ adaptation (exige servidor); não classificada ⇒ unknown |
| auth | uso de `supabase.auth`/`auth.users` ⇒ adaptation (L se OAuth, trigger em `auth.users` ou `user_roles`) |
| data | `.from/.rpc`/SQL ⇒ adaptation; tabelas usadas **sem** schema no repo ⇒ **unknown** |
| storage / realtime | uso ⇒ adaptation |
| functions | Edge Functions ⇒ adaptation; gateway de IA da Lovable (`LOVABLE_API_KEY`) ⇒ **blocking** (decisão humana) |
| extensions | pg_cron/pg_net/vault/extensões fora do padrão ⇒ adaptation |
| secrets | crítico exposto ⇒ **blocking**; alto ⇒ adaptation |
| dependencies | scripts de ciclo de vida/deps fora do registro ⇒ adaptation |
Toda saída lista as **limitações** da análise estática.

## Modelo de dados (SQLite, `db/migrations/0001_init.sql`)
`users, projects, imports, snapshots, files, dependencies, findings, env_refs (só nomes), diagnostics, plans, plan_steps, approvals, audit_events (append-only, hash encadeado), jobs, settings (escopo global/ambiente/projeto)`.
Estados do projeto: `imported → analyzed → planned → adapting → preview → staging → published → archived` (0.3 chega a `planned`). Versões: `projects.current_snapshot_id`.
Estados da importação: `queued → fetching → validating → extracting → scanning → reporting → completed | failed | rejected`.

## Armazenamento
- **Limite lógico:** valor configurado (padrão 3 GiB, `settings.storage.logical_limit_bytes`), aplicável por **global, ambiente ou projeto**; alterar/redimensionar exige aprovação humana. É imposto pela aplicação.
- **Limite físico:** espaço realmente livre no volume (`statfs`) menos reserva (padrão 512 MiB). Redimensionar o volume é ação externa e humana.
- **Efetivo = o menor dos dois.** Os snapshots são deduplicados por conteúdo.

## Glossário
Snapshot (cópia imutável do original) · cópia de trabalho (editável, separada) · achado (finding) · capacidade (área funcional do Supabase) · modalidade (A, A+, B).
