# Testes e evidências

## Como rodar
```
npm run typecheck   # tsc: servidor (tsconfig.json), painel (app/tsconfig.json), testes de UI (tests/ui/tsconfig.json)
npm test            # node:test, sequencial (--test-concurrency=1)
npm run test:ui     # react-dom/server com JSON real da API
node scripts/secrets-audit.ts
npx vite build --config app/vite.config.ts --outDir <dir temporário>   # build sem substituir o bundle servido
```

## O que cada suíte prova
| Suíte | Prova |
|---|---|
| `tests/safe` | ZIP Slip, symlinks, zip bomb, limites sobre bytes reais, SSRF/DNS rebinding, snapshots imutáveis, cota |
| `tests/scan` | detecções da fixture Lovable; **arquitetura** (SPA observada, TanStack Start ≠ SPA, Next export = SSG, Nuxt ssr:false, monorepo/Workers/filas/webhooks/pagamentos); **classes de credencial**; texto honesto quando não há achados; máscara de host Supabase |
| `tests/db` | schema, append-only, backup verificado, canários, **migração 0.2.x → 0.3.0 com dados legados** |
| `tests/jobs` | pipeline ponta a ponta com fixtures |
| `tests/api` | **isolamento entre projetos** (plano/achados/variáveis/relatório), **relatório = JSON**, duplicidade (ZIP e GitHub sem rede), versões e rollback, recusa de snapshot de outro projeto, reanálise, recuperação de interrupção, canários, overview real, **Cloudflare Access falha fechada**, rotas removidas, rate limit sem bypass, cabeçalhos |
| `tests/engine` | equipes cobrem os 8 papéis; seleção de modelo só do catálogo real; motor indisponível honesto |
| `tests/arch` | núcleo sem deps/processos/rede; API não serve arquivos do snapshot; contrato só com tipos |
| `tests/api/auth.test.ts` | senha/scrypt, setup por token, login/bloqueio/logout, cookie roubado do banco inútil, troca de senha revoga sessões, modo local fora de loopback recusado, renomear/lixeira/exclusão preservando snapshot compartilhado |
| `tests/api/engineering.test.ts` | motor indisponível honesto, catálogo real via servidor OpenCode **falso local**, credencial nunca gravada, missão completa (dependências, aprovação, evidência, pausa, cancelamento), journal append-only, memória versionada |
| `tests/api/freevalue.test.ts` · `tests/freevalue` | id de instalação, ativação indisponível sem chave, homologação; Ed25519 (adulteração, outra instalação, expiração), mínimos por meio, webhooks sintéticos (assinatura, idempotência, emissão única, valor/moeda/modo, estorno, transferência), mural (acúmulo, anonimato, retirada de consentimento, valor oculto) |
| `tests/engine/missions.test.ts` | plano → tarefas (sem ciclos), bloqueio por sandbox, tamanho das sessões por modalidade, transições, memória sem segredos |
| `tests/deploy` | sintaxe, simulação sem criar arquivos, guarda de root, ordem backup→troca, restore preserva banco, uninstall preserva dados e recusa caminhos inseguros, ausência de comandos perigosos, compose/Dockerfile endurecidos |
| `tests/engine/evolution.test.ts` · `tests/api/evolution.test.ts` | planejamento por categoria (só especialistas necessários; proteção da produção em ordem; banco com plano de recuperação), divergência, marcos, comparação por hash, recusa de versões de outro projeto, cancelamento propagado |
| `tests/engine/runner.test.ts` · `tests/api/engine-exec.test.ts` | executor com motor sintético: consumo, entregáveis, orçamento, timeout, cancelamento, permissões negadas; barreiras da API, política de código, concorrência, recuperação após reinício |
| `tests/api/buildinfo.test.ts` | commit por `git archive`, `.git` (ref solta/packed) e recusa de ref com `..` |
| `tests/ui` | App, Sidebar, abas do projeto e aba Adaptação renderizam com JSON real da API (pega erros de runtime como o `Github is not defined` da 0.2.0) |
| `tests/adapt` | transformações determinísticas (preserva indentação; formatos desconhecidos intocados), `.env.production` só com públicas, prontidão bloqueia com motivo (Supabase), diff de linhas |
| `tests/sandbox` | **política Podman adversarial** (socket, travessia, raízes, imagem, credenciais no ambiente, limites, rede, portas só no loopback); fila (validação estrita, claim atômico, resultado incoerente rebaixado); executor com **backend gravador** (simulação não executa; exige rootless; build verificado; exit 0 não basta; falha de teste/tempo; implantação com health check, rollback automático/manual; reconciliação após reboot; autoteste); servidor estático real (health, travessia, symlink, SPA) |
| `tests/api/adaptation.test.ts` | fluxo HTTP: prontidão, versão adaptada idempotente, diff, simulação, aprovação de admin, implantação só com build verificado, marcos adaptado/homologado, cancelamento, resultado adulterado |
| `tests/api/opencode-contract.test.ts` | adaptador OpenCode contra servidor falso que segue o `openapi.json` oficial: ferramentas negadas, SSE antes do prompt, consumo, entregáveis, permissão rejeitada, falha, cancelamento, timeout, orçamento |

## Regressões dos problemas relatados na 0.2.1
| Problema | Teste |
|---|---|
| Passos de plano de outros projetos (28 em todos) | `ISOLAMENTO…` e `RELATÓRIO = JSON…` |
| Relatório com 0 achados / env e plano vazios | `RELATÓRIO = JSON…` |
| Resultado da importação some da tela | progresso agora vem do backend (`upload: 202 + progresso real…`) + remontagem removida (`App.tsx`) |
| Nome do ZIP ignorado | `upload: … nome enviado após o arquivo é respeitado` |
| Duplicatas silenciosas | `DUPLICIDADE…` (ZIP e GitHub) |
| Versão/rodapé fixos | `Sidebar mostra a versão…` (test:ui) e `GET /api/health…` |

## Simulado × real (0.6.0)
Os contêineres do sandbox **nunca** rodam no ambiente de desenvolvimento: os testes usam um backend gravador que escreve arquivos sintéticos no lugar do contêiner. Execução real = `node scripts/runner.ts selftest` e o benchmark na VM (`docs/install.md` §4, fases E–J). Contagem atual: `docs/status.md`.

## Pendente (registrado explicitamente)
- **Homologação real** do instalador, do executor (autoteste) e do benchmark em VM Ubuntu 24.04 — roteiro em `docs/install.md`.
- Build da imagem Docker: não executado nesta VPS (sem Docker, por regra).
- **Teste em navegador real**: não executado nesta missão (sem navegador no container, por regra). Roteiro manual para o operador em `docs/handoff.md` §Validação. Playwright só no sandbox futuro, mediante aprovação.
- Importação real do GitHub nesta rodada: não exercitada (rede usada apenas por mocks); validada na Missão 003 com `octocat/Hello-World`.
- Teste de carga com ZIP de 100 MB na VPS de 0,75 vCPU.
