# Ativação da primeira execução real de IA — proposta para aprovação

> **Status: NÃO ATIVADO.** Executor (`engine/runner.ts`) e **adaptador OpenCode** (`api/engine-opencode-exec.ts`) implementados; o adaptador foi validado contra a especificação oficial (`https://opencode.ai/docs/openapi.json`, consultada em 2026-12-01) e tem testes de contrato (`tests/api/opencode-contract.test.ts`). O motor só é criado com **três chaves**: `XIMPORT_ENGINE_EXECUTION=enabled`, provedor OpenCode ativo cadastrado e `XIMPORT_OPENCODE_WORKDIR`.

## 1. Arquitetura recomendada
XImport → adaptador `EngineProvider` (HTTP) → **instância OpenCode dedicada ao XImport** (não a de desenvolvimento da CBini), rodando como usuário de sistema próprio, com HOME próprio e sem acesso às credenciais do operador → provedor de IA escolhido pelo operador, com **chave de API própria** (nunca assinatura pessoal).
Contrato usado (rotas V2, *experimentais*): `POST /api/session` com `permissions: [{action:'*', resource:'*', effect:'deny'}]`, modelo e diretório → abre `GET /api/event` **antes** de `POST /api/session/{id}/prompt` → consumo por `session.step.ended`/`session.usage.recorded`, texto por `session.text.ended`, fim por `session.execution.succeeded|failed|interrupted` → `permission.asked` respondido com `reject` → cancelamento/tempo/orçamento chamam `POST /api/session/{id}/interrupt`. Entregáveis voltam em blocos ```` ```ximport-artifact doc=<nome> ```` ````; contexto do projeto vai delimitado como DADO NÃO CONFIÁVEL (`engine/prompt.ts`). **Antes de ativar:** conferir o `openapi.json` da versão instalada no OpenCode dedicado (rotas experimentais podem mudar) e rodar os testes de contrato.

## 2. Primeira execução proposta
- **Papel:** Analista de Engenharia e Contexto (tarefa T01 de uma missão), **somente leitura**.
- **Projeto:** o app fictício `examples/reference-app` (ou um repositório público). **Nunca um produto comercial** sem autorização específica.
- **Dados enviados ao provedor:** instruções do papel, título/descrição da tarefa, resumo do diagnóstico (capacidades, arquitetura, nomes de tecnologias) e a memória do projeto. **Código-fonte: não** (política `engine.share_code = false` por padrão; só um administrador libera, por projeto, com auditoria).
- **Ferramentas:** todas negadas no motor (`permissions: [{ tool: '*', effect: 'deny' }]`); qualquer pedido de permissão é negado automaticamente e registrado.
- **Entregáveis aceitos:** somente documentos de memória conhecidos (≤ 200 mil caracteres), gravados como nova versão `source = agent`.

## 3. Limites e controles
| Controle | Valor padrão | Configuração |
|---|---|---|
| Tokens por execução | 200.000 (teto do servidor; a missão pode reduzir) | `XIMPORT_ENGINE_MAX_TOKENS` |
| Custo por execução | US$ 2,00 | `XIMPORT_ENGINE_MAX_COST_USD` |
| Tempo | 10 min | `XIMPORT_ENGINE_TIMEOUT_MS` |
| Concorrência | 1 execução por missão | fixo |
| Cancelamento | botão "Cancelar" / `POST /api/engine/runs/:id/cancel` → interrompe no provedor | — |
| Reinício do servidor | execução marcada `interrupted`; tarefa falha explicitamente | — |
| Auditoria | início, cancelamento, término, consumo, política de código | `audit_events`, `mission_events` |
Recomendação adicional: definir **limite de gasto no painel do provedor** (fora do XImport) como segunda barreira financeira.

## 4. Credenciais necessárias (do operador)
1. Chave de API do provedor de IA escolhido, configurada **na instância OpenCode dedicada** (o XImport não a vê).
2. (Opcional) token de acesso à API do OpenCode dedicado → variável de ambiente cujo **nome** é configurado em Engenharia IA → Provedores.

## 5. Riscos
Custos acima do previsto (mitigado por tetos e limite no provedor); conteúdo do projeto tentando manipular o agente (prompt injection — mitigado por ferramentas negadas e tratamento como dado não confiável); vazamento de dados ao provedor (mitigado por política de código e escolha de provedor com termos adequados); instabilidade da API experimental do OpenCode (mitigado por testes de contrato e versão fixada).

## 6. Procedimento de ativação (após aprovação)
1. Subir OpenCode dedicado (VM de homologação), com usuário e HOME próprios e a chave de API do provedor **só nele**; criar um diretório vazio para as sessões (ex.: `/srv/ximport-agent/empty`). 2. Conferir o `openapi.json` dessa versão contra o adaptador. 3. Engenharia IA → Provedores: cadastrar a URL (e o **nome** da variável do token, se houver) → consultar catálogo. 4. Atribuir o modelo ao Analista. 5. Em `/etc/ximport/ximport.env`: `XIMPORT_ENGINE_EXECUTION=enabled`, `XIMPORT_OPENCODE_WORKDIR=/srv/ximport-agent/empty`, tetos (`XIMPORT_ENGINE_MAX_COST_USD` etc.) → reiniciar o serviço. 6. Importar o app de referência, criar missão, executar T01; conferir consumo, eventos, entregável, permissão negada e cancelamento. 7. Registrar evidências em `docs/audit.md`.
