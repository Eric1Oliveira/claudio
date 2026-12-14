'use strict';
// Projetos: cadastro, diretórios autorizados e leitura local (sem IA) da estrutura e das tecnologias.

const fs = require('fs');
const path = require('path');
const { nowIso, safeJson } = require('../util');

const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.venv', 'venv', 'env', '__pycache__',
  '.cache', 'coverage', '.idea', '.vscode', 'target', 'bin', 'obj', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache',
  '.taste-skill', 'graphify-out', '.svelte-kit', 'vendor', 'release', 'tmp', '.tmp']);

function normPath(p) { return path.resolve(String(p)).replace(/[\\/]+$/, ''); }

function isInside(child, parent) {
  const c = normPath(child).toLowerCase(); const p = normPath(parent).toLowerCase();
  return c === p || c.startsWith(p + path.sep.toLowerCase()) || c.startsWith(p + '/');
}

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

// Árvore compacta (até 2 níveis, limitada) para o Claude não sair procurando arquivo.
function scanStructure(root, { maxDepth = 2, maxLines = 70 } = {}) {
  const lines = [];
  let truncated = false;
  function walk(dir, depth, prefix) {
    if (lines.length >= maxLines) { truncated = true; return; }
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const dirs = entries.filter((e) => e.isDirectory() && !IGNORE.has(e.name) && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name));
    const files = entries.filter((e) => e.isFile()).map((e) => e.name).sort();
    for (const d of dirs) {
      if (lines.length >= maxLines) { truncated = true; return; }
      let count = 0;
      try { count = fs.readdirSync(path.join(dir, d.name)).length; } catch { /* sem acesso */ }
      lines.push(`${prefix}${d.name}/ (${count})`);
      if (depth < maxDepth) walk(path.join(dir, d.name), depth + 1, prefix + '  ');
    }
    const shown = depth === 1 ? files.slice(0, 18) : files.slice(0, 8);
    for (const f of shown) { if (lines.length >= maxLines) { truncated = true; return; } lines.push(prefix + f); }
    if (files.length > shown.length) lines.push(`${prefix}… +${files.length - shown.length} arquivos`);
  }
  walk(root, 1, '');
  if (truncated) lines.push('…');
  return lines.join('\n');
}

function detectStack(root) {
  const found = [];
  const has = (f) => fs.existsSync(path.join(root, f));
  const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  if (has('package.json')) {
    const pkg = safeJson(read('package.json'), {});
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    found.push('Node.js');
    const map = { electron: 'Electron', react: 'React', vue: 'Vue', svelte: 'Svelte', next: 'Next.js', vite: 'Vite', typescript: 'TypeScript',
      express: 'Express', '@supabase/supabase-js': 'Supabase', tailwindcss: 'Tailwind', 'better-sqlite3': 'SQLite', three: 'three.js', jest: 'Jest', vitest: 'Vitest', playwright: 'Playwright' };
    for (const [dep, label] of Object.entries(map)) if (deps[dep]) found.push(label);
  }
  if (has('requirements.txt') || has('pyproject.toml') || has('setup.py')) {
    found.push('Python');
    const txt = read('requirements.txt') + read('pyproject.toml');
    for (const [k, l] of [['pyside6', 'PySide6'], ['django', 'Django'], ['flask', 'Flask'], ['fastapi', 'FastAPI'], ['pytest', 'pytest'], ['sqlalchemy', 'SQLAlchemy']]) if (txt.toLowerCase().includes(k)) found.push(l);
  }
  if (has('go.mod')) found.push('Go');
  if (has('Cargo.toml')) found.push('Rust');
  if (has('composer.json')) found.push('PHP');
  if (fs.readdirSync(root).some((f) => f.endsWith('.csproj') || f.endsWith('.sln'))) found.push('.NET');
  if (has('supabase')) found.push('Supabase');
  if (has('index.html') && !found.length) found.push('HTML/CSS/JS');
  if (has('CLAUDE.md')) found.push('CLAUDE.md');
  return [...new Set(found)].join(', ');
}

class Projects {
  constructor(db, settings) { this.db = db; this.settings = settings; }

  list() {
    return this.db.all(`SELECT p.*,
      (SELECT COUNT(*) FROM memories m WHERE m.project_id = p.id AND m.status != 'arquivada') AS memory_count,
      (SELECT COUNT(*) FROM conversations c WHERE c.project_id = p.id) AS conversation_count,
      (SELECT MAX(started_at) FROM runs r WHERE r.project_id = p.id) AS last_run_at,
      c.id AS last_conversation_id, c.title AS last_conversation_title, c.updated_at AS last_conversation_at,
      (SELECT status FROM runs r WHERE r.conversation_id = c.id ORDER BY r.id DESC LIMIT 1) AS last_conversation_status
      FROM projects p LEFT JOIN conversations c ON c.id = (SELECT id FROM conversations WHERE project_id = p.id AND archived = 0 AND kind != 'agendada' ORDER BY updated_at DESC, id DESC LIMIT 1)
      ORDER BY COALESCE(p.last_opened_at, p.created_at) DESC`).map(this.hydrate);
  }

  hydrate(p) {
    if (!p) return p;
    return { ...p, extra_dirs: safeJson(p.extra_dirs, []), allowed_tools: safeJson(p.allowed_tools, []), skills: safeJson(p.skills, []), model_rules: safeJson(p.model_rules, []), exists: isDir(p.path) };
  }

  get(id) { return this.hydrate(this.db.get('SELECT * FROM projects WHERE id = ?', id)); }

  active() {
    const id = this.settings.get('app.activeProjectId');
    const p = id ? this.get(id) : null;
    if (p) return p;
    const recent = this.db.get('SELECT id FROM projects ORDER BY COALESCE(last_opened_at, created_at) DESC LIMIT 1');
    return recent ? this.get(recent.id) : null;
  }

  setActive(id) {
    const p = this.get(id);
    if (!p) throw new Error('Projeto não encontrado');
    this.settings.set('app.activeProjectId', id);
    this.db.run('UPDATE projects SET last_opened_at = ? WHERE id = ?', nowIso(), id);
    return p;
  }

  add(dir, name) {
    const full = normPath(dir);
    if (!isDir(full)) throw new Error('A pasta escolhida não existe.');
    const dup = this.db.get('SELECT id FROM projects WHERE lower(path) = lower(?)', full);
    if (dup) throw new Error('Esta pasta já está cadastrada como projeto.');
    const now = nowIso();
    const id = this.db.insert(`INSERT INTO projects(name, path, created_at, updated_at, last_opened_at) VALUES(?, ?, ?, ?, ?)`,
      (name || path.basename(full)).slice(0, 120), full, now, now, now);
    this.refreshStructure(id);
    if (!this.settings.get('app.activeProjectId')) this.settings.set('app.activeProjectId', id);
    return this.get(id);
  }

  update(id, patch) {
    const p = this.get(id);
    if (!p) throw new Error('Projeto não encontrado');
    const fields = {
      name: (v) => String(v).trim().slice(0, 120) || p.name,
      description: (v) => String(v).slice(0, 2000),
      notes: (v) => String(v).slice(0, 20000),
      default_model: (v) => String(v),
      default_effort: (v) => String(v),
      skill_mode: (v) => String(v),
      profile_id: (v) => (v == null || v === '' ? null : Number(v)),
      skills: (v) => JSON.stringify(Array.isArray(v) ? v.map(String) : []),
      model_rules: (v) => JSON.stringify(Array.isArray(v) ? v.slice(0, 30) : []),
      allowed_tools: (v) => JSON.stringify(Array.isArray(v) ? v.map(String).slice(0, 100) : []),
    };
    const sets = []; const vals = [];
    for (const [k, fn] of Object.entries(fields)) if (k in patch) { sets.push(`${k} = ?`); vals.push(fn(patch[k])); }
    if (!sets.length) return p;
    sets.push('updated_at = ?'); vals.push(nowIso());
    this.db.run(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
    return this.get(id);
  }

  changePath(id, dir) {
    const full = normPath(dir);
    if (!isDir(full)) throw new Error('A pasta escolhida não existe.');
    const dup = this.db.get('SELECT id FROM projects WHERE lower(path) = lower(?) AND id != ?', full, id);
    if (dup) throw new Error('Esta pasta já pertence a outro projeto.');
    this.db.run('UPDATE projects SET path = ?, updated_at = ? WHERE id = ?', full, nowIso(), id);
    this.refreshStructure(id);
    return this.get(id);
  }

  addExtraDir(id, dir) {
    const p = this.get(id);
    const full = normPath(dir);
    if (!isDir(full)) throw new Error('A pasta escolhida não existe.');
    if (isInside(full, p.path)) throw new Error('Esta pasta já faz parte do diretório principal.');
    const dirs = [...new Set([...p.extra_dirs, full])];
    this.db.run('UPDATE projects SET extra_dirs = ?, updated_at = ? WHERE id = ?', JSON.stringify(dirs), nowIso(), id);
    return this.get(id);
  }

  removeExtraDir(id, dir) {
    const p = this.get(id);
    const dirs = p.extra_dirs.filter((d) => d !== dir);
    this.db.run('UPDATE projects SET extra_dirs = ?, updated_at = ? WHERE id = ?', JSON.stringify(dirs), nowIso(), id);
    return this.get(id);
  }

  remove(id) {
    this.db.run('DELETE FROM projects WHERE id = ?', id);
    if (this.settings.get('app.activeProjectId') === id) {
      const next = this.db.get('SELECT id FROM projects ORDER BY last_opened_at DESC LIMIT 1');
      this.settings.set('app.activeProjectId', next ? next.id : null);
    }
  }

  refreshStructure(id) {
    const p = this.get(id);
    if (!p || !p.exists) return p;
    const structure = scanStructure(p.path);
    let stack = '';
    try { stack = detectStack(p.path); } catch { /* pasta sem acesso */ }
    this.db.run('UPDATE projects SET structure = ?, stack = ?, structure_at = ? WHERE id = ?', structure, stack, nowIso(), id);
    return this.get(id);
  }

  // Modo econômico: liga o perfil "Econômico" no projeto e, ao desligar, devolve o perfil que estava antes.
  ecoProfileId() { return (this.db.get("SELECT id FROM profiles WHERE builtin = 1 AND name = 'Econômico'") || {}).id || null; }

  toggleEconomy(id) {
    const p = this.get(id); const eco = this.ecoProfileId();
    if (!p) throw new Error('Projeto não encontrado');
    if (!eco) throw new Error('O perfil Econômico foi removido. Crie outro em Skills › Perfis.');
    const previous = { ...this.settings.get('economy.previousProfile') };
    const on = p.profile_id !== eco;
    if (on) previous[id] = p.profile_id || null;
    const back = previous[id] && this.db.get('SELECT id FROM profiles WHERE id = ?', previous[id]) ? previous[id] : null;
    if (!on) delete previous[id];
    this.settings.set('economy.previousProfile', previous);
    return this.update(id, { profile_id: on ? eco : back });
  }

  // Diretórios que o Claude pode tocar neste projeto (principal + extras + globais).
  authorizedDirs(p) {
    const global = this.settings.get('claude.globalDirs') || [];
    return [p.path, ...p.extra_dirs, ...global].filter(isDir);
  }

  // Retorna o projeto cujo diretório contém o caminho (para mapear o consumo dos transcripts).
  matchPath(cwd, list) {
    if (!cwd) return null;
    let best = null;
    for (const p of list || this.list()) if (isInside(cwd, p.path) && (!best || p.path.length > best.path.length)) best = p;
    return best;
  }
}

module.exports = { Projects, scanStructure, detectStack, isInside, normPath, isDir };
