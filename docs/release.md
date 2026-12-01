# Publicação, releases e sincronização com o GitHub

Repositório público oficial: `https://github.com/cristhianbini/ximport` — **Apache License 2.0**, publicado como **Development Preview** a partir de uma **baseline única `v0.6.1`** (um commit, sem ancestralidade). O histórico de desenvolvimento anterior (versões internas até 0.6.0) fica num repositório **privado** da CBini e **nunca** é enviado ao público (`AGENTS.md`, regra 13).
**Quem publica é o mantenedor humano.** Agentes de IA não configuram remotos com escrita, não fazem push, não alteram visibilidade, não pedem tokens nem armazenam credenciais.

## 1. Regras de separação público × privado
1. O repositório público só recebe commits que **descendem da baseline pública** (`v0.6.1`).
2. Nunca enviar `--all`, `--mirror`, `--tags` ou bundles com refs do repositório privado; tags sempre **por nome** (`vX.Y.Z` públicas).
3. Antes de cada envio, verificar: (a) a raiz do ramo é a baseline pública (`git rev-list --max-parents=0 main` = commit da `v0.6.1`); (b) nenhum produto comercial, cliente ou infraestrutura privada citado (`git grep` com a lista de termos reservados mantida fora do repositório); (c) `node scripts/secrets-audit.ts --history` = 0 achados.
4. Conteúdo versionado nunca cita produtos comerciais, clientes, infraestrutura privada nem hashes do histórico privado.

## 2. Checklist de release
- [ ] `npm run typecheck` · `XIMPORT_LOG=silent npm test` · `npm run test:ui` · build do painel em diretório temporário · `node scripts/secrets-audit.ts --history`.
- [ ] Versão atualizada (`package.json`, `package-lock.json`, `app/package.json`, `deploy/lib.sh`), `CHANGELOG.md`, `docs/status.md`, `docs/releases/vX.Y.Z.md`.
- [ ] READMEs en/pt-BR/es sincronizados; nada declarado como homologado sem evidência.
- [ ] Tag **anotada** `vX.Y.Z` criada uma única vez e nunca movida.
- [ ] Release no GitHub marcada como **pre-release** enquanto não houver homologação.

## 3. Configuração do repositório público (mantenedor)
- Descrição: "Intelligent Application Migration, Deployment & Evolutionary Engineering"; site `https://www.cbini.com.br`; *Social preview*: PNG 1280×640 exportado de `app/public/og.svg`.
- *Code security*: Secret scanning, Push protection e Private vulnerability reporting ativados.
- *Branches/Rules*: `main` protegido (PR, 1 aprovação, CODEOWNERS, sem force-push/exclusão); tags `v*` protegidas.
- *Actions*: desativado até decisão; ao ativar, permissões padrão somente leitura, aprovação para PRs externos, avaliar a atualização das actions fixadas por SHA (hoje v4.4.0; existem versões maiores).
- *Contributors*: o e-mail dos commits (`contato@cbini.com.br`) precisa estar verificado na conta do mantenedor para aparecer no painel.

### Tópicos sugeridos
`self-hosted` · `application-migration` · `deployment` · `devops` · `lovable` · `supabase` · `vite` · `react` · `typescript` · `nodejs` · `podman` · `rootless-containers` · `sandbox` · `static-analysis` · `ai-agents` · `multi-agent` · `software-engineering` · `vendor-lock-in` · `digital-sovereignty` · `open-source`

### Issues iniciais sugeridas
1. **[homologation]** Report your installation on Ubuntu 24.04 (`docs/install.md` §4), sem dados privados.
2. **[sandbox]** Confirm rootless Podman under Ubuntu 24.04 AppArmor userns restrictions (saída do `runner.ts selftest`).
3. **[sandbox]** Design an allowlisted npm registry proxy for builds.
4. **[analysis]** Synthetic Lovable/Vite project shapes the analyzer misclassifies.
5. **[docs]** Translate `docs/install.md` to English.
6. **[security]** Independent review of `sandbox/policy.ts` (vulnerabilidades pelo `SECURITY.md`).
7. **[ci]** Upgrade pinned GitHub Actions before enabling CI.
Rótulos: `good first issue`, `help wanted`, `homologation`, `sandbox`, `analysis`, `docs`, `security`.

## 4. Sincronização das próximas contribuições
**Desenvolvimento interno → público** (o ambiente de desenvolvimento não tem credencial de escrita):
```bash
# desenvolvimento (ramo de trabalho que descende da baseline pública)
test "$(git rev-list --max-parents=0 main)" = "$(git rev-list -n1 v0.6.1)" || echo "PARE: ramo não descende da baseline pública"
node scripts/secrets-audit.ts --history
git bundle create /tmp/ximport-sync.bundle origin/main..main          # sem --tags; tags novas por nome: … main v0.6.2
# máquina do mantenedor, na cópia sincronizada com o GitHub
git fetch /caminho/ximport-sync.bundle main:incoming
git merge-base --is-ancestor origin/main incoming && echo "fast-forward OK"
git -c credential.helper= push https://github.com/cristhianbini/ximport.git incoming:refs/heads/<branch>   # token temporário (Contents + Workflows)
```
Depois: pull request `<branch>` → `main`, revisão (CODEOWNERS) e merge.
**Público → desenvolvimento:** remoto somente leitura com push desativado: `git remote add origin git@github.com:cristhianbini/ximport.git && git remote set-url --push origin DISABLED && git fetch origin`.
**Contribuições externas:** PR com `Signed-off-by` (DCO) → revisão → merge → `git merge --ff-only origin/main` no desenvolvimento.
