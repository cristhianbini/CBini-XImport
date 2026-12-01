# Sandbox de desenvolvimento e preview — arquitetura (D5, D39–D41)

> **Estado 0.6.1: implementado e testado com backend gravador; execução real só na VM de homologação** (`docs/install.md` §4, fases E–J). No ambiente de desenvolvimento nenhum código importado é executado.

## 0. O que existe (0.6.0)
| Peça | Arquivo | Observação |
|---|---|---|
| Política do contêiner | `sandbox/policy.ts` | monta `podman run`; recusa socket, montagens fora das raízes, imagem fora da lista, credenciais no ambiente, limites acima do teto, porta fora do loopback |
| Fila API ↔ executor | `sandbox/spool.ts` | `data/runner/{jobs,claimed,results,runs,artifacts,releases}`, `heartbeat.json`; validação estrita |
| Executor | `sandbox/runner.ts`, `scripts/runner.ts` | install (`npm ci --ignore-scripts`) → build → test; verificações próprias; artefato imutável; implantação com health check e rollback automático; reconciliação após reinício |
| Backend real | `sandbox/podman.ts` | único ponto com `child_process`; `spawn` sem shell |
| Autoteste de isolamento | `sandbox/selftest.ts` (`runner.ts selftest`) | rede/DNS, raiz somente leitura, capabilities, no_new_privs, socket, memória, PIDs, tempo limite |
| Servidor da aplicação | `sandbox/static-server.mjs` | roda no contêiner, raiz somente leitura, CSP, `/__ximport/health` com o hash do artefato |
| Instalação na VM | `deploy/runner-setup.sh` | usuário `ximport-runner`, ACL mínima, imagem por digest, autoteste obrigatório antes de ativar |

**Ainda não:** proxy de registro npm com lista permitida (instalação de dependências precisa de rede — hoje negada), quota de disco por job, gVisor, preview em origem separada com autenticação própria (hoje: loopback da VM + túnel SSH), edição de código por agentes de IA (`write:workcopy`/`exec:sandbox` seguem bloqueadas).

## 1. Requisitos
Ambiente por missão (efêmero) com: limites de CPU/RAM/PIDs/disco/tempo; sistema de arquivos isolado (cópia de trabalho rw + snapshot ro); rede negada por padrão (instalação de pacotes só via proxy de registro com allowlist); credenciais próprias e de homologação, nunca as do XImport ou de outros projetos; sem socket Docker, sem acesso ao host; banco de homologação separado por projeto; preview em **origem diferente** do painel; destruição garantida ao fim; logs e evidências coletados; cancelamento imediato.

## 2. Alternativas
| Opção | Isolamento | Custo/complexidade | Observação |
|---|---|---|---|
| Docker do host com socket montado | **inaceitável** | baixo | dá root no host ao agente — proibido |
| **Podman rootless por job** | bom (namespaces de usuário, sem daemon root) | baixo/médio | recomendado como 1º passo; nativo no Ubuntu 24.04 |
| Podman/Docker + **gVisor (runsc)** | muito bom (kernel em espaço de usuário) | médio | recomendado para código não confiável em produção; custo de desempenho em I/O |
| Firecracker / Kata (microVM) | excelente | alto (KVM, imagens) | para multi-inquilino ou SaaS |
| VM dedicada por projeto (VirtualBox/KVM) | excelente | alto em RAM | bom para homologação manual |
| Kubernetes | bom | muito alto | desproporcional para uma VPS |

**Recomendação:** executor de jobs separado do painel (processo/serviço próprio, usuário de sistema `ximport-runner`) que cria contêineres **Podman rootless** com `--network=none` (fase de build: rede só para um proxy npm com allowlist), `--read-only` + volume da cópia de trabalho, `--cap-drop=ALL`, `--security-opt=no-new-privileges`, `--pids-limit`, `--memory`, `--cpus`, quota de disco (volume em sistema de arquivos com quota/XFS project quota ou loop device), timeout com `podman kill`, imagem base mínima fixada por digest. Evoluir para **gVisor** quando o XImport atender terceiros.

## 3. Fluxo (integração com o que já existe)
missão → tarefa com `write:workcopy`/`exec:sandbox` (hoje bloqueada) → executor cria workspace `data/work/<projeto>/<missão>` (Git, branch da missão, a partir da versão-base) → agente edita (motor com permissão de escrita **somente** nesse diretório) → `npm ci --ignore-scripts` + build + testes no contêiner → artefatos e relatório → preview → aprovação → diff integrado.

## 4. Preview de aplicações importadas
Origem separada (`*.preview.<domínio>` ou porta dedicada em outro host), sem cookies do painel, CSP própria, protegido por Cloudflare Access ou autenticação própria por projeto, expiração automática. O painel **nunca** serve arquivos do projeto (regra automática em `tests/arch`).

## 5. Requisitos para homologar o sandbox
1. Aprovação desta arquitetura. 2. VPS/VM de teste com Podman (≥ 4 GiB RAM). 3. Testes adversariais com fixtures maliciosas sintéticas: fork bomb, consumo de memória, escrita fora do diretório, tentativa de rede, leitura de `/proc`/credenciais, escape por symlink. 4. Medição de recursos. 5. Revisão de segurança independente.
