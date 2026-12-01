-- CBini XImport 0.4.0 — Central de Engenharia: provedores, catálogo de modelos, agentes, missões, tarefas, journal e memória.
-- Nenhuma coluna guarda credenciais: provedores referenciam o NOME de uma variável de ambiente (auth_env), nunca o valor.

CREATE TABLE engine_providers (
  id          TEXT PRIMARY KEY CHECK (id GLOB '[a-z0-9-]*'),
  kind        TEXT NOT NULL CHECK (kind IN ('opencode')),
  label       TEXT NOT NULL,
  base_url    TEXT NOT NULL,
  auth_env    TEXT CHECK (auth_env IS NULL OR auth_env GLOB '[A-Z_][A-Z0-9_]*'),
  enabled     INTEGER NOT NULL DEFAULT 0,
  last_check_at TEXT,
  last_status TEXT,
  updated_by  TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;

-- Catálogo REAL consultado no provedor (cache). Nunca preenchido manualmente.
CREATE TABLE engine_models (
  provider_id TEXT NOT NULL REFERENCES engine_providers(id) ON DELETE CASCADE,
  model_ref   TEXT NOT NULL,
  label       TEXT NOT NULL,
  info_json   TEXT NOT NULL,
  fetched_at  TEXT NOT NULL,
  PRIMARY KEY (provider_id, model_ref)
) STRICT, WITHOUT ROWID;

-- Modelo escolhido por papel: global (project_id = 0) ou sobrescrito por projeto.
CREATE TABLE agent_assignments (
  project_id  INTEGER NOT NULL DEFAULT 0,
  role_id     TEXT NOT NULL,
  provider_id TEXT,
  model_ref   TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  updated_by  TEXT NOT NULL,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (project_id, role_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE missions (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  snapshot_id INTEGER REFERENCES snapshots(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  mode        TEXT NOT NULL CHECK (mode IN ('economico','inteligente','potencia','personalizado')),
  state       TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned','active','paused','completed','cancelled')),
  sessions_json TEXT NOT NULL,
  budget_json TEXT NOT NULL DEFAULT '{}',
  engine      TEXT NOT NULL DEFAULT 'none',
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
CREATE INDEX idx_missions_project ON missions(project_id, id);

CREATE TABLE mission_tasks (
  id             INTEGER PRIMARY KEY,
  mission_id     INTEGER NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  key            TEXT NOT NULL,
  plan_step      TEXT,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL,
  role_id        TEXT NOT NULL,
  session        INTEGER NOT NULL,
  phase          INTEGER NOT NULL,
  phase_title    TEXT NOT NULL,
  depends_on     TEXT NOT NULL DEFAULT '[]',
  tools          TEXT NOT NULL DEFAULT '[]',
  requires_approval INTEGER NOT NULL DEFAULT 0,
  effort         TEXT NOT NULL,
  state          TEXT NOT NULL CHECK (state IN ('blocked','pending','awaiting_approval','approved','running','done','failed','cancelled','skipped')),
  blocked_reason TEXT,
  evidence       TEXT,
  files_changed  TEXT NOT NULL DEFAULT '[]',
  tests          TEXT,
  result         TEXT,
  started_at     TEXT,
  finished_at    TEXT,
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (mission_id, key)
) STRICT;

-- Journal append-only de engenharia (quem, o quê, quando; consumo quando houver motor).
CREATE TABLE mission_events (
  id          INTEGER PRIMARY KEY,
  mission_id  INTEGER NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  task_key    TEXT,
  at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actor       TEXT NOT NULL,
  type        TEXT NOT NULL,
  detail      TEXT,
  tokens_in   INTEGER,
  tokens_out  INTEGER,
  cost_usd    REAL
) STRICT;
CREATE INDEX idx_mission_events ON mission_events(mission_id, id);
CREATE TRIGGER mission_events_no_update BEFORE UPDATE ON mission_events BEGIN SELECT RAISE(ABORT, 'mission_events é append-only'); END;

-- Memória do projeto: cada edição é uma nova versão (histórico preservado).
CREATE TABLE project_memory (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  doc         TEXT NOT NULL,
  version     INTEGER NOT NULL,
  content     TEXT NOT NULL CHECK (length(content) <= 200000),
  source      TEXT NOT NULL CHECK (source IN ('deterministic','operator','agent')),
  author      TEXT NOT NULL,
  snapshot_id INTEGER REFERENCES snapshots(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (project_id, doc, version)
) STRICT;
