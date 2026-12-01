# Engenharia Evolutiva — parecer e arquitetura

## 1. Parecer independente
A pergunta do operador é a certa: **um sistema migrado que não pode ser mantido volta a depender de alguém.** Sem evolução, o XImport resolve a fuga da plataforma uma única vez; com evolução, entrega autonomia contínua. Concordo com a direção, com quatro ressalvas:

1. **Não é um segundo produto.** O risco é construir uma "Lovable própria" e competir com plataformas maduras em geração de código. O diferencial do XImport não é gerar telas; é **conhecer o sistema** (memória, diagnóstico, regras), **proteger a produção** e **manter o histórico**. A evolução deve reaproveitar 100% do motor de missões — e foi assim que foi implementada.
2. **A fonte de verdade precisa ser explícita.** O maior perigo de engenharia evolutiva é o agente alterar uma versão que não é a que está no ar. Por isso a funcionalidade central não é o chat: é a **linha de vida de versões** e a **detecção de divergência**.
3. **Banco de dados é o ponto crítico.** Reverter código é fácil; reverter dados não é. Toda evolução que toca schema ou regra de negócio ganha, por padrão, um plano expandir → migrar → contrair, backup verificado e script de reversão aprovados antes do desenvolvimento.
4. **Sem sandbox, não há evolução real.** Tudo que altera código por agentes fica bloqueado — honestamente — até o isolamento ser homologado (o executor existe desde a 0.6.0). A ordem certa é: instalação homologada → IA somente leitura → sandbox → evolução com escrita.

## 2. Alternativas avaliadas
| Alternativa | Prós | Contras | Decisão |
|---|---|---|---|
| A. Módulo separado de evolução | interface própria | duplica tarefas, aprovações, journal, memória | rejeitada |
| **B. Tipo de missão "evolução" + aba Evolução no projeto** | reaproveita tudo; um só modelo mental | exige linha de vida e diff (que faltavam de qualquer forma) | **adotada (0.5.0)** |
| C. Delegar ao OpenCode/IDE externo | zero código no XImport | perde memória, aprovações, proteção da produção e histórico | rejeitada como base; OpenCode é *motor*, não produto |
| D. Integração com uma plataforma externa de orquestração de agentes | reutiliza infraestrutura existente | cria dependência; foco diferente (fábrica generalista) | opcional no futuro, via `EngineProvider` |

## 3. O que existe na 0.5.0
- **Linha de vida:** marcos `importado` (automático), `adaptado`, `homologado`, `publicado`, `desenvolvimento` (registrados pelo operador e auditados). Snapshots continuam imutáveis.
- **Comparação real entre versões** (por SHA-256 do inventário — sem ler conteúdo) e **divergência** entre a base escolhida e a versão publicada registrada (`aligned` / `diverged` / `unknown`).
- **Solicitação em linguagem natural** (11 categorias, prioridade, versão-base, modalidade) → missão `evolution` com só os especialistas necessários e o fluxo de proteção: análise → planejamento (aprovação) → desenvolvimento isolado → testes → preview → aprovação humana → atualização controlada → validação pós-implantação. Etapas que dependem de sandbox/preview/implantação aparecem **bloqueadas com o motivo**.
- Cancelamento da solicitação cancela a missão. Anexos (imagens, documentos, logs): pendente.
- **0.6.0:** marcos `adaptado` (ao gerar a versão adaptada) e `homologado` (`source = deploy`, após implantação verificada pelo executor) passam a ser registrados automaticamente; as etapas "testes", "preview" e "atualização controlada" têm agora mecanismo real (aba Adaptação e implantação), mas a **escrita de código por agentes** continua bloqueada (`write:workcopy`/`exec:sandbox`).

## 4. Continuidade do ciclo de vida
A memória do projeto (`project_memory`, versionada) acompanha todas as versões; cada execução de agente grava entregáveis como nova versão de memória (`source = agent`) e evidências na tarefa. Próximos passos: registrar incidentes, implantações (`source = deploy`) e releases; Git por projeto com branch por missão dentro do sandbox (um agente por branch; integração sequencial com diff revisável).

## 5. Visão futura: XImport Studio
Interface de dois painéis redimensionáveis — esquerda: conversa com os agentes, plano, progresso e aprovações; direita: preview (desktop/mobile, nova aba), código, banco, logs, testes, diff e implantação — preservando a identidade CBini.
**Opinião:** é a experiência certa **para manutenção**, desde que o painel direito seja *alimentado pelo sandbox* (não por um editor solto) e que toda alteração continue passando por missão → aprovação. Alternativa superior para a primeira entrega: começar pelo **painel de diff + preview lado a lado com aprovação**, que é o momento de maior valor e risco; o chat vem depois, porque a solicitação estruturada já existe. A arquitetura atual (missões, eventos, execuções, memória, comparação) já é o "backend" do Studio — nada precisa ser refeito.
Pré-requisitos: sandbox (D5), preview em origem separada, streaming de eventos (hoje polling, suficiente), Git por projeto.
