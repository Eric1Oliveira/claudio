'use strict';
// Backups automáticos do banco, restauração, exportação e importação em JSON.

const fs = require('fs');
const path = require('path');
const { listBackups } = require('../db');
const { nowIso } = require('../util');

const EXPORT_TABLES = ['settings', 'projects', 'memories', 'memory_versions', 'conversations', 'messages', 'runs', 'packs', 'profiles',
  'schedules', 'schedule_runs', 'notifications', 'economy_events', 'model_status', 'rate_limits'];

class Backup {
  constructor(db, settings, dir) { this.db = db; this.settings = settings; this.dir = dir; }

  list() { return listBackups(this.dir); }

  async now(reason = 'manual') {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const dest = path.join(this.dir, `claudio-${stamp}-${reason}.db`);
    await this.db.backupTo(dest);
    this.settings.set('backup.lastAt', nowIso());
    this.prune();
    return { name: path.basename(dest), path: dest };
  }

  prune() {
    const keep = Math.max(3, Number(this.settings.get('backup.keep')) || 10);
    for (const b of this.list().slice(keep)) { try { fs.unlinkSync(b.path); } catch { /* em uso */ } }
  }

  async auto() {
    if (!this.settings.get('backup.auto')) return null;
    const last = this.settings.get('backup.lastAt');
    if (last && Date.now() - Date.parse(last) < 20 * 3600 * 1000) return null;
    return this.now('auto');
  }

  resolve(name) {
    const b = this.list().find((x) => x.name === name);
    if (!b) throw new Error('Backup não encontrado.');
    return b.path;
  }

  exportTo(file) {
    const tables = {};
    for (const t of EXPORT_TABLES) tables[t] = this.db.all(`SELECT * FROM ${t}`);
    // Nunca exporta o token de atualização: credenciais ficam só neste computador.
    tables.settings = tables.settings.filter((row) => row.key !== 'update.repoToken');
    tables.skills = this.db.all('SELECT key, enabled FROM skills');
    fs.writeFileSync(file, JSON.stringify({ app: 'CLAUDIO', format: 1, exportedAt: nowIso(), tables }, null, 1), 'utf8');
    return { file, counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])) };
  }

  async importFrom(file) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || data.app !== 'CLAUDIO' || !data.tables) throw new Error('Arquivo não é uma exportação do CLAUDIO.');
    await this.now('antes-de-importar');
    const counts = {};
    this.db.db.exec('PRAGMA foreign_keys = OFF');
    try {
      this.db.tx(() => {
        for (const t of EXPORT_TABLES) {
          const rows = data.tables[t];
          if (!Array.isArray(rows)) continue;
          const cols = new Set(this.db.all(`PRAGMA table_info(${t})`).map((c) => c.name));
          this.db.run(`DELETE FROM ${t}`);
          for (const row of rows) {
            const keys = Object.keys(row).filter((k) => cols.has(k));
            if (!keys.length) continue;
            this.db.run(`INSERT INTO ${t}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...keys.map((k) => row[k]));
          }
          counts[t] = rows.length;
        }
        for (const s of data.tables.skills || []) this.db.run('UPDATE skills SET enabled = ? WHERE key = ?', s.enabled ? 1 : 0, s.key);
        this.db.run("INSERT INTO memories_fts(memories_fts) VALUES('rebuild')");
      });
    } finally { this.db.db.exec('PRAGMA foreign_keys = ON'); }
    return { counts };
  }
}

module.exports = { Backup };
