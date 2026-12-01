# Status — fonte única do estado do projeto (2026-12)

| | |
|---|---|
| **Versão** | **0.6.1 — Development Preview** (primeira versão pública; mesmo produto da versão interna 0.6.0) |
| **Licença** | **Apache License 2.0** (`LICENSE`, `NOTICE`); FreeValue apenas como filosofia de contribuição voluntária |
| **Repositório** | `github.com/cristhianbini/ximport` — baseline pública única `v0.6.1`; histórico de desenvolvimento anterior mantido em repositório privado |
| **Instalações homologadas** | **nenhuma** — primeira homologação: VM VirtualBox, Ubuntu Server 24.04 LTS (`docs/install.md` §4) |
| **IA** | implementada, **desativada** (sem autorização de provedor/modelo/orçamento) |
| **CI** | preparado (`.github/workflows/ci.yml`), GitHub Actions desativado |

## Matriz real × simulado × planejado
**Validado por testes** = implementado e coberto por testes automatizados · **Só simulação** = exercitado com dublês (backend gravador, servidor falso) ou simulação dos scripts · **Homologado** = comprovado em ambiente real independente · **Planejado** = não existe em código.

| Capacidade | Validado por testes | Só simulação | Homologado | Observação |
|---|---|---|---|---|
| Importação ZIP/GitHub público, versões, duplicidade, rollback de versão | ✅ | — | ❌ | |
| Análise estática, diagnóstico, plano, relatório (inclui projetos Supabase) | ✅ | — | ❌ | |
| Autenticação (password/local/cf-access), auditoria, backup | ✅ | — | ❌ | |
| Central de Engenharia (missões, aprovações, memória, catálogo) | ✅ | — | ❌ | |
| Engenharia Evolutiva (marcos, comparação, solicitações) | ✅ | — | ❌ | |
| Executor de IA + adaptador OpenCode | ✅ | motor sintético e servidor OpenCode falso | ❌ | desativado |
| Adaptação (prontidão, versão adaptada, diff) | ✅ | — | ❌ | só web estática; Supabase **bloqueado com motivo** |
| Sandbox: política, fila, executor, verificação | ✅ | backend gravador | ❌ | autoteste real pendente |
| Build/testes/implantação/rollback/reconciliação | ✅ | backend gravador | ❌ | |
| Instaladores (`install.sh`, `runner-setup.sh`, update/backup/restore/uninstall) | ✅ (sintaxe, plano) | `--dry-run` | ❌ | |
| FreeValue (licença própria, central, certificados, pagamentos, mural) | — | — | — | **suspenso** (código dormente em `freevalue/`) |
| XImport Studio, migração Supabase → PostgreSQL, publicação, TOTP, proxy npm, quota de disco, Ubuntu 26.04 | — | — | — | **Planejado** |

## Métricas (2026-12)
`npm run typecheck`: 0 erros · `npm test`: **251/251** · `npm run test:ui`: **6/6** · build do painel: OK · auditoria de segredos: 0 achados · dependências: todas com licenças permissivas compatíveis com Apache 2.0 (MIT, ISC, BSD, 0BSD, BlueOak, Apache-2.0; MPL-2.0 só em ferramenta de build).

## Prioridades
1. Publicação da baseline `v0.6.1` e configuração do repositório (`docs/release.md`).
2. Homologação real no VirtualBox (`docs/install.md` §4), com capturas de tela.
3. Avaliação de instalação controlada numa VPS de produção (mesmo roteiro).
4. Ativação controlada da IA (`docs/ai-activation.md` §6).
5. Validação completa do fluxo de migração e implantação; depois, compatibilidade Supabase.
