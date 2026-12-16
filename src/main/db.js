'use strict';
// Banco local SQLite (node:sqlite, embutido no Electron — sem módulo nativo para compilar).

const fs = require('fs');
const path = require('path');
const { DatabaseSync, backup: sqliteBackup } = require('node:sqlite');

const SCHEMA_VERSION = 4;

const MIGRATIONS = {
  1: `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    extra_dirs TEXT NOT NULL DEFAULT '[]',
    allowed_tools TEXT NOT NULL DEFAULT '[]',
    default_model TEXT NOT NULL DEFAULT 'auto',
    default_effort TEXT NOT NULL DEFAULT 'auto',
    profile_id INTEGER,
    skill_mode TEXT NOT NULL DEFAULT 'inherit',
    skills TEXT NOT NULL DEFAULT '[]',
    model_rules TEXT NOT NULL DEFAULT '[]',
    structure TEXT NOT NULL DEFAULT '',
    stack TEXT NOT NULL DEFAULT '',
    structure_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_opened_at TEXT
  );

  CREATE TABLE memories (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ativa',
    source TEXT NOT NULL DEFAULT 'manual',
    hash TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    uses INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_mem_project ON memories(project_id, category);

  CREATE VIRTUAL TABLE memories_fts USING fts5(
    title, content, tags, content='memories', content_rowid='id',
    tokenize='unicode61 remove_diacritics 2'
  );
  CREATE TRIGGER mem_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, title, content, tags) VALUES (new.id, new.title, new.content, new.tags);
  END;
  CREATE TRIGGER mem_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, content, tags) VALUES ('delete', old.id, old.title, old.content, old.tags);
  END;
  CREATE TRIGGER mem_au AFTER UPDATE OF title, content, tags ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, content, tags) VALUES ('delete', old.id, old.title, old.content, old.tags);
    INSERT INTO memories_fts(rowid, title, content, tags) VALUES (new.id, new.title, new.content, new.tags);
  END;

  CREATE TABLE memory_versions (
    id INTEGER PRIMARY KEY,
    memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE conversations (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'chat',
    claude_session_id TEXT,
    system_prompt TEXT,
    carry TEXT,
    sent_memory_ids TEXT NOT NULL DEFAULT '[]',
    last_model TEXT,
    last_context_tokens INTEGER NOT NULL DEFAULT 0,
    cache_ttl_min INTEGER,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_conv_project ON conversations(project_id, updated_at);

  CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    run_id INTEGER,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    meta TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_msg_conv ON messages(conversation_id, id);

  CREATE TABLE runs (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    schedule_id INTEGER,
    prompt TEXT NOT NULL DEFAULT '',
    level TEXT,
    model_requested TEXT,
    model_used TEXT,
    effort TEXT,
    route_reason TEXT,
    route_source TEXT,
    skill_mode TEXT,
    tools_profile TEXT,
    permission_mode TEXT,
    status TEXT NOT NULL DEFAULT 'running',
    started_at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_create_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    base_context INTEGER,
    cost_usd REAL,
    num_turns INTEGER,
    session_id TEXT,
    api_key_source TEXT,
    error TEXT,
    denials TEXT NOT NULL DEFAULT '[]',
    tool_counts TEXT NOT NULL DEFAULT '{}',
    files_read TEXT NOT NULL DEFAULT '[]',
    files_edited TEXT NOT NULL DEFAULT '[]',
    commands TEXT NOT NULL DEFAULT '[]',
    skills_used TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX idx_runs_started ON runs(started_at);
  CREATE INDEX idx_runs_project ON runs(project_id, started_at);

  CREATE TABLE usage_events (
    msg_id TEXT PRIMARY KEY,
    ts TEXT NOT NULL,
    session_id TEXT,
    project_path TEXT,
    model TEXT,
    input INTEGER NOT NULL DEFAULT 0,
    output INTEGER NOT NULL DEFAULT 0,
    cache_create INTEGER NOT NULL DEFAULT 0,
    cache_read INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_usage_ts ON usage_events(ts);

  CREATE TABLE transcript_files (path TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime REAL NOT NULL, offset INTEGER NOT NULL);

  CREATE TABLE rate_limits (
    id INTEGER PRIMARY KEY,
    observed_at TEXT NOT NULL,
    status TEXT,
    limit_type TEXT,
    resets_at TEXT,
    utilization REAL,
    raw TEXT NOT NULL
  );

  CREATE TABLE skills (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    official_name TEXT,
    description TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL,
    path TEXT NOT NULL,
    listing_tokens INTEGER NOT NULL DEFAULT 0,
    body_tokens INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    confirmed INTEGER NOT NULL DEFAULT 0,
    present INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE packs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', skills TEXT NOT NULL DEFAULT '[]', builtin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

  CREATE TABLE profiles (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    skill_mode TEXT NOT NULL DEFAULT 'default', pack_id INTEGER, model TEXT NOT NULL DEFAULT 'auto',
    effort TEXT NOT NULL DEFAULT 'auto', tools_profile TEXT NOT NULL DEFAULT 'completo',
    permission_mode TEXT NOT NULL DEFAULT 'default', builtin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  );

  CREATE TABLE schedules (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    action TEXT NOT NULL DEFAULT 'claude',
    prompt TEXT NOT NULL DEFAULT '',
    recurrence TEXT NOT NULL DEFAULT 'once',
    time TEXT NOT NULL DEFAULT '08:00',
    days TEXT NOT NULL DEFAULT '[]',
    date TEXT,
    interval_min INTEGER,
    model TEXT NOT NULL DEFAULT 'auto',
    allow_edits INTEGER NOT NULL DEFAULT 0,
    catch_up TEXT NOT NULL DEFAULT 'avisar',
    enabled INTEGER NOT NULL DEFAULT 1,
    next_run_at TEXT,
    last_run_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE schedule_runs (
    id INTEGER PRIMARY KEY,
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    planned_at TEXT,
    started_at TEXT,
    finished_at TEXT,
    status TEXT NOT NULL,
    run_id INTEGER,
    conversation_id INTEGER,
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_srun ON schedule_runs(schedule_id, id);

  CREATE TABLE notifications (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'info',
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', link TEXT, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  );

  CREATE TABLE economy_events (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    kind TEXT NOT NULL,
    run_id INTEGER,
    project_id INTEGER,
    title TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    tokens INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0,
    basis TEXT NOT NULL DEFAULT 'estimado',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_econ ON economy_events(created_at);

  CREATE TABLE model_status (alias TEXT PRIMARY KEY, resolved TEXT, last_ok_at TEXT, last_error_at TEXT, last_error TEXT, price_in REAL);
  `,
  // Perfis prontos ainda com os valores de fábrica: modo autônomo e ferramentas de desenvolvimento
  // (cada pedido de autorização era uma execução nova; o "completo" carregava 26 ferramentas).
  2: `
  UPDATE profiles SET tools_profile = 'dev', description = replace(description, 'todas as ferramentas', 'ferramentas de desenvolvimento, autônomo')
    WHERE builtin = 1 AND tools_profile = 'completo';
  UPDATE profiles SET permission_mode = 'bypassPermissions' WHERE builtin = 1 AND permission_mode = 'default';
  `,
  // As listas de conversas buscam a última execução de cada uma.
  3: 'CREATE INDEX IF NOT EXISTS idx_runs_conv ON runs(conversation_id, id);',
  // A conversa livre mora num projeto fixo ('geral'); os demais são pastas do usuário.
  4: (db) => {
    if (!db.prepare('PRAGMA table_info(projects)').all().some((c) => c.name === 'kind')) db.exec("ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'projeto';");
  },
};

class Db {
  constructor(file) {
    this.file = file;
    this.db = null;
  }

  open() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.db = new DatabaseSync(this.file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000; PRAGMA synchronous = NORMAL;');
    this.migrate();
    return this;
  }

  quickCheck() {
    try {
      const row = this.db.prepare('PRAGMA quick_check').get();
      return row && Object.values(row)[0] === 'ok';
    } catch { return false; }
  }

  migrate() {
    const current = this.db.prepare('PRAGMA user_version').get().user_version;
    for (let v = current + 1; v <= SCHEMA_VERSION; v++) {
      this.tx(() => {
        const m = MIGRATIONS[v];
        if (typeof m === 'function') m(this.db); else this.db.exec(m);
        this.db.exec(`PRAGMA user_version = ${v}`);
      });
    }
  }

  all(sql, ...params) { return this.db.prepare(sql).all(...params); }
  get(sql, ...params) { return this.db.prepare(sql).get(...params); }
  run(sql, ...params) { return this.db.prepare(sql).run(...params); }
  insert(sql, ...params) { return Number(this.db.prepare(sql).run(...params).lastInsertRowid); }

  tx(fn) {
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
  }

  async backupTo(dest) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    await sqliteBackup(this.db, dest);
    return dest;
  }

  close() { try { this.db && this.db.close(); } catch { /* fechado */ } this.db = null; }
}

// Abre o banco; se estiver corrompido, separa o arquivo e restaura o backup mais recente.
function openWithRecovery(file, backupsDir) {
  const result = { db: null, recovered: null };
  try {
    const db = new Db(file).open();
    if (db.quickCheck()) { result.db = db; return result; }
    db.close();
  } catch { /* cai na recuperação */ }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const ext of ['', '-wal', '-shm']) {
    if (fs.existsSync(file + ext)) fs.renameSync(file + ext, `${file}.corrompido-${stamp}${ext}`);
  }
  const latest = listBackups(backupsDir)[0];
  if (latest) {
    fs.copyFileSync(latest.path, file);
    result.recovered = latest.name;
  }
  result.db = new Db(file).open();
  return result;
}

function listBackups(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((n) => n.endsWith('.db'))
    .map((n) => { const p = path.join(dir, n); const st = fs.statSync(p); return { name: n, path: p, size: st.size, mtime: st.mtime.toISOString() }; })
    .sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
}

module.exports = { Db, openWithRecovery, listBackups, SCHEMA_VERSION };
