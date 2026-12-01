-- CBini XImport 0.3.0 — versões por projeto, progresso de importação, duplicidade e classificação de credenciais.
-- Migration ADITIVA: nenhuma tabela é recriada e nenhum dado existente é removido.

-- Projeto aponta para a versão (snapshot) vigente; permite rollback sem apagar histórico.
ALTER TABLE projects ADD COLUMN current_snapshot_id INTEGER REFERENCES snapshots(id) ON DELETE SET NULL;
-- Chave normalizada da origem (ex.: github:dono/repo) para detectar duplicidade.
ALTER TABLE projects ADD COLUMN source_key TEXT;

ALTER TABLE imports ADD COLUMN name TEXT;
ALTER TABLE imports ADD COLUMN mode TEXT NOT NULL DEFAULT 'new' CHECK (mode IN ('new','version'));
ALTER TABLE imports ADD COLUMN target_project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL;
ALTER TABLE imports ADD COLUMN content_hash TEXT;
ALTER TABLE imports ADD COLUMN outcome TEXT CHECK (outcome IS NULL OR outcome IN ('created','new_version','unchanged'));
ALTER TABLE imports ADD COLUMN snapshot_id INTEGER REFERENCES snapshots(id) ON DELETE SET NULL;

-- Linha do tempo real da importação (cada transição de estado com horário).
CREATE TABLE import_steps (
  id        INTEGER PRIMARY KEY,
  import_id INTEGER NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  state     TEXT NOT NULL,
  at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
) STRICT;
CREATE INDEX idx_import_steps ON import_steps(import_id, id);

ALTER TABLE findings ADD COLUMN credential_class TEXT;
ALTER TABLE env_refs ADD COLUMN classification TEXT;
ALTER TABLE env_refs ADD COLUMN example_only INTEGER NOT NULL DEFAULT 0;

CREATE INDEX idx_snapshots_project ON snapshots(project_id, id);
CREATE INDEX idx_snapshots_hash ON snapshots(content_hash);
CREATE INDEX idx_projects_source_key ON projects(source_key);
CREATE INDEX idx_imports_archive ON imports(archive_sha256);
CREATE INDEX idx_diagnostics_snapshot ON diagnostics(snapshot_id, id);
CREATE INDEX idx_plans_diagnostic ON plans(diagnostic_id);
CREATE INDEX idx_plan_steps_plan ON plan_steps(plan_id);

-- Preenchimento retroativo dos registros da 0.2.x.
UPDATE projects SET current_snapshot_id = (SELECT MAX(s.id) FROM snapshots s WHERE s.project_id = projects.id);
UPDATE projects SET source_key = 'github:' || lower(CASE WHEN instr(source_ref, '@') > 0 THEN substr(source_ref, 1, instr(source_ref, '@') - 1) ELSE source_ref END)
  WHERE source_type = 'github' AND source_ref IS NOT NULL;
UPDATE imports SET snapshot_id = (SELECT s.id FROM snapshots s WHERE s.import_id = imports.id),
                   content_hash = (SELECT s.content_hash FROM snapshots s WHERE s.import_id = imports.id),
                   outcome = CASE WHEN state = 'completed' THEN 'created' ELSE NULL END,
                   name = (SELECT p.name FROM projects p WHERE p.id = imports.project_id);
