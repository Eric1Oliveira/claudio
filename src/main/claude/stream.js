'use strict';
// Interpreta o stream-json do Claude Code e mantém o estado de uma execução.
// Módulo puro (sem Electron), testado em tests/run.mjs.

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const EXEC_TOOLS = new Set(['Bash', 'PowerShell', 'BashOutput', 'KillShell', 'Monitor']);
const WEB_TOOLS = new Set(['WebFetch', 'WebSearch']);

function shortPath(p, root) {
  if (!p) return '';
  let s = String(p).replace(/\\/g, '/');
  if (root) {
    const r = String(root).replace(/\\/g, '/').replace(/\/$/, '');
    if (s.toLowerCase().startsWith(r.toLowerCase() + '/')) s = s.slice(r.length + 1);
  }
  return s.length > 80 ? '…' + s.slice(-78) : s;
}

// Fase visível + rótulo humano de cada ferramenta.
function describeTool(name, input, root) {
  const i = input || {};
  if (READ_TOOLS.has(name)) {
    const target = i.file_path || i.notebook_path || i.pattern || i.path || '';
    const verb = name === 'Grep' ? 'Buscando' : name === 'Glob' ? 'Procurando arquivos' : 'Lendo';
    return { phase: 'lendo', label: verb, target: name === 'Grep' || name === 'Glob' ? String(target) : shortPath(target, root) };
  }
  if (EDIT_TOOLS.has(name)) return { phase: 'editando', label: name === 'Write' ? 'Criando arquivo' : 'Editando', target: shortPath(i.file_path || i.notebook_path, root) };
  if (EXEC_TOOLS.has(name)) return { phase: 'executando', label: 'Executando', target: String(i.command || i.description || '').slice(0, 160) };
  if (WEB_TOOLS.has(name)) return { phase: 'pesquisando', label: name === 'WebSearch' ? 'Pesquisando na web' : 'Abrindo página', target: String(i.query || i.url || '').slice(0, 120) };
  if (name === 'Skill') return { phase: 'skill', label: 'Carregando skill', target: String(i.skill || i.command || '') };
  if (name === 'Task' || name === 'Agent') return { phase: 'subagente', label: 'Subagente', target: String(i.description || i.subagent_type || '').slice(0, 120) };
  if (name === 'TodoWrite' || name === 'TaskCreate' || name === 'TaskUpdate') return { phase: 'planejando', label: 'Organizando etapas', target: '' };
  return { phase: 'ferramenta', label: name, target: '' };
}

function resultChars(content) {
  if (content == null) return 0;
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) return content.reduce((n, c) => n + (c && typeof c.text === 'string' ? c.text.length : 0), 0);
  return JSON.stringify(content).length;
}

const MEMORY_TAG = /<claudio-memoria(?:\s+tipo="([a-z_]+)")?\s*>([\s\S]*?)<\/claudio-memoria>/gi;
function extractMemories(text) {
  const items = [];
  const clean = String(text || '').replace(MEMORY_TAG, (_, tipo, body) => {
    const t = body.trim();
    if (t) items.push({ tipo: (tipo || 'decisao').toLowerCase(), text: t.slice(0, 600) });
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { clean, items };
}

const QUESTION_TAG = /<claudio-pergunta(?:\s+titulo="([^"]*)")?\s*>([\s\S]*?)<\/claudio-pergunta>/gi;
const RECOMMENDED = /\s*\(recomendad[oa]\)\s*$/i;
function extractQuestions(text) {
  const questions = [];
  const clean = String(text || '').replace(QUESTION_TAG, (_, titulo, body) => {
    const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
    let title = (titulo || '').trim();
    if (!title && lines.length && !/^([-*•]|\d+[.)])\s/.test(lines[0])) title = lines.shift();
    const options = lines.map((l) => l.replace(/^([-*•]|\d+[.)])\s*/, '')).filter(Boolean).slice(0, 6)
      .map((l) => ({ label: l.replace(RECOMMENDED, '').slice(0, 200), recommended: RECOMMENDED.test(l) }));
    if (title && options.length) questions.push({ title: title.slice(0, 200), options });
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { clean, questions: questions.slice(0, 4) };
}

class RunState {
  constructor({ root } = {}) {
    this.root = root || '';
    this.sessionId = null;
    this.model = null;
    this.apiKeySource = null;
    this.initSkills = null;
    this.initPlugins = null;
    this.phase = 'iniciando';
    this.detail = '';
    this.steps = []; // linha do tempo: { kind: 'text'|'tool', ... }
    this.tools = new Map();
    this.liveText = '';
    this.baseContext = null;
    this.result = null;
    this.rateLimit = null;
    this.thinking = false;
    this.lastUsage = null;
    this.calls = []; // uma entrada por chamada à API da conversa principal: { cr, cc, ctx }
  }

  // Recebe um evento já parseado; devolve lista de atualizações para a interface.
  push(ev) {
    const out = [];
    if (!ev || typeof ev !== 'object') return out;
    const setPhase = (phase, detail = '') => {
      if (phase !== this.phase || detail !== this.detail) {
        this.phase = phase; this.detail = detail;
        out.push({ type: 'phase', phase, detail });
      }
    };

    switch (ev.type) {
      case 'system':
        if (ev.subtype === 'init') {
          this.sessionId = ev.session_id || this.sessionId;
          this.model = ev.model || null;
          this.apiKeySource = ev.apiKeySource || null;
          this.initSkills = Array.isArray(ev.skills) ? ev.skills : null;
          this.initPlugins = Array.isArray(ev.plugins) ? ev.plugins : null;
          out.push({ type: 'init', sessionId: this.sessionId, model: this.model, apiKeySource: this.apiKeySource });
          setPhase('pensando');
        }
        break;

      case 'stream_event': {
        if (ev.parent_tool_use_id) break;
        const e = ev.event || {};
        if (e.type === 'content_block_start' && e.content_block) {
          const b = e.content_block;
          if (b.type === 'thinking') { this.thinking = true; setPhase('pensando'); }
          else if (b.type === 'text') setPhase('escrevendo');
          else if (b.type === 'tool_use') { const d = describeTool(b.name, {}, this.root); setPhase(d.phase, d.label); }
        } else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') {
          this.liveText += e.delta.text;
          out.push({ type: 'delta', text: e.delta.text });
        } else if (e.type === 'message_start') {
          this.liveText = '';
        }
        break;
      }

      case 'assistant': {
        const msg = ev.message || {};
        if (msg.usage) {
          this.lastUsage = msg.usage;
          if (!ev.parent_tool_use_id) {
            const u = msg.usage;
            const ctx = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
            if (this.baseContext == null) this.baseContext = ctx;
            // O Claude Code emite um evento por bloco da mesma resposta; conta cada chamada uma vez.
            if (!msg.id || msg.id !== this.lastCallId) {
              this.lastCallId = msg.id;
              this.calls.push({ cr: u.cache_read_input_tokens || 0, cc: u.cache_creation_input_tokens || 0, ctx });
            }
          }
        }
        if (ev.parent_tool_use_id) break; // texto de subagente não entra na conversa principal
        for (const block of msg.content || []) {
          if (block.type === 'text' && block.text) {
            const last = this.steps[this.steps.length - 1];
            if (last && last.kind === 'text' && last.msgId === msg.id) last.text += block.text;
            else this.steps.push({ kind: 'text', text: block.text, msgId: msg.id });
            out.push({ type: 'text', text: block.text });
            this.liveText = '';
          } else if (block.type === 'tool_use') {
            const d = describeTool(block.name, block.input, this.root);
            const tool = { id: block.id, name: block.name, input: block.input || {}, ...d, ok: null, chars: 0, at: Date.now() };
            this.tools.set(block.id, tool);
            this.steps.push({ kind: 'tool', id: block.id, name: block.name, phase: d.phase, label: d.label, target: d.target, ok: null });
            out.push({ type: 'tool', id: block.id, name: block.name, phase: d.phase, label: d.label, target: d.target });
            setPhase(d.phase, d.target ? `${d.label} ${d.target}` : d.label);
          } else if (block.type === 'thinking') {
            this.thinking = true;
          }
        }
        break;
      }

      case 'user': {
        const content = (ev.message && ev.message.content) || [];
        if (!Array.isArray(content)) break;
        for (const block of content) {
          if (block.type !== 'tool_result') continue;
          const tool = this.tools.get(block.tool_use_id);
          if (!tool) continue;
          tool.ok = !block.is_error;
          tool.chars = resultChars(block.content);
          const step = this.steps.find((s) => s.kind === 'tool' && s.id === tool.id);
          if (step) step.ok = tool.ok;
          out.push({ type: 'tool_result', id: tool.id, ok: tool.ok });
        }
        if (!ev.parent_tool_use_id) setPhase('pensando');
        break;
      }

      case 'rate_limit_event':
        this.rateLimit = ev.rate_limit_info || null;
        out.push({ type: 'rate_limit', info: this.rateLimit });
        break;

      case 'result':
        this.result = ev;
        this.sessionId = ev.session_id || this.sessionId;
        setPhase('finalizando');
        out.push({ type: 'result', ok: !ev.is_error });
        break;

      default:
        break;
    }
    return out;
  }

  finalText() {
    return this.steps.filter((s) => s.kind === 'text').map((s) => s.text.trim()).filter(Boolean).join('\n\n');
  }

  denials() {
    const r = this.result;
    return r && Array.isArray(r.permission_denials) ? r.permission_denials : [];
  }

  summary() {
    const counts = {};
    const filesRead = new Set(); const filesEdited = new Set(); const commands = []; const skills = [];
    for (const t of this.tools.values()) {
      counts[t.name] = (counts[t.name] || 0) + 1;
      const i = t.input || {};
      if (t.name === 'Read' && i.file_path) filesRead.add(shortPath(i.file_path, this.root));
      if (EDIT_TOOLS.has(t.name) && (i.file_path || i.notebook_path)) filesEdited.add(shortPath(i.file_path || i.notebook_path, this.root));
      if (EXEC_TOOLS.has(t.name) && i.command) commands.push(String(i.command).slice(0, 300));
      if (t.name === 'Skill' && (i.skill || i.command)) skills.push(String(i.skill || i.command));
    }
    const r = this.result || {};
    const u = r.usage || {};
    return {
      toolCounts: counts,
      filesRead: [...filesRead],
      filesEdited: [...filesEdited],
      commands,
      skills,
      usage: {
        input: u.input_tokens || 0,
        output: u.output_tokens || 0,
        cacheCreate: u.cache_creation_input_tokens || 0,
        cacheRead: u.cache_read_input_tokens || 0,
        ttl1h: !!(u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens),
      },
      costUsd: typeof r.total_cost_usd === 'number' ? r.total_cost_usd : null,
      modelUsage: r.modelUsage || null,
      numTurns: r.num_turns || 0,
      durationMs: r.duration_ms || null,
      isError: !!r.is_error,
      subtype: r.subtype || null,
      resultText: typeof r.result === 'string' ? r.result : '',
      apiErrorStatus: r.api_error_status || null,
    };
  }
}

// Divide um fluxo de texto em linhas JSON.
class LineSplitter {
  constructor(onLine) { this.buf = ''; this.onLine = onLine; }
  feed(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (line) this.onLine(line);
    }
  }
  flush() { const l = this.buf.trim(); this.buf = ''; if (l) this.onLine(l); }
}

module.exports = { RunState, LineSplitter, describeTool, extractMemories, extractQuestions, shortPath, READ_TOOLS, EDIT_TOOLS, EXEC_TOOLS };
