# Security Policy

## Supported versions
| Version | Supported |
|---|---|
| 0.6.x (latest) | ✅ security fixes |
| < 0.6 | ❌ |

XImport is a **pre-release** and has not been homologated in an independent real environment. Do not use it with production data yet.

## Reporting a vulnerability
**Do not open a public issue.** Report privately through:
1. GitHub **Private vulnerability reporting** on this repository (*Security → Report a vulnerability*), or
2. e-mail **contato@cbini.com.br** with the subject `[XImport security]`.

Please include the affected version or commit, the steps to reproduce, the impact and, if possible, a proof of concept **without real data or credentials**. We aim to acknowledge reports within **3 business days** and agree on a disclosure timeline with you. Please give us a reasonable time to fix the issue before disclosing it publicly.

## In scope
Import validation (zip slip, zip bomb, symlinks, SSRF/DNS rebinding), credential handling, authentication and sessions, cross-project isolation, sandbox policy and runner (container escape paths, mounts, network, resource limits), the API/runner spool protocol, installer scripts, license verification, and CI workflow permissions.

## Design principles
- Imported code is never executed on the XImport host; builds run only in a rootless Podman sandbox with no network, a read-only root, no capabilities and resource limits, and never with a container socket.
- Credential values are never stored, logged or displayed.
- The panel listens on loopback by default; remote access is through an SSH tunnel or Cloudflare Access (fail-closed).
- No default passwords; append-only audit log with hash chain.
- No secrets, databases, snapshots, backups or logs are versioned (`.gitignore`, `scripts/secrets-audit.ts --history`).

Technical controls, threat model and residual risks: [docs/security.md](docs/security.md) and [docs/sandbox.md](docs/sandbox.md) (Portuguese).

---
**Português:** não abra issue pública. Relate por *Private vulnerability reporting* do GitHub ou pelo e-mail contato@cbini.com.br (assunto `[XImport security]`), sem dados reais. Resposta em até 3 dias úteis.
