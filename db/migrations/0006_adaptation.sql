-- Missão 007: versões adaptadas (árvores imutáveis em data/adapted/<hash>) e jobs do executor isolado (sandbox).
-- A API só ENFILEIRA jobs; quem executa é o executor separado (scripts/runner.ts), que não acessa este banco.

CREATE TABLE adaptations (
  id             INTEGER PRIMARY KEY,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  snapshot_id    INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  content_hash   TEXT NOT NULL CHECK (length(content_hash) = 64),
  stack          TEXT NOT NULL,
  readiness_json TEXT NOT NULL,
  changes_json   TEXT NOT NULL,
  env_names_json TEXT NOT NULL DEFAULT '[]',
  created_by     TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
CREATE INDEX idx_adaptations_project ON adaptations(project_id, id);

CREATE TABLE sandbox_jobs (
  id             INTEGER PRIMARY KEY,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  adaptation_id  INTEGER NOT NULL REFERENCES adaptations(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('build','deploy','rollback')),
  mode           TEXT NOT NULL CHECK (mode IN ('simulate','apply')),
  build_job_id   INTEGER REFERENCES sandbox_jobs(id) ON DELETE SET NULL,
  state          TEXT NOT NULL CHECK (state IN ('awaiting_approval','queued','running','succeeded','failed','rejected','cancelled')),
  verified       INTEGER NOT NULL DEFAULT 0,
  requested_by   TEXT NOT NULL,
  decided_by     TEXT,
  decided_at     TEXT,
  result_json    TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at    TEXT
) STRICT;
CREATE INDEX idx_sandbox_jobs_project ON sandbox_jobs(project_id, id);
