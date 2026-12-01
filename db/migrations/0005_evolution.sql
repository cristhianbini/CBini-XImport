-- CBini XImport 0.5.0 — Engenharia Evolutiva: linha de vida de versões, solicitações de evolução e execuções do motor.
-- Migration ADITIVA.

-- Missões passam a ter tipo: migração (do plano de migração) ou evolução (de uma solicitação).
ALTER TABLE missions ADD COLUMN kind TEXT NOT NULL DEFAULT 'migration' CHECK (kind IN ('migration','evolution'));
ALTER TABLE missions ADD COLUMN request_id INTEGER;

-- Marcos do ciclo de vida de um projeto. O snapshot importado nunca muda; marcos apontam para versões (snapshots).
-- source: import (automático), operator (registrado manualmente), deploy (futuro: implantação controlada pelo XImport).
CREATE TABLE project_baselines (
  id           INTEGER PRIMARY KEY,
  project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  snapshot_id  INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('imported','adapted','homologated','published','development')),
  label        TEXT,
  notes        TEXT CHECK (notes IS NULL OR length(notes) <= 4000),
  source       TEXT NOT NULL CHECK (source IN ('import','operator','deploy')),
  recorded_by  TEXT NOT NULL,
  recorded_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
CREATE INDEX idx_baselines_project ON project_baselines(project_id, id);

INSERT INTO project_baselines (project_id, snapshot_id, kind, label, source, recorded_by, recorded_at)
  SELECT s.project_id, s.id, 'imported', 'Importação #' || s.import_id, 'import', 'migration-0005', s.created_at FROM snapshots s;

-- Solicitações de evolução em linguagem natural. Anexos (imagens, documentos, logs) ficam para versão futura.
CREATE TABLE evolution_requests (
  id            INTEGER PRIMARY KEY,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title         TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  description   TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 20000),
  category      TEXT NOT NULL,
  priority      TEXT NOT NULL CHECK (priority IN ('low','normal','high','critical')),
  base_baseline_id INTEGER REFERENCES project_baselines(id) ON DELETE SET NULL,
  state         TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned','in_progress','completed','rejected','cancelled')),
  mission_id    INTEGER REFERENCES missions(id) ON DELETE SET NULL,
  divergence_json TEXT NOT NULL DEFAULT '{}',
  created_by    TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
CREATE INDEX idx_evolution_project ON evolution_requests(project_id, id);

-- Execuções do motor de engenharia (uma por tarefa executada). Estado durável: sobrevive a reinícios.
CREATE TABLE engine_runs (
  id           INTEGER PRIMARY KEY,
  mission_id   INTEGER NOT NULL REFERENCES missions(id) ON DELETE CASCADE,
  task_key     TEXT NOT NULL,
  engine       TEXT NOT NULL,
  model_ref    TEXT,
  state        TEXT NOT NULL CHECK (state IN ('running','succeeded','failed','cancelled','interrupted','budget_exceeded','timeout')),
  started_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at  TEXT,
  tokens_in    INTEGER NOT NULL DEFAULT 0,
  tokens_out   INTEGER NOT NULL DEFAULT 0,
  cost_usd     REAL NOT NULL DEFAULT 0,
  summary      TEXT,
  error        TEXT
) STRICT;
CREATE INDEX idx_engine_runs_mission ON engine_runs(mission_id, id);
