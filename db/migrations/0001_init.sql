-- CBini XImport 0.1.0 — modelo administrativo (SQLite, STRICT).
-- Regra permanente: NENHUMA coluna armazena valores de segredos. env_refs guarda apenas nomes.

CREATE TABLE users (
  id          INTEGER PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('admin','operator','viewer')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE projects (
  id              INTEGER PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE CHECK (slug GLOB '[a-z0-9]*' AND length(slug) <= 64),
  name            TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  source_type     TEXT NOT NULL CHECK (source_type IN ('github','zip')),
  source_ref      TEXT,
  state           TEXT NOT NULL DEFAULT 'imported' CHECK (state IN ('imported','analyzed','planned','adapting','preview','staging','published','archived')),
  target_modality TEXT CHECK (target_modality IN ('A','A+','B')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE imports (
  id              INTEGER PRIMARY KEY,
  project_id      INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('github','zip')),
  ref             TEXT,
  commit_sha      TEXT,
  archive_sha256  TEXT,
  state           TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','fetching','validating','extracting','scanning','reporting','completed','failed','rejected')),
  failure_code    TEXT,
  failure_message TEXT,
  bytes           INTEGER,
  file_count      INTEGER,
  duration_ms     INTEGER,
  actor           TEXT NOT NULL,
  started_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at     TEXT
) STRICT;

-- Snapshot imutável (endereçado por conteúdo). A cópia de trabalho vive fora do banco, em data/work/.
CREATE TABLE snapshots (
  id            INTEGER PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  import_id     INTEGER NOT NULL REFERENCES imports(id),
  content_hash  TEXT NOT NULL,
  path          TEXT NOT NULL,
  total_bytes   INTEGER NOT NULL,
  file_count    INTEGER NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (project_id, content_hash)
) STRICT;

CREATE TABLE files (
  snapshot_id INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  sha256      TEXT,
  category    TEXT NOT NULL,
  language    TEXT,
  PRIMARY KEY (snapshot_id, path)
) STRICT, WITHOUT ROWID;

CREATE TABLE dependencies (
  id          INTEGER PRIMARY KEY,
  snapshot_id INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  file        TEXT NOT NULL,
  name        TEXT NOT NULL,
  version     TEXT NOT NULL,
  section     TEXT NOT NULL,
  is_supabase INTEGER NOT NULL DEFAULT 0,
  is_lovable  INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE findings (
  id             INTEGER PRIMARY KEY,
  snapshot_id    INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  code           TEXT NOT NULL,
  detector       TEXT NOT NULL,
  severity       TEXT NOT NULL CHECK (severity IN ('critical','high','medium','low','info')),
  category       TEXT NOT NULL,
  title          TEXT NOT NULL,
  file           TEXT,
  line           INTEGER,
  detail         TEXT,
  recommendation TEXT
) STRICT;
CREATE INDEX idx_findings_snapshot ON findings(snapshot_id, severity);

-- Apenas NOMES de variáveis. Não existe coluna de valor, por desenho.
CREATE TABLE env_refs (
  id                INTEGER PRIMARY KEY,
  snapshot_id       INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  sources           TEXT NOT NULL,
  locations         TEXT NOT NULL,
  defined_in_dotenv INTEGER NOT NULL,
  dotenv_has_value  INTEGER NOT NULL,
  client_exposed    INTEGER NOT NULL,
  supabase_related  INTEGER NOT NULL,
  UNIQUE (snapshot_id, name)
) STRICT;

CREATE TABLE diagnostics (
  id            INTEGER PRIMARY KEY,
  snapshot_id   INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  rules_version TEXT NOT NULL,
  overall       TEXT NOT NULL,
  stack_json    TEXT NOT NULL,
  supabase_json TEXT NOT NULL,
  summary_json  TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (snapshot_id, rules_version)
) STRICT;

CREATE TABLE plans (
  id            INTEGER PRIMARY KEY,
  diagnostic_id INTEGER NOT NULL REFERENCES diagnostics(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

CREATE TABLE plan_steps (
  id                INTEGER PRIMARY KEY,
  plan_id           INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  step_key          TEXT NOT NULL,
  phase             INTEGER NOT NULL,
  phase_title       TEXT NOT NULL,
  title             TEXT NOT NULL,
  description       TEXT NOT NULL,
  capability        TEXT,
  effort            TEXT NOT NULL,
  requires_approval INTEGER NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','done','skipped'))
) STRICT;

CREATE TABLE approvals (
  id           INTEGER PRIMARY KEY,
  action       TEXT NOT NULL,
  target_type  TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  decided_by   TEXT,
  decision     TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','denied')),
  reason       TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decided_at   TEXT
) STRICT;

-- Trilha de auditoria: somente inserção, com encadeamento de hash (prev_hash -> hash).
CREATE TABLE audit_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL,
  actor       TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  outcome     TEXT NOT NULL CHECK (outcome IN ('ok','denied','rejected','error')),
  detail      TEXT,
  prev_hash   TEXT NOT NULL,
  hash        TEXT NOT NULL UNIQUE
) STRICT;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit_events é append-only'); END;
CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit_events é append-only'); END;

CREATE TABLE jobs (
  id           INTEGER PRIMARY KEY,
  kind         TEXT NOT NULL,
  payload      TEXT NOT NULL DEFAULT '{}',
  state        TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed','cancelled')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  timeout_ms   INTEGER NOT NULL DEFAULT 120000,
  locked_at    TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at  TEXT
) STRICT;

-- Configurações por escopo. Ex.: storage.logical_limit_bytes por ambiente ou por projeto (alteração exige aprovação).
CREATE TABLE settings (
  scope      TEXT NOT NULL CHECK (scope IN ('global','environment','project')),
  scope_id   TEXT NOT NULL DEFAULT '',
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (scope, scope_id, key)
) STRICT, WITHOUT ROWID;
