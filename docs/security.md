# Segurança — CBini XImport

Segurança é requisito arquitetural. Este documento diferencia **o que está implementado e testado** do que é apenas **planejado**.

## 1. Modelo de ameaça (0.3)
Entrada não confiável: qualquer ZIP, qualquer URL e todo o conteúdo do projeto importado — inclusive instruções escritas para IAs (README, AGENTS.md, comentários). O XImport **só lê** esse conteúdo como bytes/texto. Nada é executado e nada vira instrução.
Superfície HTTP: painel e API na mesma origem, em loopback; acesso remoto via túnel SSH ou Cloudflare Access.

## 1.1 Correções de segurança da 0.3.0 (Missão 004)
| Problema encontrado | Risco | Correção |
|---|---|---|
| Subconsulta SQL resolvia `plan_id` para a tabela externa → planos de **todos** os projetos em cada projeto | vazamento entre projetos (isolamento lógico quebrado) | vínculo explícito `plans.diagnostic_id`; leitura centralizada em `api/views.ts`; teste de isolamento |
| Com Cloudflare Access ativo, requisição **sem JWT** recebia admin local | acesso administrativo sem autenticação | falha fechada; teste |
| Emissor/JWKS lido do cabeçalho `cf-access-aud` da requisição | forja de tokens com JWKS do atacante | emissor só da configuração (`XIMPORT_CF_ACCESS_TEAM`) |
| Rota `/api/projects/:slug/file/*` (inoperante, mas presente) serviria arquivos do snapshot na origem do painel, sem checagem de papel | XSS persistente via HTML/JS importado; leitura de código | rota removida; regra arquitetural impede reintrodução |
| Cabeçalho `x-import-internal: 1` desativava o rate limit | contorno trivial do limite | exceção removida; teste |
| Rotas de leitura sem verificação de papel | leitura por usuário não autenticado (se Access ativo) | `requireRole('viewer')` em todas as rotas de dados |

## 1.2 Controles adicionados na 0.4.0 (Missão 005)
| Tema | Controle | Onde |
|---|---|---|
| Painel exposto sem autenticação | `XIMPORT_AUTH=local` recusado fora de loopback; instalação usa `password` | `api/server.ts` |
| Senha padrão | inexistente: token de configuração de uso único (24 h, arquivo 0600, hash no banco) | `api/session.ts` |
| Força bruta | bloqueio após 5 falhas (15 min) + rate limit de 10/min nas rotas de login/setup; auditoria sem a senha | `api/session.ts`, `api/server.ts` |
| Roubo de sessão | cookie HttpOnly, SameSite=Strict (Secure com `XIMPORT_COOKIE_SECURE=1`); banco guarda só SHA-256 do token; 12 h absolutas / 2 h ociosas; troca de senha revoga as demais | `api/session.ts` |
| Recuperação | somente quem tem acesso ao servidor (CLI `scripts/admin.ts`); senha temporária com troca obrigatória | `scripts/admin.ts` |
| Exclusão acidental | lixeira + exclusão definitiva só admin, confirmação digitada; remove apenas snapshots órfãos dentro de `snapshotsDir` | `db/repo.ts`, `api/server.ts` |
| Credenciais de provedores de IA | só o NOME da variável de ambiente é gravado; valor nunca persiste nem aparece na auditoria (teste com canário) | `api/engineering.ts` |
| SSRF via provedor | URL configurável apenas por admin; http/https, sem credenciais na URL, sem redirecionamentos, timeout e limite de 2 MiB | `api/engine-opencode.ts` |
| Agentes de IA | nenhuma execução; tarefas com escrita/execução bloqueadas até o sandbox | `engine/missions.ts` |
| Instalador | `--apply` exige root e confirmação; `rm -rf` sempre com `${VAR:?}` e caminho contendo "ximport"; sem `curl | sh`; sem firewall/SSH/DNS; `.dockerignore` impede dados no build; container read-only, sem capabilities, sem socket Docker, porta só em loopback | `deploy/`, `tests/deploy` |
| Licenças | Ed25519; chave privada fora do produto; IDs financeiros não são credencial; id de instalação aleatório | `freevalue/` |

Riscos residuais novos: sem TOTP; um único papel admin na prática (gestão de usuários pela UI pendente); quem tem acesso root ao servidor pode tudo (inclusive remover a verificação de licença — por desenho, não é DRM); o adaptador OpenCode confia no administrador quanto ao destino da URL.

## 1.3 Controles adicionados na 0.5.0 (Missão 006)
| Tema | Controle |
|---|---|
| Execução de IA | 7 barreiras: execução habilitada + motor registrado; missão ativa; dependências/aprovação; somente leitura (sem `write:workcopy`/`exec:sandbox`); uma execução por missão; modelo do catálogo atribuído; orçamento/timeout com tetos do servidor |
| Envio de dados ao provedor | só diagnóstico resumido + memória; código-fonte apenas com `engine.share_code` liberado por admin (auditado) e papel com `read:snapshot` |
| Prompt injection | conteúdo do projeto rotulado como dado não confiável; ferramentas negadas no motor; pedidos de permissão negados automaticamente e registrados |
| Entregáveis de agentes | só documentos de memória conhecidos, ≤ 200 mil caracteres; descartados se a execução for interrompida |
| Evolução | produção nunca alterada diretamente; marcos "publicado" manuais auditados; comparação usa só metadados (hash), sem ler conteúdo |
| Implantação | token inicial fora do log; evidências com segredos mascarados; auditoria de todo o histórico Git |

## 1.4 Controles adicionados na 0.6.0 (Missão 007)
| Tema | Controle |
|---|---|
| Execução de código importado | só no executor separado (usuário `ximport-runner`, Podman **rootless**), nunca na API nem no host de desenvolvimento; API sem `child_process` e sem importar o executor (`tests/arch`) |
| Contêiner | política única (`sandbox/policy.ts`): `--network=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, memória/CPU/PIDs/tmpfs, `--pull=never` + imagem por digest, montagens só nas raízes permitidas, nunca socket, variáveis com nome de credencial recusadas, porta só em `127.0.0.1` |
| Canal API ↔ executor | fila em diretório com gravação atômica, validação estrita nos dois lados, sem acesso do executor ao banco/config; ACL mínima (`runner-setup.sh`) |
| Verificação | sucesso só com evidências conferidas pelo executor (saída, resíduos de plataforma, credenciais no bundle, links/arquivos especiais, hash); API rebaixa resultados incoerentes |
| Aprovação | jobs `apply` exigem administrador; simulação nunca conta como verificada |
| Implantação | health check confirma o hash servido; rollback automático; aplicação com raiz somente leitura e CSP |
| Isolamento real | autoteste com contêineres reais obrigatório antes de ativar o serviço (rede/DNS, FS, capabilities, socket, memória, PIDs, tempo) |
| IA | adaptador OpenCode: sessão com todas as ferramentas negadas, permissões rejeitadas, contexto delimitado como não confiável; criado só com 3 chaves |

## 1.5 Publicação (0.6.1)
Repositório público a partir de baseline única, sem histórico interno; conteúdo versionado sem referências a produtos comerciais, clientes ou infraestrutura privada (`AGENTS.md` regra 13). CI: token somente leitura, sem `pull_request_target`, actions fixadas por SHA, checkout sem persistir credenciais. Licença Apache 2.0. Divulgação de vulnerabilidades: `SECURITY.md`.

## 2. Controles implementados (com testes)
| Ameaça | Controle | Onde |
|---|---|---|
| ZIP Slip / path traversal | validação de cada nome (`..`, absolutos, `\`, unidade, NUL, controle, profundidade, tamanho); validação de **todas** as entradas antes de gravar qualquer arquivo; confinamento à raiz | `safe/paths.ts`, `safe/zip.ts` |
| Symlinks, hardlinks, especiais | symlink/FIFO/dispositivo/socket **rejeitados**; arquivos criados com `O_EXCL\|O_NOFOLLOW`, modo 0644 (sem exec/setuid); `nlink` verificado no snapshot | `safe/zip.ts`, `safe/snapshot.ts` |
| Sobrescrita | destino deve estar vazio; `O_EXCL`; duplicatas e colisões case/normalização rejeitadas; conflito arquivo/diretório rejeitado | `safe/zip.ts` |
| Zip bomb | limites aplicados **durante a descompressão sobre bytes reais**: por arquivo, total, razão de compressão, nº de entradas, tempo (AbortSignal); entradas sobrepostas e EOCD ambíguo rejeitados; ZIP aninhado **não** expandido; CRC32 e tamanho declarado conferidos | `safe/zip.ts` |
| Arquivos sensíveis | `.env*` e chaves **nunca gravados**; de `.env` só nomes; `.git/` e `node_modules/` não descompactados | `safe/paths.ts`, `safe/zip.ts` |
| SSRF | só `https://github.com/{dono}/{repo}[/tree/{ref}]`; lista fixa de hosts; sem credenciais/porta/query; traversal/codificação rejeitados na string original | `safe/net.ts` |
| DNS rebinding | resolve → valida **todos** os IPs → conecta ao IP validado (SNI/Host = nome); sem segunda resolução; cada redirecionamento é revalidado | `safe/net.ts` |
| Redirecionamentos | manual, máx. 3, só https e hosts permitidos | `safe/net.ts` |
| IPs não públicos | bloqueio de privados, loopback, link-local/metadata, CGNAT, multicast, reservados, IPv4-mapeado, NAT64, 6to4, documentação; IPv6 somente `2000::/3` | `safe/net.ts` |
| Download | limite real de bytes (não confia em Content-Length), timeout, arquivo parcial removido | `safe/net.ts` |
| Execução de código importado | proibida; teste arquitetural bloqueia `child_process`, `eval`, `vm`, `import()` etc. em módulos de produção; `scan/` é offline | `tests/arch` |
| Vazamento de segredos | achados sem valores, com **classe** (pública/privada/administrativa/exemplo); `redactSecrets` em erros e auditoria; canários varrendo SQLite, WAL, backup, relatório, histórico, overview; hosts `*.supabase.co` mascarados | `scan/secrets.ts`, `scan/env.ts`, `tests/*` |
| Isolamento lógico entre projetos | leituras sempre por `snapshot_id` do projeto; troca de versão aceita só snapshot do próprio projeto | `api/views.ts`, `db/repo.ts`, `tests/api` |
| Integridade na reanálise | `verifySnapshot` antes de ler | `api/server.ts` |
| Indexação acidental | `X-Robots-Tag: noindex, nofollow` em todas as respostas + meta robots | `api/server.ts`, `app/index.html` |
| Integridade do original | snapshot somente leitura + manifesto SHA-256 verificável; cópia de trabalho separada | `safe/snapshot.ts` |
| Auditoria | append-only (trigger) com hash encadeado e verificação | `db/index.ts` |
| Backup | API de backup online do SQLite (consistente em WAL) + `integrity_check` + cópia em arquivo único, 0400, sem sobrescrever | `db/index.ts` |
| Quota | limite lógico (configurável) e físico (`statfs`) — vale o menor | `safe/quota.ts` |

Limites iniciais (D12, `safe/limits.ts`): ZIP 100 MB · total 500 MB · 20.000 entradas · 25 MB/arquivo · razão 100:1 (a partir de 1 MiB) · profundidade 20 · caminho 255 · timeout 120 s · `.env` ≤ 256 KiB.

## 3. Isolamento: organizacional x efetivo
| Tipo | O que é | Estado |
|---|---|---|
| **Organizacional** | separação por convenção: um diretório por snapshot, linhas por `project_id`, cópias de trabalho separadas, slugs | **Implementado** |
| **Efetivo** | barreira imposta pelo sistema operacional/runtime: usuário, rede, cgroups, sistema de arquivos e credenciais distintos | **Implementado para builds/aplicações (0.6.0)** via executor Podman rootless; **não homologado** (autoteste real pendente na VM). Quota de disco por job: pendente |
Só há execução de código importado dentro desse isolamento. Até a homologação, não o apresente como comprovado.

## 4. Riscos residuais conhecidos
1. **Snapshot preserva o original:** um segredo presente em arquivo-fonte (ex.: JWT service_role no código) **permanece no snapshot** (somente leitura, dir. 0700). O banco, o relatório e os logs **não** o contêm. Mitigação: o achado é crítico e o plano exige rotação. Futuro: política opcional de redação em cópias de trabalho.
2. **Leitor de ZIP próprio** (ver `docs/decisions.md` T2). Revisar/substituir por biblioteca madura com aprovação.
3. **Auditoria encadeada** detecta adulteração parcial, não protege contra quem controla o arquivo do banco. Futuro: ancorar o último hash fora do banco.
4. **Download real do GitHub não foi exercitado** nesta missão.
5. **Heurísticas** (regex) podem não detectar segredos ofuscados ou padrões novos.
6. **TOCTOU local:** o diretório `data/` deve ser acessível somente ao usuário do serviço (0700). Outro processo com o mesmo usuário poderia alterar arquivos entre etapas.
7. **`npm audit` não é garantia:** só consulta vulnerabilidades *conhecidas* de uma fonte, não detecta pacotes maliciosos novos, typosquatting nem comportamento. Será apenas **uma** entrada da futura auditoria de dependências (revisão humana, `--ignore-scripts`, lockfile, sandbox).
8. **Autenticação:** modo local (admin implícito) só é seguro porque o servidor escuta em loopback. Contas próprias existem desde a 0.4 (modo `password`); TOTP pendente. Não exponha a porta.
11. **Sandbox (0.6.0):** AppArmor × user namespaces no Ubuntu 24.04 pode impedir o rootless; a instalação de dependências npm exige rede (hoje negada — proxy com lista permitida pendente); sem quota de disco por job; aplicação implantada usa rede `pasta` (saída possível) para publicar no loopback; gVisor não adotado.
12. **Histórico Git:** o histórico de desenvolvimento anterior à publicação é mantido somente em repositório privado; o repositório público parte de uma baseline sem ancestralidade (`docs/release.md`).
9. **CSRF / DNS rebinding (corrigido na 0.3.0):** loopback não protege contra páginas maliciosas no navegador do operador (multipart é requisição "simples"). Mutações exigem `X-XImport-Request: 1` (força preflight CORS, não autorizado) e recusam `Sec-Fetch-Site: cross-site`; `Host` precisa estar em `127.0.0.1/localhost/[::1]` ou `XIMPORT_ALLOWED_HOSTS`.
10. **Recursos:** um ZIP grande ocupa a única vaga da fila; uploads são limitados a 110 MiB e o tempo de importação a 120 s.

## 5. Planejado (ainda NÃO existe)
- **Autenticação:** TOTP e gestão de múltiplos usuários pela interface. (A validação do JWT do Cloudflare Access com `jose` já existe desde a 0.3/0.4 — modo `cf-access`, falha fechada.)
- **Sandbox:** implementado na 0.6.0 (§1.4). Pendentes: proxy de registro npm com lista permitida, quota de disco, gVisor.
- **Preview:** origem separada (domínio distinto, D6), CSP restritiva, sem credenciais administrativas, atrás do Cloudflare Access por projeto.
- **Testes em navegador real:** executar Playwright/Chromium **somente no sandbox (D5) ou em máquina de testes**, apontando para o preview. **Não** instalar navegadores neste container e **não** enfraquecer a CSP do OpenCode (nada de relaxar cabeçalhos para "fazer o teste passar"). Até lá, testes de UI usam renderização sem navegador (ex.: testes de componentes) e checagens de CSP estáticas.
- **Redimensionamento de armazenamento** (por ambiente e por projeto): ver §6.

## 6. Armazenamento e redimensionamento
- O limite lógico vive em `settings` com escopo `global`, `environment` ou `project`. A resolução é: projeto → global.
- Aumentar um limite lógico = decisão humana registrada em `approvals` + `audit_events`. Aumentar o **volume físico** (VPS/disco) é ação externa do operador; o XImport apenas lê o espaço livre real e para quando o menor dos dois acaba.
- Recomendação: por ambiente (ex.: staging com cota própria) e por projeto (cota por projeto para impedir que um projeto consuma o orçamento dos demais).

## 7. Backups
`backupDb()` gera cópia consistente do SQLite. **Não** copie `*.db` com `cp` enquanto o serviço roda (dados recentes ficam em `*.db-wal`). Os snapshots são imutáveis e endereçados por hash; copiar `data/snapshots/` é seguro. Agendamento e retenção: missão futura (aprovação). Testar **restauração**, não só a cópia.
