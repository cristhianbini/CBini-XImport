# Provenance

How the code and documentation of CBini XImport were produced, so that users, reviewers and future maintainers (human or AI) can judge it accurately.

## Authorship
- **Human direction:** Cristhian Bini (founder) defines goals, constraints and priorities for each *mission*, and approves or rejects the results. Approval gates are explicit: no mission advances on its own.
- **Implementation:** most code, tests and documentation were written by AI coding agents (Claude Opus 5.5 from mission 004 onward; earlier missions did not record the model) following the rules in [`AGENTS.md`](AGENTS.md).
- **Consultative input:** the founder drafted institutional, strategic and licensing proposals with advisory support from ChatGPT (OpenAI; model version not recorded). They informed the README and the licensing decision; the source documents are not part of the repository.
- **Git identity:** all commits use the institutional identity `CBini Soluções em TI`. The commit author therefore identifies the **responsible organization**, not the individual tool that typed the change. The per-mission record lives in [`docs/audit.md`](docs/audit.md) and [`CHANGELOG.md`](CHANGELOG.md).
- **History:** this public repository starts from a single baseline commit, `v0.6.1`. The earlier development history (internal versions 0.1–0.6.0) is kept in a private CBini repository because it contains internal operational information; the public baseline has no ancestry from it. Changes to the product since then are summarized in [`CHANGELOG.md`](CHANGELOG.md).
- **Rights:** the code was produced under CBini's direction by its founder and AI tools used under their providers' terms, which assign outputs to the user. CBini Soluções em TI publishes it under the Apache License 2.0. No third-party source code is vendored; dependencies are installed from npm under permissive licenses (see `NOTICE`).

## Guarantees applied to AI-produced work
- Every change is verified by the automated suite (type checking, unit/integration/architecture tests, UI rendering tests) before commit, plus a secrets audit of the files and of the full history.
- Security rules are enforced by tests rather than by trust (for example: no process execution, `eval` or network in core modules; the API never imports the sandbox runner).
- Documents distinguish **implemented**, **validated by tests**, **homologated in a real environment** and **planned**. As of `v0.6.1`, nothing has been homologated in a real independent environment yet.

## Data used during development
- No customer data and no proprietary third-party code is part of this repository. Test fixtures are synthetic (planted canary values, a fictitious reference app).
- Commercial code imported into the development instance (stored under `data/`, never versioned) was not sent to AI providers.
- The OpenCode API contract was validated against its public specification (`openapi.json`); no paid AI calls were made by the product.

## Future contributions
New commits should state AI assistance in the commit message trailer, for example:
```
Assisted-by: <model> (<vendor>)
Signed-off-by: Name <email>
```
See [CONTRIBUTING.md](CONTRIBUTING.md).
