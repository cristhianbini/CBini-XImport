# Implantação, atualização e distribuição (0.6.0)

| Ambiente | Como roda | Documento |
|---|---|---|
| Desenvolvimento | Node 24 direto, `127.0.0.1:8787`, modo `local`, `scripts/devctl.sh`; **sem** executor do sandbox (jobs reais recusados) | este arquivo §1 |
| Instalação (VM/VPS do operador) | Ubuntu 24.04 + Docker Compose (modo `password`) + executor do sandbox no host | `docs/install.md` |
| Publicação do código | GitHub `cristhianbini/ximport` | `docs/release.md` |

## 1. Atualizar a instância de desenvolvimento (com o operador)
```
cd <diretório do repositório>
npm run backup                              # backup online e verificado do banco
npm run typecheck && XIMPORT_LOG=silent npm test
bash scripts/devctl.sh status               # o que está no ar (versão/commit)
# Se a instância atual foi iniciada manualmente, encerre-a no terminal dela (ou: kill <PID>).
npm run build:app                           # SÓ depois de parar a instância antiga
bash scripts/devctl.sh start                # sobe em segundo plano; aplica migrations (aditivas)
bash scripts/devctl.sh status               # deve mostrar a versão e o commit atuais, painel atualizado
```
Próximas atualizações: `bash scripts/devctl.sh restart` (para, recompila o painel e sobe).
Rollback: parar; `git checkout <tag anterior>`; restaurar `data/backups/<arquivo>.db` como `data/ximport.db` (removendo `-wal`/`-shm`); `npm run build:app`; `devctl start`. As migrations são aditivas: a versão anterior ignora as tabelas novas.

## 2. Instalação independente
Ver `docs/install.md` (requisitos, VirtualBox, roteiro copiar-e-colar, homologação com `deploy/collect-evidence.sh`). **Nunca** `--apply` nesta VPS.

## 3. Repositório GitHub
Fonte única: `docs/release.md` (auditoria de abertura, checklist de lançamento e comandos do primeiro push, executados **pelo operador**).
- Nunca versionados (`.gitignore` + `.dockerignore`): `data/` (banco, snapshots de projetos importados, uploads, backups, versões adaptadas, fila do executor), `logs/`, `app/dist/`, `.env*` reais, chaves, ZIPs, sessões de IA (`.opencode/`, `.claude/`). `tests/fixtures/lovable-app/.env` é sintético (canários), versionado de propósito.
- Pacote sem Git para a VM: `git archive --format=tar.gz -o ximport-<versão>.tar.gz v<versão>` (inclui `VERSION_COMMIT` preenchido), ou `git clone` do repositório público.
