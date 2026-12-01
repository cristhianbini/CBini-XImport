# Roadmap (proposta revisável — decisão do fundador)

Princípio: uma versão por missão; nada avança sem aprovação; "entregue" (código + testes) ≠ "homologado" (execução real em ambiente independente).

| Versão | Foco | Estado | Critério de saída |
|---|---|---|---|
| 0.3.0 | Estabilização: isolamento por projeto, relatório = JSON, progresso real, duplicidade/versões, analisador arquitetural | entregue | `npm run check` verde |
| 0.4.0 | Portabilidade: instalador Ubuntu 24.04 + Compose, contas locais, Central de Engenharia, portal FreeValue | entregue · **homologação pendente** | instalação do zero na VM; restore comprovado |
| 0.5.0 | Engenharia Evolutiva, executor de IA com barreiras (desativado), identificação de build | entregue | — |
| **0.6.0** | Adaptação (stack de referência), executor do sandbox (Podman rootless), build/testes/implantação/rollback verificados, adaptador OpenCode, benchmark fictício | entregue · **homologação pendente** | roteiro da VM, fases C–J (`docs/install.md` §4) |
| **0.6.1** | Primeira versão pública: Apache 2.0, documentação, baseline pública, Development Preview | atual | publicação pelo mantenedor (`docs/release.md`) |
| 0.7.0 | Correções da homologação; 1ª execução de IA somente leitura autorizada; proxy de registro npm com lista permitida; quota de disco por job; TOTP e gestão de usuários | planejado | VM com benchmark e IA verificados |
| 0.8.0 | Agentes de IA escrevendo em cópias de trabalho via executor; diff + preview com aprovação (1º passo do XImport Studio); anexos nas solicitações | planejado | evolução real de um projeto fictício ponta a ponta |
| 0.9.0 | Ampliação da compatibilidade Lovable/Supabase: migração Supabase → PostgreSQL/auth próprios (A/A+), com dados sintéticos; publicação (Tunnel/DNS); avaliação do Ubuntu 26.04 | planejado | ensaio com rollback; publicação verificada (DNS+TLS+health) |
| 1.0.0 | Versão estável homologada em servidor independente com projeto real autorizado | planejado | checklist de release + auditoria de segurança externa |

## Visão: XImport Studio
Dois painéis redimensionáveis (conversa/plano/aprovações × preview, código, banco, logs, testes, diff, implantação), voltado à **manutenção e evolução** dos sistemas importados. Primeira entrega recomendada: diff + preview lado a lado com aprovação, alimentado pelo sandbox. Detalhes: `docs/evolution.md` §5.
