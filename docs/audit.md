# Registro de engenharia por missão

Versão pública condensada. Os registros operacionais completos de cada missão (procedimentos internos, métricas de ambiente e evidências detalhadas) são mantidos no repositório privado da CBini. Toda missão seguiu `AGENTS.md`: nenhum código importado executado no ambiente de desenvolvimento, nenhum segredo registrado, nenhuma infraestrutura alterada, aprovação humana antes de avançar.

| Missão | Data | Modelo/ferramenta | Escopo | Achados relevantes corrigidos |
|---|---|---|---|---|
| 001–003.1 | até 2026-11 | não registrado | fundação: importação segura, analisador estático, painel, identidade visual | tela preta por ícone inexistente (`Github is not defined`) → teste de renderização de UI |
| 004 | 2026-11 | Claude Opus 5.5 | auditoria independente, estabilização, baseline Git | planos misturados entre projetos (subconsulta SQL resolvida para tabela externa); relatório Markdown ≠ JSON; Cloudflare Access sem falha fechada e emissor lido do cabeçalho; rota que serviria arquivos importados na origem do painel; bypass do rate limit; CSRF/DNS rebinding |
| 005 | 2026-11 | Claude Opus 5.5 | portabilidade (instalador), autenticação, Central de Engenharia, portal FreeValue | chave de apoiador anônimo derivada do id interno; modo de homologação nunca ativava (tipo); atribuições de modelo órfãs após exclusão |
| 006 | 2026-12 | Claude Opus 5.5 | Engenharia Evolutiva, executor de IA, identificação de build | token inicial gravado no log de implantação; `uninstall.sh` sem arquivo de compose; ausência de identificação do commit em execução |
| 007 | 2026-12 | Claude Opus 5.5 | adaptador OpenCode, adaptação, sandbox, implantação verificada | rejeição não tratada ao interromper stream; transformação de HTML consumia indentação; contêineres não voltavam após reboot (→ reconciliação) |
| 008–009 | 2026-12 | Claude Opus 5.5 (+ ChatGPT consultivo nas propostas) | documentação, README internacional, estudo de licenciamento, auditoria de publicação, CI endurecido | slogan divergente do painel; token de push exige permissão Workflows; clone `--mirror` apagaria refs remotas |
| 010 | 2026-12 | Claude Opus 5.5 | auditoria de confidencialidade, Apache 2.0, portal FreeValue como filosofia, baseline pública `v0.6.1` | informações internas no histórico de desenvolvimento → publicação por baseline sem ancestralidade; referências a sistemas internos removidas do conteúdo versionado |

Detalhes técnicos de cada correção: `CHANGELOG.md` e `docs/security.md`.
