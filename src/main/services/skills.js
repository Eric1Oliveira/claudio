'use strict';
// Skills: detecção (arquivos + confirmação pela sessão do Claude Code), ativação, pacotes e perfis.
// O CLAUDIO não altera ~/.claude: ativar/desativar vale só para as sessões abertas por ele.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { nowIso, safeJson, estTokens } = require('../util');

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let [, key, val] = kv;
    if (val === '|' || val === '>' || val === '|-' || val === '>-' || val === '') {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      val = block.join(val.startsWith('|') ? '\n' : ' ');
    } else {
      while (i + 1 < lines.length && /^\s{2,}\S/.test(lines[i + 1]) && !/^\s*[\w-]+:\s/.test(lines[i + 1])) val += ' ' + lines[++i].trim();
    }
    out[key] = val.replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

function readSkill(dir) {
  const file = path.join(dir, 'SKILL.md');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const fm = parseFrontmatter(text);
  const name = (fm.name || path.basename(dir)).trim();
  const description = (fm.description || '').slice(0, 1500);
  return { name, description, path: dir, listing_tokens: estTokens(name.length + description.length + 10), body_tokens: estTokens(text.length) };
}

// Procura SKILL.md até `depth` níveis (coleções como superpowers/skills/* ou synced/<org>/*).
function scanRoot(root, depth = 3) {
  const found = [];
  function walk(dir, d) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() && !e.isSymbolicLink()) continue;
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (fs.existsSync(path.join(full, 'SKILL.md'))) { const s = readSkill(full); if (s) found.push(s); }
      else if (d < depth) walk(full, d + 1);
    }
  }
  walk(root, 1);
  return found;
}

const BUILTIN_PACKS = [
  { name: 'Desenvolvimento', description: 'Programação, depuração, revisão de código, simplificação e segurança.',
    skills: ['systematic-debugging', 'superpowers:systematic-debugging', 'requesting-code-review', 'code-review', 'simplify', 'security-review', 'verification-before-completion', 'superpowers:verification-before-completion', 'test-driven-development', 'superpowers:test-driven-development'] },
  { name: 'Frontend', description: 'Design de interfaces, UX, responsividade, animações e acessibilidade.',
    skills: ['frontend-design', 'design-skill', 'design-taste-frontend', 'impeccable', 'animate', 'mobile-native', 'apple-design', 'emil-design-eng', 'break-ui'] },
  { name: 'Análise', description: 'Planejamento, documentação, requisitos e arquitetura.',
    skills: ['brainstorming', 'superpowers:brainstorming', 'writing-plans', 'superpowers:writing-plans', 'executing-plans', 'graphify'] },
];

class Skills {
  constructor(db) { this.db = db; }

  seed() {
    if (this.db.get('SELECT COUNT(*) n FROM packs').n === 0) {
      const now = nowIso();
      for (const p of BUILTIN_PACKS) this.db.insert('INSERT INTO packs(name, description, skills, builtin, created_at) VALUES(?, ?, ?, 1, ?)', p.name, p.description, JSON.stringify(p.skills), now);
    }
    if (this.db.get('SELECT COUNT(*) n FROM profiles').n === 0) {
      const pack = (n) => (this.db.get('SELECT id FROM packs WHERE name = ?', n) || {}).id || null;
      const now = nowIso();
      const rows = [
        ['Econômico', 'Sem skills e com ferramentas de leitura e edição: o menor contexto para tarefas do dia a dia.', 'none', null, 'auto', 'auto', 'edicao', 'bypassPermissions'],
        ['Desenvolvimento', 'Pacote Desenvolvimento, ferramentas de desenvolvimento, autônomo.', 'selected', pack('Desenvolvimento'), 'auto', 'auto', 'dev', 'bypassPermissions'],
        ['Frontend', 'Pacote Frontend, ferramentas de desenvolvimento, autônomo.', 'selected', pack('Frontend'), 'auto', 'auto', 'dev', 'bypassPermissions'],
        ['Análise (somente leitura)', 'Pacote Análise; o Claude só lê e planeja, sem alterar arquivos.', 'selected', pack('Análise'), 'auto', 'auto', 'leitura', 'plan'],
      ];
      for (const r of rows) this.db.insert('INSERT INTO profiles(name, description, skill_mode, pack_id, model, effort, tools_profile, permission_mode, builtin, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, ?)', ...r, now);
    }
  }

  // Varre as pastas conhecidas e atualiza a tabela (sem chamar o Claude).
  scan(projects = []) {
    const home = os.homedir();
    const found = [];
    for (const s of scanRoot(path.join(home, '.claude', 'skills'))) found.push({ ...s, source: 'usuario', key: s.name });
    for (const p of projects) {
      if (!p.exists) continue;
      for (const s of scanRoot(path.join(p.path, '.claude', 'skills'), 1)) found.push({ ...s, source: 'projeto', key: `projeto:${p.id}:${s.name}`, projectName: p.name });
    }
    // Plugins vistos na última sessão (o init do Claude Code informa o caminho).
    const plugins = safeJson((this.db.get("SELECT value FROM settings WHERE key = 'skills.lastPlugins'") || {}).value, []) || [];
    for (const pl of plugins) {
      if (!pl || !pl.path || !pl.name) continue;
      for (const s of scanRoot(path.join(pl.path, 'skills'), 1)) found.push({ ...s, name: `${pl.name}:${s.name}`, source: 'plugin', key: `${pl.name}:${s.name}` });
    }
    const now = nowIso();
    this.db.tx(() => {
      this.db.run("UPDATE skills SET present = 0 WHERE source != 'claude'");
      for (const s of found) {
        this.db.run(`INSERT INTO skills(key, name, description, source, path, listing_tokens, body_tokens, present, updated_at)
          VALUES(?, ?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name, description = excluded.description,
          source = excluded.source, path = excluded.path, listing_tokens = excluded.listing_tokens, body_tokens = excluded.body_tokens, present = 1, updated_at = excluded.updated_at`,
        s.key, s.name, s.description, s.source, s.path, s.listing_tokens, s.body_tokens, now);
      }
    });
    return this.list();
  }

  // Confirma com a lista oficial que o Claude Code enviou no início da sessão.
  reconcile(initSkills, initPlugins) {
    if (!Array.isArray(initSkills)) return;
    const now = nowIso();
    this.db.tx(() => {
      if (Array.isArray(initPlugins)) this.db.run("INSERT INTO settings(key, value) VALUES('skills.lastPlugins', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(initPlugins.map((p) => ({ name: p.name, path: p.path }))));
      this.db.run("INSERT INTO settings(key, value) VALUES('skills.lastInit', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ at: now, names: initSkills }));
      const rows = this.db.all('SELECT key, name FROM skills');
      const byName = new Map(rows.map((r) => [r.name, r]));
      for (const official of initSkills) {
        const short = official.includes(':') ? official.split(':').pop() : official;
        const row = byName.get(official) || (official.includes(':') ? null : byName.get(short));
        if (row) this.db.run('UPDATE skills SET official_name = ?, confirmed = 1 WHERE key = ?', official, row.key);
        else this.db.run(`INSERT INTO skills(key, name, official_name, description, source, path, confirmed, present, updated_at)
          VALUES(?, ?, ?, '', 'claude', '', 1, 1, ?) ON CONFLICT(key) DO UPDATE SET confirmed = 1, present = 1`, official, official, official, now);
      }
    });
  }

  list() {
    const rows = this.db.all('SELECT * FROM skills WHERE present = 1 ORDER BY source, name');
    const counts = {};
    for (const r of rows) { const s = r.name.split(':').pop(); counts[s] = (counts[s] || 0) + 1; }
    return rows.map((r) => ({ ...r, invoke: r.official_name || r.name, duplicated: counts[r.name.split(':').pop()] > 1 }));
  }

  setEnabled(key, enabled) { this.db.run('UPDATE skills SET enabled = ? WHERE key = ?', enabled ? 1 : 0, key); }

  lastInit() { return safeJson((this.db.get("SELECT value FROM settings WHERE key = 'skills.lastInit'") || {}).value, null); }

  packs() {
    const installed = new Set(this.list().map((s) => s.invoke));
    return this.db.all('SELECT * FROM packs ORDER BY builtin DESC, name').map((p) => {
      const skills = safeJson(p.skills, []);
      return { ...p, skills, available: skills.filter((s) => installed.has(s)), missing: skills.filter((s) => !installed.has(s)) };
    });
  }

  savePack(data) {
    const skills = JSON.stringify([...new Set((data.skills || []).map(String))].slice(0, 80));
    const name = String(data.name || '').trim().slice(0, 80);
    if (!name) throw new Error('Dê um nome ao pacote.');
    if (data.id) { this.db.run('UPDATE packs SET name = ?, description = ?, skills = ? WHERE id = ?', name, String(data.description || '').slice(0, 400), skills, data.id); return data.id; }
    return this.db.insert('INSERT INTO packs(name, description, skills, builtin, created_at) VALUES(?, ?, ?, 0, ?)', name, String(data.description || '').slice(0, 400), skills, nowIso());
  }

  removePack(id) {
    this.db.run('UPDATE profiles SET pack_id = NULL WHERE pack_id = ?', id);
    this.db.run('DELETE FROM packs WHERE id = ?', id);
  }

  profiles() { return this.db.all('SELECT * FROM profiles ORDER BY builtin DESC, name'); }

  saveProfile(data) {
    const name = String(data.name || '').trim().slice(0, 80);
    if (!name) throw new Error('Dê um nome ao perfil.');
    const vals = [name, String(data.description || '').slice(0, 400), data.skill_mode || 'default', data.pack_id || null, data.model || 'auto', data.effort || 'auto', data.tools_profile || 'completo', data.permission_mode || 'default'];
    if (data.id) { this.db.run('UPDATE profiles SET name = ?, description = ?, skill_mode = ?, pack_id = ?, model = ?, effort = ?, tools_profile = ?, permission_mode = ? WHERE id = ?', ...vals, data.id); return data.id; }
    return this.db.insert('INSERT INTO profiles(name, description, skill_mode, pack_id, model, effort, tools_profile, permission_mode, builtin, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 0, ?)', ...vals, nowIso());
  }

  removeProfile(id) {
    this.db.run('UPDATE projects SET profile_id = NULL WHERE profile_id = ?', id);
    this.db.run('DELETE FROM profiles WHERE id = ?', id);
  }

  packSkills(packId) {
    const p = this.db.get('SELECT skills FROM packs WHERE id = ?', packId);
    return p ? safeJson(p.skills, []) : [];
  }

  // Regras de bloqueio para a sessão: desativadas sempre; no modo "selecionadas", tudo que não foi escolhido.
  denyRules(mode, selected = []) {
    const all = this.list();
    const keep = new Set(selected);
    const deny = [];
    for (const s of all) {
      const name = s.invoke;
      if (!s.enabled) deny.push(name);
      else if (mode === 'selected' && !keep.has(name) && !keep.has(s.name)) deny.push(name);
    }
    return [...new Set(deny)].map((n) => `Skill(${n})`);
  }

  // Custo estimado da lista de skills no contexto (descrições) — usado no painel de economia.
  listingTokens() {
    return this.list().filter((s) => s.enabled).reduce((n, s) => n + (s.listing_tokens || 0), 0);
  }
}

module.exports = { Skills, parseFrontmatter, scanRoot, BUILTIN_PACKS };
