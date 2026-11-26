'use strict';
// Cérebro de contexto: notas por projeto, versões, busca FTS5 e recuperação econômica por orçamento de tokens.

const fs = require('fs');
const path = require('path');
const { nowIso, sha1, normalize, keywords, jaccard, estTokens } = require('../util');

const CATEGORIES = [
  ['objetivo', 'Objetivo'],
  ['arquitetura', 'Arquitetura'],
  ['tecnologias', 'Tecnologias'],
  ['estrutura', 'Estrutura de pastas'],
  ['funcionalidades', 'Funcionalidades existentes'],
  ['concluidas', 'Concluídas'],
  ['pendentes', 'Pendentes'],
  ['decisoes', 'Decisões técnicas'],
  ['problemas', 'Problemas conhecidos'],
  ['regras', 'Regras importantes'],
  ['preferencias', 'Preferências'],
  ['historico', 'Histórico de alterações'],
];
const CAT_KEYS = new Set(CATEGORIES.map((c) => c[0]));
const CAT_LABEL = Object.fromEntries(CATEGORIES);
// Sempre vão junto (dentro do orçamento): o que orienta qualquer tarefa.
const ESSENTIAL = new Set(['objetivo', 'regras', 'preferencias']);
const TIPO_TO_CAT = { decisao: 'decisoes', problema: 'problemas', concluida: 'concluidas', pendente: 'pendentes', regra: 'regras',
  preferencia: 'preferencias', arquitetura: 'arquitetura', funcionalidade: 'funcionalidades' };

const PATH_RE = /(?:^|[\s`'"(])((?:[\w.\-]+[\\/])+[\w.\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|css|scss|html|py|json|md|sql|go|rs|java|cs|php|vue|svelte))\b/g;

function ftsQuery(text) {
  const terms = keywords(text, 10).map((t) => t.replace(/[^a-z0-9_]/g, '')).filter((t) => t.length >= 3);
  return terms.length ? terms.map((t) => `"${t}"*`).join(' OR ') : null;
}

class Brain {
  constructor(db) { this.db = db; }

  categories() { return CATEGORIES.map(([key, label]) => ({ key, label })); }

  list(projectId, { category, status, q } = {}) {
    let rows;
    if (q && ftsQuery(q)) {
      rows = this.db.all(`SELECT m.*, bm25(memories_fts) AS score FROM memories_fts f JOIN memories m ON m.id = f.rowid
        WHERE memories_fts MATCH ? AND m.project_id = ? ORDER BY score LIMIT 200`, ftsQuery(q), projectId);
    } else {
      rows = this.db.all('SELECT * FROM memories WHERE project_id = ? ORDER BY pinned DESC, updated_at DESC', projectId);
    }
    if (category) rows = rows.filter((r) => r.category === category);
    if (status) rows = rows.filter((r) => r.status === status);
    const project = this.db.get('SELECT path FROM projects WHERE id = ?', projectId);
    return rows.map((r) => ({ ...r, stale: this.staleReason(r, project && project.path) }));
  }

  get(id) { return this.db.get('SELECT * FROM memories WHERE id = ?', id); }

  // Motivo para suspeitar que a nota está desatualizada (ou null).
  staleReason(m, root) {
    if (root) {
      PATH_RE.lastIndex = 0;
      let match; const missing = [];
      while ((match = PATH_RE.exec(m.content)) && missing.length < 3) {
        const rel = match[1].replace(/\\/g, '/');
        if (!fs.existsSync(path.join(root, rel))) missing.push(rel);
      }
      if (missing.length) return `Cita arquivo que não existe mais: ${missing.join(', ')}`;
    }
    const days = (Date.now() - Date.parse(m.updated_at)) / 86400000;
    if ((m.category === 'pendentes' || m.category === 'problemas') && days > 45) return `Sem revisão há ${Math.floor(days)} dias`;
    return null;
  }

  findDuplicate(projectId, category, title, content, ignoreId) {
    const hash = sha1(normalize(title + '\n' + content));
    const same = this.db.get('SELECT id, title FROM memories WHERE project_id = ? AND hash = ? AND id != ?', projectId, hash, ignoreId || 0);
    if (same) return { id: same.id, title: same.title, similarity: 1 };
    const candidates = this.db.all("SELECT id, title, content FROM memories WHERE project_id = ? AND category = ? AND id != ? AND status != 'arquivada'", projectId, category, ignoreId || 0);
    let best = null;
    for (const c of candidates) {
      const s = jaccard(title + ' ' + content, c.title + ' ' + c.content);
      if (s >= 0.72 && (!best || s > best.similarity)) best = { id: c.id, title: c.title, similarity: Math.round(s * 100) / 100 };
    }
    return best;
  }

  create(projectId, data, { force = false } = {}) {
    const category = CAT_KEYS.has(data.category) ? data.category : 'decisoes';
    const title = String(data.title || '').trim().slice(0, 200) || 'Sem título';
    const content = String(data.content || '').slice(0, 20000);
    if (!force) {
      const dup = this.findDuplicate(projectId, category, title, content);
      if (dup) return { duplicate: dup };
    }
    const now = nowIso();
    const id = this.db.insert(`INSERT INTO memories(project_id, category, title, content, tags, pinned, status, source, hash, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, projectId, category, title, content, String(data.tags || '').slice(0, 300),
      data.pinned ? 1 : 0, data.status || 'ativa', data.source || 'manual', sha1(normalize(title + '\n' + content)), now, now);
    return { memory: this.get(id) };
  }

  update(id, patch, reason = 'edição manual') {
    const m = this.get(id);
    if (!m) throw new Error('Nota não encontrada');
    const next = {
      category: CAT_KEYS.has(patch.category) ? patch.category : m.category,
      title: patch.title != null ? String(patch.title).trim().slice(0, 200) || m.title : m.title,
      content: patch.content != null ? String(patch.content).slice(0, 20000) : m.content,
      tags: patch.tags != null ? String(patch.tags).slice(0, 300) : m.tags,
      pinned: patch.pinned != null ? (patch.pinned ? 1 : 0) : m.pinned,
      status: patch.status || m.status,
    };
    const textChanged = next.title !== m.title || next.content !== m.content || next.category !== m.category;
    this.db.tx(() => {
      if (textChanged) {
        this.db.run('INSERT INTO memory_versions(memory_id, version, category, title, content, changed_at, reason) VALUES(?, ?, ?, ?, ?, ?, ?)',
          id, m.version, m.category, m.title, m.content, nowIso(), reason);
      }
      this.db.run(`UPDATE memories SET category = ?, title = ?, content = ?, tags = ?, pinned = ?, status = ?, hash = ?, version = version + ?, updated_at = ? WHERE id = ?`,
        next.category, next.title, next.content, next.tags, next.pinned, next.status, sha1(normalize(next.title + '\n' + next.content)), textChanged ? 1 : 0, nowIso(), id);
    });
    return this.get(id);
  }

  versions(id) { return this.db.all('SELECT * FROM memory_versions WHERE memory_id = ? ORDER BY version DESC', id); }

  restoreVersion(versionId) {
    const v = this.db.get('SELECT * FROM memory_versions WHERE id = ?', versionId);
    if (!v) throw new Error('Versão não encontrada');
    return this.update(v.memory_id, { category: v.category, title: v.title, content: v.content }, `restaurada a versão ${v.version}`);
  }

  remove(id) { this.db.run('DELETE FROM memories WHERE id = ?', id); }

  merge(keepId, dropId) {
    const keep = this.get(keepId); const drop = this.get(dropId);
    if (!keep || !drop) throw new Error('Nota não encontrada');
    const content = keep.content.includes(drop.content) ? keep.content : `${keep.content}\n\n${drop.content}`.trim();
    this.update(keepId, { content }, `mesclada com "${drop.title}"`);
    this.remove(dropId);
    return this.get(keepId);
  }

  // Seleciona só o que interessa à tarefa, dentro do orçamento. Nada de mandar o cérebro inteiro.
  retrieve(projectId, prompt, budgetTokens = 1200, excludeIds = [], track = true) {
    const exclude = new Set(excludeIds);
    const picked = []; let used = 0;
    const cost = (m) => estTokens(m.title.length + Math.min(m.content.length, 700) + 24);
    const take = (m, why) => {
      if (exclude.has(m.id) || picked.some((p) => p.id === m.id)) return false;
      const c = cost(m);
      if (used + c > budgetTokens) return false;
      picked.push({ ...m, why }); used += c; return true;
    };
    const active = "status = 'ativa'";
    const essentials = this.db.all(`SELECT * FROM memories WHERE project_id = ? AND ${active} AND (pinned = 1 OR category IN ('objetivo','regras','preferencias')) ORDER BY pinned DESC, updated_at DESC LIMIT 12`, projectId);
    const essentialBudget = Math.round(budgetTokens * 0.4);
    for (const m of essentials) { if (used >= essentialBudget) break; take(m, m.pinned ? 'fixada' : 'essencial'); }
    const q = ftsQuery(prompt);
    if (q) {
      const hits = this.db.all(`SELECT m.* FROM memories_fts f JOIN memories m ON m.id = f.rowid
        WHERE memories_fts MATCH ? AND m.project_id = ? AND m.${active} AND m.category != 'historico' ORDER BY bm25(memories_fts) LIMIT 12`, q, projectId);
      for (const m of hits) take(m, 'relacionada ao pedido');
    }
    if (picked.length && track) {
      const ids = picked.map((p) => p.id);
      this.db.run(`UPDATE memories SET uses = uses + 1, last_used_at = ? WHERE id IN (${ids.map(() => '?').join(',')})`, nowIso(), ...ids);
    }
    return { items: picked, tokens: used, skipped: exclude.size };
  }

  format(items) {
    return items.map((m) => {
      const body = m.content.length > 700 ? m.content.slice(0, 700) + '…' : m.content;
      return `- [${CAT_LABEL[m.category] || m.category}] ${m.title}${body ? ': ' + body.replace(/\s*\n\s*/g, ' ') : ''}`;
    }).join('\n');
  }

  // Resumo local (sem IA) de uma execução que alterou o projeto.
  addSessionSummary(projectId, { prompt, filesEdited, commands, resultText, runId }) {
    const title = String(prompt || '').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Alteração';
    const parts = [];
    if (filesEdited && filesEdited.length) parts.push('Arquivos alterados: ' + filesEdited.slice(0, 12).join(', '));
    if (commands && commands.length) parts.push('Comandos: ' + commands.slice(0, 5).join(' · '));
    if (resultText) parts.push('Resultado: ' + resultText.replace(/\s+/g, ' ').slice(0, 280));
    parts.push(`Execução #${runId}`);
    return this.create(projectId, { category: 'historico', title, content: parts.join('\n'), source: 'auto' }, { force: true });
  }

  // Aprendizados que o Claude marcou na resposta ficam como "sugeridas" até o usuário aprovar.
  addSuggestions(projectId, items) {
    const out = [];
    for (const it of items.slice(0, 5)) {
      const category = TIPO_TO_CAT[it.tipo] || 'decisoes';
      const title = it.text.split(/[.:\n]/)[0].slice(0, 90);
      const r = this.create(projectId, { category, title, content: it.text, source: 'claude', status: 'sugerida' });
      if (r.memory) out.push(r.memory);
    }
    return out;
  }

  stats(projectId) {
    const rows = this.db.all('SELECT category, status, COUNT(*) n FROM memories WHERE project_id = ? GROUP BY category, status', projectId);
    return rows;
  }

  backlinks(projectId, title) {
    const like = `%[[${title}]]%`;
    return this.db.all('SELECT id, title, category FROM memories WHERE project_id = ? AND content LIKE ?', projectId, like);
  }

  exportMarkdown(projectId, dir) {
    const project = this.db.get('SELECT name FROM projects WHERE id = ?', projectId);
    const base = path.join(dir, safeName(project ? project.name : 'projeto'));
    let count = 0;
    for (const m of this.db.all('SELECT * FROM memories WHERE project_id = ?', projectId)) {
      const folder = path.join(base, CAT_LABEL[m.category] || m.category);
      fs.mkdirSync(folder, { recursive: true });
      const front = `---\ncategoria: ${m.category}\nstatus: ${m.status}\ntags: [${m.tags}]\natualizada: ${m.updated_at}\nversao: ${m.version}\n---\n\n`;
      fs.writeFileSync(path.join(folder, safeName(m.title) + '.md'), front + `# ${m.title}\n\n${m.content}\n`, 'utf8');
      count++;
    }
    return { dir: base, count };
  }
}

function safeName(s) { return String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 80).trim() || 'nota'; }

module.exports = { Brain, CATEGORIES, CAT_LABEL, ESSENTIAL, ftsQuery };
