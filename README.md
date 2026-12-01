<div align="center">

<img src="app/public/favicon.svg" width="96" height="96" alt="CBini XImport logo">

# CBini XImport

**Intelligent Application Migration, Deployment & Evolutionary Engineering**

*Your code. Your server. Your autonomy.*

[![Version](https://img.shields.io/badge/version-0.6.1-e5484d)](CHANGELOG.md)
[![Status](https://img.shields.io/badge/status-development%20preview%20·%20not%20production--ready-orange)](docs/status.md)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A524-339933?logo=node.js&logoColor=white)](package.json)
[![Platform](https://img.shields.io/badge/target-Ubuntu%2024.04%20LTS-E95420?logo=ubuntu&logoColor=white)](docs/install.md)

**English** · [Português](README.pt-BR.md) · [Español](README.es.md)

</div>

---

## About

**CBini XImport** helps bring applications built on external platforms to infrastructure **you own**. It imports the code, understands its engineering, plans the migration, produces an adapted version, builds and tests it in an isolated sandbox, deploys it to your server under human approval, and keeps evolving it afterwards.

**Scope today:** analysis and migration planning cover Lovable / React / Vite / Supabase projects. Adaptation, build and deployment currently support **static web apps without a managed backend**. Projects that depend on Supabase are analyzed and planned, but adapting them is **blocked with an explicit reason** until the database/auth migration is built and proven.

Developed by **[CBini Soluções em TI](https://www.cbini.com.br)** (Brazil). Created by **Cristhian Bini**, Founder, Creator & Product Owner.

> **Development Preview — not production-ready.** Version **0.6.1** is a *development preview*. Every feature below is implemented and covered by automated tests, but **no independent installation has been homologated yet**. Real sandbox builds and deployments only run on a dedicated VM (Ubuntu 24.04 + rootless Podman). That homologation is the next milestone. AI agents are implemented but **disabled** until explicitly authorized.

## Why XImport?

Building an application should not mean being tied forever to the platform where it was born. XImport exists so that developers and companies can **understand, adapt, deploy and keep evolving** their applications on infrastructure they control, with AI doing the heavy lifting and **humans approving every critical step**.

## The problem

| Pain | What XImport does |
|---|---|
| Apps generated on hosted platforms stay locked to them (runtime, database, auth, billing) | Imports, analyzes and adapts them to run on your own server |
| Nobody knows what the generated code really contains | Static analysis with **evidence, confidence and basis** for every finding (fact × inference × needs validation) |
| Migrating blindly breaks production | Immutable versions, readiness checks that **block with a reason**, approval gates, rollback |
| After migrating, the system can no longer evolve | **Evolutionary Engineering**: version lifeline, divergence detection, natural-language change requests that become engineering missions |
| AI tooling that runs untrusted code or holds your keys | Imported code is **never executed** on the XImport host; builds run only in an isolated runner; AI providers use **your** API keys, never personal subscriptions |

## What makes it different

- **Engineering, not code generation.** XImport's value is *knowing* the system (memory, diagnosis, decisions) and *protecting production*. It does not try to be another app builder.
- **Verified, not declared.** A step is "done" only when the system verifies the evidence: outputs, hashes, health checks. Exit codes and AI claims don't count.
- **Human governance.** *AI executes. Humans decide.* Real execution, deployment and data migration require explicit approval.
- **Self-hosted and portable.** One `docker compose` service plus a separate sandbox runner. No dependency on the vendor's cloud.

## Feature status

Legend: ✅ implemented and validated by automated tests · 🧪 implemented, exercised only in simulation/test doubles (real run pending homologation) · ⏸️ implemented, disabled pending authorization · 📐 planned

| Area | Capability | Status |
|---|---|---|
| Import | Secure ZIP and public GitHub import (zip-slip, zip-bomb, symlinks, SSRF/DNS-rebinding defenses), background queue with real progress, duplicate detection, immutable versions and rollback | ✅ |
| Analysis | Architecture classification (SPA/SSR/SSG/hybrid/API; Next.js, Nuxt, Remix, Astro, SvelteKit, TanStack Start…), technology inventory, Supabase usage, Edge Functions, integrations, credentials classified **without storing values** | ✅ |
| Planning | Capability diagnosis, migration plan, Markdown report identical to the UI | ✅ |
| Adaptation | Readiness for the reference stack (static web app built with npm); independent, reproducible adapted version; diff of every change | ✅ |
| Sandbox | Rootless Podman policy (no network, read-only root, no capabilities, resource limits, never a container socket); isolation self-test | 🧪 |
| Build & tests | `npm ci --ignore-scripts` → build → tests in the sandbox; system-verified artifact with SHA-256 evidence | 🧪 |
| Deployment | Release to your server with health check confirming the served artifact; automatic and manual rollback; recovery after reboot | 🧪 |
| Evolution | Version lifeline (imported/adapted/homologated/published), hash-based comparison, divergence, change requests → missions | ✅ |
| Multi-agent engineering | 8 roles, team modes, missions with dependencies and approvals, versioned project memory, real model catalog | ✅ |
| AI execution | Provider-independent executor (budget, timeout, cancellation, denied tools) and OpenCode adapter validated against the official API spec | ⏸️ |
| Administration | Local accounts (no default password, one-time setup token), sessions, lockout, append-only audit log with hash chain, online backups | ✅ |
| Installer | Ubuntu 24.04 + Docker Compose installer and sandbox runner setup (dry-run by default) | 🧪 |
| XImport Studio | Two-pane workspace: chat/plan/approvals + preview/code/diff/logs | 📐 |
| Publication & DB migration | Cloudflare Tunnel/DNS publication; Supabase → own PostgreSQL/auth | 📐 |

**Homologated in a real environment:** nothing yet. The first independent installation will run on a VirtualBox VM with Ubuntu Server 24.04 LTS ([script](docs/install.md)).

## How it works

```mermaid
flowchart LR
    A[ZIP or public<br/>GitHub repo] --> B[Secure import<br/>immutable snapshot]
    B --> C[Static analysis<br/>architecture · tech · secrets]
    C --> D[Diagnosis &<br/>migration plan]
    D --> E[Adapted version<br/>original untouched]
    E --> F[Sandbox build & tests<br/>rootless Podman · no network]
    F --> G{Human<br/>approval}
    G --> H[Deploy to your server<br/>health check]
    H --> I[Evolutionary<br/>engineering]
    I -. change request .-> D
    H -. failure .-> R[Automatic rollback]
```

This is the target workflow. Every stage is implemented and covered by automated tests. The complete chain has **not yet run end-to-end on real infrastructure** (that is the homologation milestone).

## Architecture

```mermaid
flowchart TB
    UI[Admin panel<br/>React 19 · Vite · Tailwind] -->|typed JSON API| API[API<br/>Fastify 5 · Zod]
    API --> CORE[Core modules — zero external deps<br/>safe · scan · db · jobs · engine · adapt · freevalue]
    CORE --> DB[(SQLite<br/>WAL · audited)]
    CORE --> SNAP[(Immutable snapshots<br/>& adapted versions)]
    API -->|enqueue only| SPOOL[[Job spool<br/>directory queue]]
    SPOOL --> RUN[Sandbox runner<br/>separate host process]
    RUN -->|podman run · policy-built| CT[Rootless containers<br/>build · test · serve]
    API -. disabled until authorized .-> ENG[AI engine adapter<br/>dedicated OpenCode]
```

- **TypeScript on Node.js 24** (native type stripping; no transpiler in production).
- The **API never executes anything**: it only enqueues jobs. The runner is a separate process on the VM host, under its own user, without access to the database or XImport's configuration.
- Static analysis is **offline and pure**. Architectural rules are enforced by tests (no `child_process`, `eval` or network in core modules).

## Multi-agent engineering

Eight engineering roles (analyst, architect, database, security, developer, QA, infrastructure, deployment) are grouped dynamically by team mode (*Economic*, *Smart*, *Max Power*, *Custom*). A plan becomes a mission with tasks, dependencies, approvals, a journal and a versioned project memory. Models come from the real catalog of the connected engine. Project content is always treated as **untrusted data**, never as instructions. AI execution is implemented and **disabled** ([activation proposal](docs/ai-activation.md)).

## Sandbox and isolation

Each build phase runs in a rootless Podman container created by a single tested policy: `--network=none`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, memory/CPU/PID limits, `--pull=never` with a digest-pinned image, mounts restricted to allowed roots, applications published only on `127.0.0.1`. **A container socket is never mounted.** The runner refuses real jobs unless Podman is rootless, and the installer activates it only after an isolation self-test passes ([details](docs/sandbox.md)).

## Import and migration

Imports come from ZIP files or **public** GitHub repositories. Archives are validated before any byte is written, and `.env` values and keys are never stored. The adaptation targets a **reference stack** first (static web apps built with npm). Projects outside it are blocked with an explicit reason (for example, Supabase backend, SSR, server functions or exposed secrets) instead of being "supported" on paper. Database, users and storage migration are planned as dedicated, approval-gated missions.

## Independent deployment

Builds produce an **immutable artifact** identified by SHA-256. Deployment serves that exact artifact; the health check must report the same hash. If it fails, the previous release is restored automatically. Releases are restored after a VM reboot. Every job keeps logs and an evidence file with its own hash.

## Evolutionary Engineering

A migrated system that cannot be maintained becomes dependent again. XImport keeps a **lifeline of versions** (imported, adapted, homologated, published), compares versions by hash, detects divergence from what is in production, and turns natural-language requests into missions that include only the specialists needed, with production protection built in (analysis → approval → isolated development → tests → preview → approval → controlled update → validation).

**XImport Studio (planned):** a two-pane workspace with conversation, plan and approvals on the left; preview, code, diff, logs and deployment on the right. It builds on the existing mission engine, sandbox and evolution backend ([vision](docs/evolution.md)).

## Technological autonomy

These properties are verified in the code, not promised:

- **No phone-home.** XImport makes no calls to CBini services. Outbound network use is limited to GitHub imports and the AI engine *you* configure.
- **No license gating.** There is no activation, license key or certificate: use is free under the Apache License 2.0.
- **Your data stays with you.** SQLite database, immutable snapshots, artifacts and backups live on your server; uninstalling preserves data by default.
- **Your AI keys, your choice.** Providers are reached only through the engine you configure, with your own API keys and budget limits. Source code is never sent to a provider unless an administrator explicitly allows it per project.

## Security and human governance

- Imported code is never executed on the XImport host; all content is untrusted data.
- Credential **values** are never stored, logged or displayed. Only names, classes and locations are kept.
- Panel on loopback by default; remote access via SSH tunnel or Cloudflare Access (fail-closed).
- No default passwords; append-only audit log with hash chain.
- Real execution, deployment, data migration and AI activation require human approval.

Report vulnerabilities privately: [SECURITY.md](SECURITY.md).

## Requirements and installation

| | Minimum | Recommended |
|---|---|---|
| OS | Ubuntu Server 24.04 LTS (64-bit) | same (Ubuntu 26.04: to be evaluated) |
| CPU / RAM | 2 vCPU / 4 GiB (with sandbox) | 4 vCPU / 8 GiB |
| Disk | 20 GiB free | 60 GiB |

```bash
git clone https://github.com/cristhianbini/ximport.git && cd ximport   # available once the repository is public
bash deploy/preflight.sh                 # read-only checks
bash deploy/install.sh                   # dry-run: shows exactly what would happen
sudo bash deploy/install.sh --apply      # installs XImport (Docker Compose, loopback only)
sudo bash deploy/runner-setup.sh --apply # sandbox runner (rootless Podman) + isolation self-test
```

The panel listens only on `127.0.0.1:8787`; open it through an SSH tunnel. ⚠️ These scripts are validated by automated dry-run tests but **have not been homologated on a real machine yet**. Full guide: [docs/install.md](docs/install.md).

Development: `npm ci --ignore-scripts && npm run check && npm start`.

## Screenshots

Real, sanitized screenshots will be published after the first homologation ([capture guidelines](docs/assets/screenshots/README.md)). Reserved slots:

| Slot | Screen | Status |
|---|---|---|
| 1 | Overview dashboard | pending capture |
| 2 | Import with real progress | pending capture |
| 3 | Architecture & technology analysis | pending capture |
| 4 | Adaptation & deployment (diff, sandbox jobs, evidence) | pending capture |
| 5 | Evolution lifeline | pending capture |
| 6 | Engineering missions & approvals | pending capture |
| 7 | Deployed reference app (VM) | pending capture |

## Roadmap

| Version | Focus | State |
|---|---|---|
| 0.3–0.5 | Secure import, analysis, authentication, engineering center, evolutionary engineering, AI executor | ✅ delivered |
| **0.6** | Adaptation, sandbox runner, verified build/deploy/rollback, reference benchmark | ✅ delivered · homologation pending |
| **0.6.1** | First public release: Apache License 2.0, documentation, Development Preview | ✅ current |
| 0.7 | Homologation fixes, first authorized read-only AI run, npm registry proxy, TOTP and users | 📐 |
| 0.8 | AI agents writing in sandboxed work copies; diff + preview (Studio, first step) | 📐 |
| 0.9 | Supabase → own PostgreSQL/auth migration; publication (Tunnel/DNS) | 📐 |
| 1.0 | Stable release homologated on an independent server | 📐 |

Details: [docs/roadmap.md](docs/roadmap.md).

## Documentation

| | |
|---|---|
| Start here (humans and AI agents) | [AGENTS.md](AGENTS.md) → [docs/status.md](docs/status.md) → [docs/handoff.md](docs/handoff.md) |
| Architecture & decisions | [docs/architecture.md](docs/architecture.md) · [docs/decisions.md](docs/decisions.md) |
| Security | [SECURITY.md](SECURITY.md) · [docs/security.md](docs/security.md) · [docs/sandbox.md](docs/sandbox.md) |
| Install, test, release | [docs/install.md](docs/install.md) · [docs/testing.md](docs/testing.md) · [docs/deployment.md](docs/deployment.md) · [docs/release.md](docs/release.md) |
| AI & evolution | [docs/ai-activation.md](docs/ai-activation.md) · [docs/evolution.md](docs/evolution.md) |
| License | [LICENSE](LICENSE) (Apache 2.0) · [NOTICE](NOTICE) · [docs/freevalue.md](docs/freevalue.md) · [MANIFESTO.md](MANIFESTO.md) |

Internal documentation is written in Brazilian Portuguese.

## Contributors

- **Cristhian Bini**: Founder, Creator & Product Owner; vision, product decisions and every approval.
- **CBini Soluções em TI**: developer and copyright holder.
- **Collaborative AI engineering**, always under human direction: **Claude** (Claude Opus 5.5 by Anthropic) wrote most code, tests and documentation in missions 004–009, working inside **[OpenCode](https://opencode.ai)**, the development environment; **ChatGPT** (OpenAI) advised on institutional, strategic and licensing proposals. See [CONTRIBUTORS.md](CONTRIBUTORS.md) and [PROVENANCE.md](PROVENANCE.md).

Contributions: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

CBini XImport is **open source** under the **[Apache License 2.0](LICENSE)**, an OSI-approved license: you may use, modify and distribute it, including commercially, under its terms. Attributions are in [NOTICE](NOTICE). The CBini, XImport and FreeValue names and marks are not licensed (Apache 2.0, Section 6).

**FreeValue** is the philosophy behind the project, not a license: everyone gets the same features, and recognizing the value of the software is a voluntary choice — sharing it, reporting issues, contributing code. There is no activation, certificate or payment in XImport ([details](docs/freevalue.md)).

<div align="center">

*Technology is our contribution. The value is your choice.*

**Your code. Your server. Your autonomy.** · **AI executes. Humans decide.**

[www.cbini.com.br](https://www.cbini.com.br)

</div>
