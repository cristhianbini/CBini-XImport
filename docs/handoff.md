# Handoff — continuidade entre pessoas e modelos de IA

Ordem de leitura: `AGENTS.md` → `docs/status.md` → **este arquivo** → documento do assunto (tabela de fontes únicas no `AGENTS.md`). Use busca direcionada.

## Estado em uma frase (2026-12)
**0.6.1 — Development Preview**, primeira versão pública, sob **Apache License 2.0**; implementado e testado (251 + 6 testes), **não homologado**; IA desativada; FreeValue reduzida a filosofia (licença própria, central, certificados e pagamentos suspensos). O fundador retoma o foco comercial da CBini; o XImport entra em fase de estabilização.

## Histórico de missões e modelos
Resumo em `docs/audit.md`; autoria em `CONTRIBUTORS.md` e `PROVENANCE.md`. Missões 004–010: Claude Opus 5.5 (Anthropic), no OpenCode; apoio consultivo do ChatGPT (OpenAI) em propostas institucionais e de licenciamento.

## Público × privado (crítico)
O repositório público começa na baseline `v0.6.1` (um commit). O histórico de desenvolvimento anterior fica num repositório privado e **nunca** pode ser enviado ao público (`AGENTS.md` regra 13; procedimento em `docs/release.md` §1 e §4). No ambiente de desenvolvimento, novas alterações devem ser feitas sobre um ramo que **descende da baseline pública**; o ramo do histórico privado é apenas arquivo.

## Próximas etapas (dependem do fundador)
1. **Homologação no VirtualBox** — `docs/install.md` §4 (fases A–L), com capturas de tela reais (`docs/assets/screenshots/README.md`). Pontos de atenção: AppArmor × userns (Podman rootless no Ubuntu 24.04); `npm ci` sem rede; ACL entre o uid 1000 do contêiner e `ximport-runner`; Node extraído da imagem Debian rodando no host Ubuntu.
2. **Instalação controlada numa VPS de produção** — mesmo roteiro, com: suporte a user namespaces/Podman rootless no kernel do provedor; ≥ 4 GiB de RAM livres; acesso só por túnel SSH ou Cloudflare Access; nenhum outro sistema de produção no mesmo host.
3. **IA** — primeira execução somente leitura, após autorização (`docs/ai-activation.md` §6).
4. Depois: proxy de registro npm, quota de disco, TOTP; escrita por agentes em cópias de trabalho (liberar `write:workcopy/exec:sandbox` em `engine/missions.ts`); diff + preview (Studio); migração Supabase → PostgreSQL próprio.

## Mapa técnico (0.6.x)
- **Adaptação** (`adapt/`): `readiness.ts`, `transforms.ts`, `create.ts` (snapshot → `data/adapted/<hash>`), `diff.ts`.
- **Sandbox** (`sandbox/`): `policy.ts`, `spool.ts`, `runner.ts`, `podman.ts` (único `child_process`), `selftest.ts`, `static-server.mjs`; CLI `scripts/runner.ts doctor|selftest|once|watch`; instalação `deploy/runner-setup.sh`.
- **API:** `api/adaptation.ts`; tabelas `adaptations`, `sandbox_jobs` (migração 0006).
- **IA:** `engine/runner.ts`, `engine/prompt.ts`, `api/engine-opencode-exec.ts` (3 chaves para ativar).
- **FreeValue:** portal informativo (`app/src/pages/FreeValuePage.tsx`, `app/src/i18n/freevalue.ts`); código dormente em `freevalue/` e rotas `/api/freevalue/*` (sem uso no portal).
- **Benchmark:** `examples/reference-app` (fictício).

## Armadilhas
- Node 24 type stripping; produção sem tsx; `test:ui` e `npm run dev` usam tsx. `XIMPORT_LOG=silent npm test`.
- `XIMPORT_STORAGE_RESERVE_BYTES=0` é ignorado (use 1) em ambientes com `/tmp` pequeno.
- Sondas do autoteste são strings executadas dentro do contêiner (a regra de `tests/arch` ignora template strings por isso).
- Ambiente de desenvolvimento Alpine/musl; VM e CI Ubuntu/glibc.
- Nunca `--apply`, jobs `apply`, push ou tokens no ambiente de desenvolvimento.
- Mantenha os três READMEs sincronizados; slogan: *Your code. Your server. Your autonomy.*; nunca declare homologação inexistente.
