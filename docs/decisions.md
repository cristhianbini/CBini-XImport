# Decisões (ADR resumido)

| ID | Decisão | Origem | Estado |
|---|---|---|---|
| D1 | SQLite (WAL) para metadados do admin; PostgreSQL possível no futuro | M002 | Implementada |
| D2 | Backend TS nativo (Node 24), Fastify 5, Zod 4, jose 6 | M002/003 | Implementada |
| D3 | Cloudflare Access (jose) ou loopback + túnel SSH | M002/003 | Implementada; **corrigida na 0.3.0 para falhar fechada** (D16) |
| D4 | Limite lógico inicial 3 GiB, configurável; lógico × físico | M002 | Implementada |
| D5 | Sandbox de execução independente | M002/003 | Pendente (arquitetura em `docs/architecture.md` §6) |
| D6 | Túnel/Cloudflare Tunnel só com aprovação | M002/003 | Pendente |
| D7 | PostgreSQL nativo (A) padrão; A+ PostgREST+GoTrue; B Supabase Self-Hosted por exceção | M002/003 | Aprovada |
| D8 | Dependências só com aprovação; lockfile; `--ignore-scripts` | M002/003 | Aplicada — **nenhuma dependência nova na 0.3.0** |
| D9 | GitHub público, sem tokens | M002/003 | Aplicada |
| D10 | Análise determinística no núcleo, sem IA | M002/003 | Aplicada |
| D11 | Fixtures sintéticas | M002/003 | Aplicada |
| D12 | Limites de segurança configuráveis | M002/003 | Aplicada |
| **D13** | **Contrato HTTP tipado único** (`api/contract.ts`, só tipos) importado pelo backend e pelo frontend; leitura centralizada em `api/views.ts` | M004 | Implementada |
| **D14** | **Importação assíncrona com polling** (202 + `GET /api/imports/:id` a cada 1 s) e fila em processo com concorrência 1. SSE/WebSocket rejeitados por ora: mais estado de conexão, proxies e reconexão para ganho marginal com um operador | M004 | Implementada |
| **D15** | **Versões por projeto** via `current_snapshot_id`; "atualizar projeto" e "nova versão" unificados (com snapshots imutáveis, atualizar sem histórico violaria a regra 9); conteúdo idêntico não cria versão | M004 | Implementada |
| **D16** | Autenticação **falha fechada**; emissor/JWKS só da configuração; papéis por lista de e-mails (`XIMPORT_ADMINS/OPERATORS`) | M004 | Implementada |
| **D17** | Painel **nunca serve arquivos do projeto importado** (rota `/file/*` removida; regra em `tests/arch`). Visualização de código, se necessária, só como texto escapado ou em origem de preview separada | M004 | Implementada |
| **D18** | Motor multi-IA por interface `EngineProvider`; OpenCode dedicado como primeiro adapter; 8 papéis agrupados em 3/5/8 execuções; catálogo de modelos sempre dinâmico; credenciais do operador, nunca assinaturas pessoais embutidas | M004 | Contratos implementados; adapter pendente de aprovação |
| **D19** | Ações de infraestrutura só por **executor restrito** com operações nomeadas, dry-run, aprovação e auditoria — nunca shell para modelos | M004 | Proposta |
| **D20** | Distribuição: repositório privado (revisto em **D42**: abertura pública como código-fonte disponível); Docker Compose como modalidade padrão; Ubuntu 24.04 primeira plataforma; scripts de alteração em simulação até homologação | M004 | Preparada |
| **D21** | Roadmap: instalador/portabilidade antecipados para a 0.4 (antes da IA) | M004 | Proposta (`docs/roadmap.md`) |
| **D22** | Concorrência de importação padrão = 1 e build de verificação fora de `app/dist` enquanto a instância de desenvolvimento roda | M004 | Implementada |
| **D23** | Autenticação própria sem dependências (scrypt + sessões em SQLite + cookie SameSite=Strict); primeiro admin por token de uso único em arquivo 0600; recuperação só via CLI no servidor. TOTP adiado (0.5) | M005 | Implementada |
| **D24** | Distribuição padrão: Docker Compose com pacotes `docker.io`/`docker-compose-v2` do Ubuntu (sem `curl | sh`), container sem root, somente loopback; scripts com `run()` (dry-run = mesma lógica) | M005 | Implementada; homologação real pendente |
| **D25** | Produção executa TypeScript com Node 24 nativo (sem tsx): menos memória e um processo a menos | M005 | Implementada |
| **D26** | Missões: planejamento determinístico (sem IA) com tarefas bloqueadas quando exigem sandbox; aprovações na tabela `approvals`; journal append-only; memória por projeto versionada no banco (não no snapshot) | M005 | Implementada |
| **D27** | Catálogo de modelos só por consulta real ao provedor; primeiro provedor = OpenCode dedicado via `GET /api/model`; credencial por NOME de variável de ambiente | M005 | Implementada (somente leitura) |
| **D28** | Licença CFVL: token `CFVL1` assinado com Ed25519; chave privada só na central; IDs financeiros apenas para conciliação; instalação com id aleatório (sem fingerprint) | M005 | Implementada (verificação); central pendente |
| **D29** | Central de licenças como serviço independente (`licencas.cbini.com.br`, sugerido); XImport não envia código/projetos/diagnósticos; mural com cache local | M005 | Proposta |
| **D30** | Pagamentos: Stripe Checkout (Pix ≥ R$ 0,50 e cartão) como principal; Pix bancário direto só se valores < R$ 0,50 forem estratégicos e viáveis | M005 | Proposta (aguarda aprovação, contas de teste e parecer contábil) |
| **D32** | Engenharia Evolutiva como TIPO de missão no motor existente + aba Evolução (sem módulo paralelo) | M006 | Implementada |
| **D33** | Fonte de verdade explícita: marcos do ciclo de vida sobre snapshots imutáveis; divergência obrigatória antes de evoluir; "publicado" manual é declaração auditada | M006 | Implementada |
| **D34** | Executor de IA independente de provedor com orçamento/timeout/cancelamento/permissões negadas; uma execução por missão; adaptador OpenCode só após validação de contrato e aprovação | M006 | Executor implementado; adaptador pendente |
| **D35** | Política de dados por projeto: código-fonte não vai ao provedor por padrão; liberação só por admin, auditada | M006 | Implementada |
| **D36** | Sandbox: executor separado + Podman rootless (evoluir para gVisor); nunca socket Docker | M006 | Proposta (`docs/sandbox.md`) |
| **D37** | Acesso estável: Cloudflare Tunnel + Access + login próprio; devctl e commit visível no curto prazo | M006 | devctl implementado; Tunnel proposto |
| **D38** | XImport Studio: começar por diff + preview com aprovação; chat depois; mesmo backend de missões | M006 | Visão registrada |
| **D39** | Stack de referência da adaptação = aplicação web **estática** construída com npm (SPA/SSG sem backend gerenciado). Fora dela a prontidão **bloqueia com motivo** (Supabase, SSR, funções, segredos expostos, sem lockfile npm). Transformações determinísticas, sem IA; versão adaptada = árvore imutável endereçada por conteúdo (`data/adapted/<hash>`) — o original nunca muda | M007 | Implementado |
| **D40** | Executor do sandbox = **processo separado** no host da VM (usuário `ximport-runner`, Podman rootless), comunicando-se com a API **só por fila em diretório** (`data/runner/*`, gravação atômica, validação estrita nos dois lados). A API nunca cria processos nem importa o executor (regra em `tests/arch`). Política de contêiner pura e testada: `--network=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, limites, `--pull=never`, imagem por digest, montagens só nas raízes permitidas, nunca socket | M007 | Implementado; homologação na VM pendente |
| **D41** | "Concluído" = **verificado pelo executor**, não código de saída nem declaração: saída presente, sem resíduo da plataforma, sem credenciais no bundle, sem links/arquivos especiais, artefato imutável com hash, evidência com SHA-256; implantação só com health check que confirma o hash servido, rollback automático em falha; API rebaixa resultados incoerentes. Execução real (`apply`) exige aprovação de administrador; simulação mostra os comandos exatos e nunca conta como verificada | M007 | Implementado |
| **D42** | Abertura pública como **código-fonte disponível**: `LICENSE` com todos os direitos reservados até a aprovação da CFVL; histórico Git preservado (sem reescrita, tags intactas); dados sensíveis saneados no HEAD | M008 | Proposto ao fundador |
| **D43** | Memória permanente com **fonte única por assunto** e porta de entrada canônica (`AGENTS.md` → `docs/status.md` → `docs/handoff.md`); README em en/pt-BR/es sincronizados; docs internos em pt-BR | M008 | Implementado |
| **D44** | Colaboração: issue → branch → PR com CODEOWNERS (fundador) → testes + auditoria de segredos → merge; `Signed-off-by` (DCO proposto) e `Assisted-by:` para IA; contribuições externas de código só após termos da licença; CI somente leitura, actions por SHA | M008 | Implementado (documentos); DCO/CLA a decidir |
| **D45** | Licenciamento recomendado: **modelo B** — CFVL "uso gratuito para todos (pessoal e comercial), contribuição voluntária nunca condicionante", certificado Ed25519 só como **comprovante de apoio** (sem ativação), cláusula de continuidade, restrição apenas a revender o XImport como serviço gerenciado e às marcas; C (mínimo obrigatório) desaconselhado; A (AGPL) como alternativa | M009 | Proposto ao fundador (`docs/cfvl.md` v0.2) |
| **D46** | Primeiro push por **HTTPS com token temporário** (Contents + Workflows) numa **cópia administrativa separada** criada a partir de um bundle; nunca pela chave SSH de leitura, nunca com armazenamento de credenciais, nunca `--force`/`--mirror` | M009 | Procedimento testado (passos sem rede) |
| **D47** | Riscos históricos (infraestrutura de desenvolvimento; contagens de produto comercial) **aceitáveis para o repositório privado**; para a abertura pública recomenda-se aceitar (risco baixo), com opções de saneamento documentadas | M009 | Decisão do fundador antes da abertura |
| **D48** | Slogan oficial: *Your code. Your server. Your autonomy.* / *Seu código. Seu servidor. Sua autonomia.* / *Tu código. Tu servidor. Tu autonomía.* (coerente com o painel) | M009 | Implementado |
| **D49** | Confidencialidade comercial: produtos da CBini nunca são citados em conteúdo público; histórico `v0.3.0`–`v0.6.0` permanece **somente privado**; publicação por **baseline órfã `v0.6.1`** em novo repositório público (o atual passa a ser o repositório privado). Revoga a conclusão "histórico aceitável" de D47 | Auditoria de confidencialidade | Proposto; execução após autorização |
| **D50** | FreeValue — diretrizes v0.3 do fundador: uso gratuito pessoal e comercial, perpétuo, contribuição voluntária, nenhum bloqueio, certificado de apoiador opcional, central financeira independente e posterior, funcionamento independente dos servidores da CBini | Auditoria de confidencialidade | Aguardando aprovação final do texto |
| **D51** | **Licença Apache 2.0** para a versão pública (texto oficial, sem restrições adicionais; `NOTICE` com atribuições e marcas). FreeValue passa a ser **apenas filosofia** de contribuição voluntária; licença própria (CFVL/FVL), central financeira, certificados, pagamentos e ativação **suspensos**. Supera D42, D45 e D50 | 2026-12 | Implementado (0.6.1) |
| **D52** | Publicação por **baseline pública única `v0.6.1`** (repositório independente, um commit, sem ancestralidade); histórico anterior apenas no repositório privado; regra 13 do `AGENTS.md` | 2026-12 | Implementado (aguardando push do mantenedor) |
| **D31** | Exclusão de projetos em duas etapas (lixeira → exclusão definitiva por admin com confirmação digitada); snapshots compartilhados nunca removidos | M005 | Implementada |

## Decisões técnicas revisáveis
- **T1** Núcleo sem dependências externas (regra automática). Inclui `engine/`.
- **T2** Rate limit 300 req/min (o polling consome ~60/min); sem exceção por cabeçalho.
- **T3** CSP `default-src 'self'`; `style-src 'unsafe-inline'` ainda necessário (Tailwind/estilos inline).
- **T4** SPA estática via `@fastify/static` (`wildcard: false`: assets são listados no start — reiniciar após novo build).
- **T5** Relatório Markdown renderizado sob demanda a partir das mesmas linhas do JSON.
- **T6** Upload multipart lê todas as partes (campos antes ou depois do arquivo).
- **T7** Reanálise substitui inventário/achados do snapshot; diagnósticos de outras versões de regras permanecem.
- **T8** Polling para progresso; tempo decorrido calculado pelo servidor; nenhuma porcentagem estimada.
- **T9** Logotipo do XImport em SVG inline (seta de importação entrando num servidor), sem fontes ou CDNs externos.

## Perguntas em aberto para o fundador (2026-12)
1. Publicar a baseline `v0.6.1` e configurar o repositório (`docs/release.md` §3).
2. Homologação no VirtualBox e, depois, instalação controlada numa VPS de produção (`docs/install.md` §4).
3. Ativação da IA (`docs/ai-activation.md` §6) e reativação do CI.
