-- CBini XImport 0.4.0 — autenticação administrativa própria e lixeira de projetos. Migration ADITIVA.

-- Projetos arquivados ficam na lixeira (recuperáveis) até a exclusão definitiva explícita.
ALTER TABLE projects ADD COLUMN archived_at TEXT;
CREATE INDEX idx_projects_archived ON projects(archived_at);

-- Contas locais. Senha: scrypt (node:crypto) com sal por usuário — o hash nunca sai do servidor.
ALTER TABLE users ADD COLUMN name TEXT;
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TEXT;
ALTER TABLE users ADD COLUMN last_login_at TEXT;
ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0;

-- Sessões: o cookie carrega um token aleatório; aqui fica só o SHA-256 dele (vazamento do banco não reaproveita sessões).
CREATE TABLE sessions (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at   TEXT NOT NULL,
  ip           TEXT,
  user_agent   TEXT
) STRICT;
CREATE INDEX idx_sessions_user ON sessions(user_id);
