<div align="center">

<img src="app/public/favicon.svg" width="96" height="96" alt="Logotipo do CBini XImport">

# CBini XImport

**Migração, Implantação Inteligente de Aplicações e Engenharia Evolutiva**

*Seu código. Seu servidor. Sua autonomia.*

[![Versão](https://img.shields.io/badge/vers%C3%A3o-0.6.1-e5484d)](CHANGELOG.md)
[![Estado](https://img.shields.io/badge/estado-development%20preview%20·%20n%C3%A3o%20pronto%20para%20produ%C3%A7%C3%A3o-orange)](docs/status.md)
[![Licença: Apache-2.0](https://img.shields.io/badge/licen%C3%A7a-Apache--2.0-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A524-339933?logo=node.js&logoColor=white)](package.json)
[![Plataforma](https://img.shields.io/badge/alvo-Ubuntu%2024.04%20LTS-E95420?logo=ubuntu&logoColor=white)](docs/install.md)

[English](README.md) · **Português** · [Español](README.es.md)

</div>

---

## Apresentação

O **CBini XImport** ajuda a trazer aplicações criadas em plataformas externas para uma infraestrutura **sua**. Ele importa o código, compreende sua engenharia, planeja a migração, gera uma versão adaptada, faz o build e os testes num sandbox isolado, implanta no seu servidor com aprovação humana e continua evoluindo o sistema depois.

**Escopo atual:** a análise e o planejamento cobrem projetos Lovable / React / Vite / Supabase. Adaptação, build e implantação hoje atendem **aplicações web estáticas sem backend gerenciado**. Projetos que dependem do Supabase são analisados e planejados, mas a adaptação fica **bloqueada com o motivo explícito** até a migração de banco e autenticação ser construída e comprovada.

Desenvolvido pela **[CBini Soluções em TI](https://www.cbini.com.br)** (Brasil). Criado por **Cristhian Bini**, Founder, Creator & Product Owner.

> **Development Preview — não pronto para produção.** A versão **0.6.1** é uma *prévia de desenvolvimento*. Tudo abaixo está implementado e coberto por testes automatizados, mas **nenhuma instalação independente foi homologada ainda**. Builds e implantações reais no sandbox só rodam numa VM dedicada (Ubuntu 24.04 + Podman rootless), e essa homologação é o próximo marco. Os agentes de IA estão implementados, mas **desativados** até autorização explícita.

## Por que o XImport?

Criar uma aplicação não deveria significar ficar preso para sempre à plataforma onde ela nasceu. O XImport existe para que desenvolvedores e empresas possam **compreender, adaptar, implantar e continuar evoluindo** suas aplicações em infraestrutura que controlam, com a IA fazendo o trabalho pesado e **pessoas aprovando cada etapa crítica**.

## O problema

| Dor | O que o XImport faz |
|---|---|
| Aplicações geradas em plataformas hospedadas ficam presas a elas (execução, banco, autenticação, cobrança) | Importa, analisa e adapta para rodar no seu servidor |
| Ninguém sabe o que o código gerado realmente contém | Análise estática com **evidência, confiança e base** em cada achado (fato × inferência × requer validação) |
| Migrar às cegas derruba a produção | Versões imutáveis, verificação de prontidão que **bloqueia explicando o motivo**, aprovações, rollback |
| Depois de migrar, o sistema não consegue evoluir | **Engenharia Evolutiva**: linha de vida das versões, detecção de divergência, solicitações em linguagem natural que viram missões de engenharia |
| Ferramentas de IA que executam código não confiável ou guardam suas chaves | Código importado **nunca é executado** no servidor do XImport; builds só num executor isolado; provedores de IA usam as **suas** chaves de API, nunca assinaturas pessoais |

## Diferenciais

- **Engenharia, não geração de código.** O valor do XImport é *conhecer* o sistema (memória, diagnóstico, decisões) e *proteger a produção*. Ele não tenta ser mais um gerador de aplicativos.
- **Verificado, não declarado.** Uma etapa só é "concluída" quando o sistema confere as evidências: saídas, hashes, health checks. Código de saída e declarações de IA não bastam.
- **Governança humana.** *A IA executa. O humano decide.* Execução real, implantação e migração de dados exigem aprovação explícita.
- **Auto-hospedado e portável.** Um serviço `docker compose` mais um executor de sandbox separado, sem depender da nuvem do fornecedor.

## Estado das funcionalidades

Legenda: ✅ implementado e validado por testes automatizados · 🧪 implementado, exercitado só em simulação/dublês de teste (execução real pendente de homologação) · ⏸️ implementado, desativado até autorização · 📐 planejado

| Área | Capacidade | Estado |
|---|---|---|
| Importação | ZIP e GitHub público com defesas (zip slip, zip bomb, symlinks, SSRF/DNS rebinding), fila em segundo plano com progresso real, detecção de duplicidade, versões imutáveis e rollback | ✅ |
| Análise | Classificação arquitetural (SPA/SSR/SSG/híbrida/API; Next.js, Nuxt, Remix, Astro, SvelteKit, TanStack Start…), inventário de tecnologias, uso do Supabase, Edge Functions, integrações, credenciais classificadas **sem guardar valores** | ✅ |
| Planejamento | Diagnóstico por capacidade, plano de migração, relatório Markdown idêntico ao painel | ✅ |
| Adaptação | Prontidão para a stack de referência (web estática com npm); versão adaptada independente e reprodutível; diff de cada alteração | ✅ |
| Sandbox | Política Podman rootless (sem rede, raiz somente leitura, sem capabilities, limites de recursos, nunca socket de contêiner); autoteste de isolamento | 🧪 |
| Build e testes | `npm ci --ignore-scripts` → build → testes no sandbox; artefato verificado pelo sistema com evidência SHA-256 | 🧪 |
| Implantação | Release no seu servidor com health check que confirma o artefato servido; rollback automático e manual; recuperação após reinício | 🧪 |
| Evolução | Linha de vida (importado/adaptado/homologado/publicado), comparação por hash, divergência, solicitações → missões | ✅ |
| Engenharia multiagente | 8 papéis, modalidades de equipe, missões com dependências e aprovações, memória versionada do projeto, catálogo real de modelos | ✅ |
| Execução por IA | Executor independente de provedor (orçamento, tempo, cancelamento, ferramentas negadas) e adaptador OpenCode validado contra a especificação oficial | ⏸️ |
| Administração | Contas locais (sem senha padrão, token de configuração de uso único), sessões, bloqueio, auditoria append-only com hash encadeado, backups online | ✅ |
| Instalador | Ubuntu 24.04 + Docker Compose e instalação do executor do sandbox (simulação por padrão) | 🧪 |
| XImport Studio | Ambiente de dois painéis: conversa/plano/aprovações + preview/código/diff/logs | 📐 |
| Publicação e migração de banco | Publicação por Cloudflare Tunnel/DNS; Supabase → PostgreSQL/autenticação próprios | 📐 |

**Homologado em ambiente real:** ainda nada. A primeira instalação independente será numa VM VirtualBox com Ubuntu Server 24.04 LTS ([roteiro](docs/install.md)).

## Como funciona

```mermaid
flowchart LR
    A[ZIP ou repositório<br/>público do GitHub] --> B[Importação segura<br/>snapshot imutável]
    B --> C[Análise estática<br/>arquitetura · tecnologias · segredos]
    C --> D[Diagnóstico e<br/>plano de migração]
    D --> E[Versão adaptada<br/>original intacto]
    E --> F[Build e testes no sandbox<br/>Podman rootless · sem rede]
    F --> G{Aprovação<br/>humana}
    G --> H[Implantação no seu servidor<br/>health check]
    H --> I[Engenharia<br/>evolutiva]
    I -. solicitação de mudança .-> D
    H -. falha .-> R[Rollback automático]
```

Este é o fluxo-alvo. Cada etapa está implementada e coberta por testes automatizados. A cadeia completa **ainda não rodou de ponta a ponta em infraestrutura real** (é o marco da homologação).

## Arquitetura

```mermaid
flowchart TB
    UI[Painel administrativo<br/>React 19 · Vite · Tailwind] -->|API JSON tipada| API[API<br/>Fastify 5 · Zod]
    API --> CORE[Núcleo — zero dependências externas<br/>safe · scan · db · jobs · engine · adapt · freevalue]
    CORE --> DB[(SQLite<br/>WAL · auditado)]
    CORE --> SNAP[(Snapshots imutáveis<br/>e versões adaptadas)]
    API -->|só enfileira| SPOOL[[Fila de jobs<br/>em diretório]]
    SPOOL --> RUN[Executor do sandbox<br/>processo separado no host]
    RUN -->|podman run · montado pela política| CT[Contêineres rootless<br/>build · teste · aplicação]
    API -. desativado até autorização .-> ENG[Adaptador de IA<br/>OpenCode dedicado]
```

- **TypeScript em Node.js 24** (remoção nativa de tipos; sem transpilador em produção).
- A **API nunca executa nada**, só enfileira jobs. O executor é um processo separado no host da VM, com usuário próprio, sem acesso ao banco nem à configuração do XImport.
- A análise estática é **offline e pura**. Regras arquiteturais são garantidas por testes (sem `child_process`, `eval` ou rede no núcleo).

## Engenharia multiagente

Oito papéis de engenharia (analista, arquiteto, banco de dados, segurança, desenvolvedor, qualidade, infraestrutura e implantação) são agrupados dinamicamente conforme a modalidade (*Econômico*, *Inteligente*, *Potência Máxima*, *Personalizado*). Um plano vira uma missão com tarefas, dependências, aprovações, journal e memória versionada do projeto. Os modelos vêm do catálogo real do motor conectado. O conteúdo do projeto é sempre tratado como **dado não confiável**, nunca como instrução. A execução por IA está implementada e **desativada** ([proposta de ativação](docs/ai-activation.md)).

## Sandbox e isolamento

Cada fase do build roda num contêiner Podman rootless criado por uma única política testada: `--network=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, limites de memória/CPU/PIDs, `--pull=never` com imagem fixada por digest, montagens restritas às raízes permitidas e aplicações publicadas só em `127.0.0.1`. **Nunca se monta socket de contêiner.** O executor recusa jobs reais se o Podman não estiver em modo rootless, e o instalador só o ativa depois de um autoteste de isolamento aprovado ([detalhes](docs/sandbox.md)).

## Importação e migração

A importação aceita ZIP ou repositório **público** do GitHub. Os arquivos são validados antes de qualquer byte ser gravado, e valores de `.env` e chaves nunca são armazenados. A adaptação começa por uma **stack de referência** (aplicações web estáticas construídas com npm). Projetos fora dela são bloqueados com o motivo explícito (por exemplo, backend Supabase, SSR, funções de servidor ou segredos expostos), em vez de serem "suportados" no papel. A migração de banco, usuários e arquivos está planejada como missões próprias, sempre com aprovação.

## Implantação independente

O build gera um **artefato imutável** identificado por SHA-256. A implantação serve exatamente esse artefato, e o health check precisa informar o mesmo hash; se falhar, a release anterior volta automaticamente. As releases são restauradas após reinício da VM. Cada job guarda logs e um arquivo de evidência com hash próprio.

## Engenharia Evolutiva

Um sistema migrado que não pode ser mantido volta a depender de alguém. O XImport mantém a **linha de vida das versões** (importado, adaptado, homologado, publicado), compara versões por hash, detecta divergência com o que está em produção e transforma solicitações em linguagem natural em missões só com os especialistas necessários, com a proteção da produção embutida (análise → aprovação → desenvolvimento isolado → testes → preview → aprovação → atualização controlada → validação).

**XImport Studio (planejado):** ambiente de dois painéis, com conversa, plano e aprovações à esquerda e preview, código, diff, logs e implantação à direita, construído sobre o motor de missões, o sandbox e a evolução que já existem ([visão](docs/evolution.md)).

## Autonomia tecnológica

Propriedades verificadas no código, não promessas:

- **Sem chamadas à CBini.** O XImport não contata serviços da CBini. O uso de rede de saída se limita às importações do GitHub e ao motor de IA que **você** configura.
- **Nenhum bloqueio por licença.** Não existe ativação, chave de licença nem certificado: o uso é livre sob a Apache License 2.0.
- **Seus dados ficam com você.** Banco SQLite, snapshots imutáveis, artefatos e backups ficam no seu servidor; a desinstalação preserva os dados por padrão.
- **Suas chaves de IA, sua escolha.** Provedores só são acessados pelo motor que você configura, com suas próprias chaves de API e limites de gasto. O código-fonte nunca vai a um provedor sem liberação explícita de um administrador, por projeto.

## Segurança e governança humana

- Código importado nunca é executado no servidor do XImport; todo conteúdo é dado não confiável.
- **Valores** de credenciais nunca são armazenados, registrados ou exibidos; só nomes, classes e locais.
- Painel em loopback por padrão; acesso remoto por túnel SSH ou Cloudflare Access (falha fechada).
- Sem senhas padrão; auditoria append-only com hash encadeado.
- Execução real, implantação, migração de dados e ativação da IA exigem aprovação humana.

Relate vulnerabilidades em privado: [SECURITY.md](SECURITY.md).

## Requisitos e instalação

| | Mínimo | Recomendado |
|---|---|---|
| Sistema | Ubuntu Server 24.04 LTS (64 bits) | idem (Ubuntu 26.04: a avaliar) |
| CPU / RAM | 2 vCPU / 4 GiB (com sandbox) | 4 vCPU / 8 GiB |
| Disco | 20 GiB livres | 60 GiB |

```bash
git clone https://github.com/cristhianbini/ximport.git && cd ximport   # disponível quando o repositório for público
bash deploy/preflight.sh                 # verificações somente leitura
bash deploy/install.sh                   # simulação: mostra exatamente o que será feito
sudo bash deploy/install.sh --apply      # instala o XImport (Docker Compose, só loopback)
sudo bash deploy/runner-setup.sh --apply # executor do sandbox (Podman rootless) + autoteste de isolamento
```

O painel escuta só em `127.0.0.1:8787`; acesse por túnel SSH. ⚠️ Os scripts são validados por testes automatizados de simulação, mas **ainda não foram homologados em máquina real**. Guia completo: [docs/install.md](docs/install.md).

Desenvolvimento: `npm ci --ignore-scripts && npm run check && npm start`.

## Capturas de tela

Capturas reais e sanitizadas serão publicadas após a primeira homologação ([diretrizes de captura](docs/assets/screenshots/README.md)). Espaços reservados:

| Espaço | Tela | Estado |
|---|---|---|
| 1 | Visão geral | captura pendente |
| 2 | Importação com progresso real | captura pendente |
| 3 | Análise de arquitetura e tecnologias | captura pendente |
| 4 | Adaptação e implantação (diff, jobs do sandbox, evidências) | captura pendente |
| 5 | Linha de vida da evolução | captura pendente |
| 6 | Missões de engenharia e aprovações | captura pendente |
| 7 | App de referência implantado (VM) | captura pendente |

## Roadmap

| Versão | Foco | Estado |
|---|---|---|
| 0.3–0.5 | Importação segura, análise, autenticação, central de engenharia, engenharia evolutiva, executor de IA | ✅ entregue |
| **0.6** | Adaptação, executor do sandbox, build/implantação/rollback verificados, benchmark de referência | ✅ entregue · homologação pendente |
| **0.6.1** | Primeira versão pública: Apache License 2.0, documentação, Development Preview | ✅ atual |
| 0.7 | Correções da homologação, primeira execução de IA somente leitura autorizada, proxy de registro npm, TOTP e usuários | 📐 |
| 0.8 | Agentes de IA escrevendo em cópias de trabalho no sandbox; diff + preview (primeiro passo do Studio) | 📐 |
| 0.9 | Migração Supabase → PostgreSQL/autenticação próprios; publicação (Tunnel/DNS) | 📐 |
| 1.0 | Versão estável homologada em servidor independente | 📐 |

Detalhes: [docs/roadmap.md](docs/roadmap.md).

## Documentação

| | |
|---|---|
| Comece aqui (pessoas e agentes de IA) | [AGENTS.md](AGENTS.md) → [docs/status.md](docs/status.md) → [docs/handoff.md](docs/handoff.md) |
| Arquitetura e decisões | [docs/architecture.md](docs/architecture.md) · [docs/decisions.md](docs/decisions.md) |
| Segurança | [SECURITY.md](SECURITY.md) · [docs/security.md](docs/security.md) · [docs/sandbox.md](docs/sandbox.md) |
| Instalação, testes, publicação | [docs/install.md](docs/install.md) · [docs/testing.md](docs/testing.md) · [docs/deployment.md](docs/deployment.md) · [docs/release.md](docs/release.md) |
| IA e evolução | [docs/ai-activation.md](docs/ai-activation.md) · [docs/evolution.md](docs/evolution.md) |
| Licença | [LICENSE](LICENSE) (Apache 2.0) · [NOTICE](NOTICE) · [docs/freevalue.md](docs/freevalue.md) · [MANIFESTO.md](MANIFESTO.md) |

## Colaboradores

- **Cristhian Bini**: Founder, Creator & Product Owner; visão, decisões de produto e todas as aprovações.
- **CBini Soluções em TI**: desenvolvedora e titular dos direitos.
- **Engenharia colaborativa com IA**, sempre sob direção humana: o **Claude** (Claude Opus 5.5, da Anthropic) escreveu a maior parte do código, dos testes e da documentação nas missões 004–009, trabalhando no **[OpenCode](https://opencode.ai)**, o ambiente de desenvolvimento; o **ChatGPT** (OpenAI) deu apoio consultivo nas propostas institucionais, estratégicas e de licenciamento. Veja [CONTRIBUTORS.md](CONTRIBUTORS.md) e [PROVENANCE.md](PROVENANCE.md).

Como contribuir: [CONTRIBUTING.md](CONTRIBUTING.md).

## Licença

O CBini XImport é **código aberto** sob a **[Apache License 2.0](LICENSE)**, licença aprovada pela OSI: você pode usar, modificar e distribuir, inclusive comercialmente, conforme seus termos. As atribuições estão no [NOTICE](NOTICE). Os nomes e marcas CBini, XImport e FreeValue não são licenciados (Apache 2.0, seção 6).

**FreeValue** é a filosofia por trás do projeto, não uma licença: todas as pessoas recebem as mesmas funcionalidades, e reconhecer o valor do software é uma escolha voluntária — divulgar, relatar problemas, contribuir com código. Não há ativação, certificado nem pagamento no XImport ([detalhes](docs/freevalue.md)).

<div align="center">

*A tecnologia é nossa contribuição. O valor é sua escolha.*

**Seu código. Seu servidor. Sua autonomia.** · **A inteligência artificial executa. O humano decide.**

[www.cbini.com.br](https://www.cbini.com.br)

</div>
