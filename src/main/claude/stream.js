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

// ---------- tags <claudio-…> ----------
// O Claude devolve perguntas, aprendizados e a ida para um projeto em blocos <claudio-pergunta>, <claudio-memoria> e
// <claudio-projeto>. Ele nem sempre acerta o formato (aspas no título, bloco sem fechar, cerca de código em volta,
// tag que se fecha sozinha), então a leitura tolera esses desvios.
const OPEN_QUOTED = /<claudio-(pergunta|memoria|projeto)(?:\s+([^\n]*?["'”’]))?\s*>/i; // termina na aspa final: o título pode ter ">" ou aspas
const OPEN_LOOSE = /<claudio-(pergunta|memoria|projeto)\b([^>\n]*)>/i;
const ANY_OPEN = /<claudio-(?:pergunta|memoria|projeto)\b/i;
const SELF_CLOSED = /\/\s*>$/;
const FENCE = /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n[ \t]*\2[ \t]*(?=\n|$)/g;

function matchOpen(text) {
  const a = OPEN_QUOTED.exec(text); const b = OPEN_LOOSE.exec(text);
  if (a && b) return b.index < a.index ? b : a;
  return a || b;
}

// Bloco que não foi fechado: vale só até o fim da lista de opções; o resto continua sendo texto.
function unclosedLength(body) {
  let used = 0; let sawOption = false;
  for (const part of body.split(/(\n\s*\n)/)) {
    if (sawOption && part.trim() && !/^\s*(?:[-*•–]|\d+[.)])\s/.test(part)) break;
    if (/(?:^|\n)\s*(?:[-*•–]|\d+[.)])\s/.test(part)) sawOption = true;
    used += part.length;
  }
  return used;
}

function scanBlocks(text, onBlock) {
  let out = ''; let rest = text;
  for (;;) {
    const m = matchOpen(rest);
    if (!m) return out + rest;
    if (rest[m.index - 1] === '`') { // citada em código na linha: é texto, não um bloco
      const skip = m.index + m[0].length;
      out += rest.slice(0, skip); rest = rest.slice(skip);
      continue;
    }
    out += rest.slice(0, m.index);
    const after = rest.slice(m.index + m[0].length);
    const close = new RegExp(`</\\s*claudio-${m[1]}\\s*>`, 'i').exec(after);
    const next = after.search(ANY_OPEN);
    let body; let used;
    if (SELF_CLOSED.test(m[0])) { body = ''; used = 0; }
    else if (close && (next < 0 || close.index < next)) { body = after.slice(0, close.index); used = close.index + close[0].length; }
    else { const limit = next >= 0 ? next : after.length; used = unclosedLength(after.slice(0, limit)); body = after.slice(0, used); }
    const keep = onBlock(m[1].toLowerCase(), m[2] || '', body);
    if (keep) out += rest.slice(m.index, m.index + m[0].length + used);
    rest = after.slice(used);
  }
}

// Tira os blocos do texto e chama onBlock(nome, atributos, corpo). Um exemplo dentro de um bloco de código fica
// como está; se a cerca só embrulha as tags (erro comum do modelo), ela é descartada.
function takeBlocks(text, onBlock) {
  const src = String(text || '');
  let out = ''; let last = 0;
  for (const m of src.matchAll(FENCE)) {
    out += scanBlocks(src.slice(last, m.index), onBlock);
    const onlyTags = ANY_OPEN.test(m[3]) && !scanBlocks(m[3], () => false).trim();
    out += onlyTags ? m[1] + scanBlocks(m[3], onBlock) : m[0];
    last = m.index + m[0].length;
  }
  return (out + scanBlocks(src.slice(last), onBlock)).replace(/\n{3,}/g, '\n\n').trim();
}

const unescapeHtml = (s) => s.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function extractMemories(text) {
  const items = [];
  const clean = takeBlocks(text, (name, attrs, body) => {
    if (name !== 'memoria') return true;
    const t = body.trim();
    const tipo = /tipo\s*=\s*["'“]?([a-z_]+)/i.exec(attrs);
    if (t) items.push({ tipo: (tipo ? tipo[1] : 'decisao').toLowerCase(), text: t.slice(0, 600) });
    return false;
  });
  return { clean, items };
}

const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 6;
const BULLET = /^(?:[-*•–]|\d+[.)]|[a-hA-H][.)])\s+(?:\[[ x]?\]\s+)?/;
const RECOMMENDED = /\s*(?:[([]\s*(?:op[çc][ãa]o\s+)?recomendad[oa](?:\s[^)\]]*)?[)\]]|[—–-]\s*recomendad[oa]\s*\.?$)/i;
// A interface sempre oferece resposta livre; uma opção "Outro" clicada não diria nada ao Claude.
const FREE_OPTION = /^outr[oa]s?(?:\s+(?:op[çc][ãa]o|resposta))?\s*(?:[(:.…].*)?$/i;
const plain = (s) => unescapeHtml(s).replace(/\*\*|__|`/g, '').trim();

function parseOption(line) {
  const recommended = RECOMMENDED.test(line);
  const text = plain(line.replace(RECOMMENDED, '')).replace(/\s+([:;,.])/g, '$1');
  const m = /^(.{2,80}?)\s+[—–-]\s+(.{3,})$/.exec(text);
  return { label: (m ? m[1] : text).slice(0, 200), ...(m ? { desc: m[2].slice(0, 240) } : {}), recommended };
}

function parseQuestion(attrs, body) {
  const at = /t[ií]t(?:ulo|le)\s*=\s*["“'‘]([\s\S]*?)["”'’](?=\s+[\w-]+\s*=|\s*$)/i.exec(attrs) || /t[ií]t(?:ulo|le)\s*=\s*(.+)$/i.exec(attrs);
  let title = at ? plain(at[1]) : '';
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const bulleted = lines.some((l) => BULLET.test(l));
  const raw = [];
  for (const l of lines) {
    if (BULLET.test(l)) raw.push(l.replace(BULLET, ''));
    else if (!title && !raw.length) title = plain(l);
    else if (!bulleted) raw.push(l);
    else if (raw.length) raw[raw.length - 1] += `${/\s[—–-]\s/.test(raw[raw.length - 1]) ? ' ' : ' — '}${l}`; // explicação na linha de baixo
  }
  if (!title) return null;
  const options = [];
  for (const o of raw.map(parseOption)) {
    if (!o.label || FREE_OPTION.test(o.label) || options.some((x) => x.label.toLowerCase() === o.label.toLowerCase())) continue;
    if (o.recommended && options.some((x) => x.recommended)) o.recommended = false;
    options.push(o);
  }
  return { title: title.slice(0, 240), options: options.slice(0, MAX_OPTIONS) };
}

function extractQuestions(text) {
  const questions = [];
  const clean = takeBlocks(text, (name, attrs, body) => {
    if (name !== 'pergunta') return true;
    const q = parseQuestion(attrs, body);
    if (q && !questions.some((x) => x.title === q.title)) questions.push(q);
    return false;
  });
  return { clean, questions: questions.slice(0, MAX_QUESTIONS) };
}

// Conversa livre que vira trabalho de projeto: <claudio-projeto acao="novo" nome="…" pasta="…">resumo</claudio-projeto>
// ou <claudio-projeto acao="continuar" id="3">resumo</claudio-projeto>. Vale o último bloco válido.
function attrOf(attrs, key) {
  const m = new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|“([^”]*)”|'([^']*)'|([^\\s"'/>]+))`, 'i').exec(attrs);
  return m ? unescapeHtml(m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim() : '';
}

function extractHandoff(text) {
  let handoff = null;
  const clean = takeBlocks(text, (name, attrs, body) => {
    if (name !== 'projeto') return true;
    const id = Number(attrOf(attrs, 'id'));
    const summary = plain(body).replace(/\s+/g, ' ').slice(0, 300);
    if (/contin/i.test(attrOf(attrs, 'a[cç][aã]o')) || attrOf(attrs, 'id')) {
      if (Number.isInteger(id) && id > 0) handoff = { action: 'continuar', projectId: id, summary };
    } else {
      const dir = attrOf(attrs, 'pasta').replace(/[\\/]+$/, '').slice(0, 400);
      const label = plain(attrOf(attrs, 'nome')).slice(0, 80) || dir.split(/[\\/]/).pop();
      if (dir) handoff = { action: 'novo', name: label, path: dir, summary };
    }
    return false;
  });
  return { clean, handoff };
}

const stripTags = (text) => takeBlocks(text, () => false);

// Filtro do texto ao vivo: as tags chegam quebradas em pedaços ("<clau", "dio-pergunta tit…") e não podem piscar na
// tela. Solta o texto normal na hora e segura só o que é, ou ainda pode virar, uma tag.
class TagStream {
  constructor() { this.buf = ''; this.inside = null; this.prev = ''; }

  // Devolve { text, closed }: o texto visível e quantos blocos de pergunta terminaram neste trecho.
  feed(chunk) {
    this.buf += chunk;
    let text = ''; let closed = 0;
    const emit = (s) => { if (s) { text += s; this.prev = s[s.length - 1]; } };
    for (;;) {
      if (this.inside) {
        const m = new RegExp(`</\\s*claudio-${this.inside}\\s*>`, 'i').exec(this.buf);
        if (!m) break;
        if (this.inside === 'pergunta') closed++;
        this.buf = this.buf.slice(m.index + m[0].length); this.inside = null;
        continue;
      }
      const i = this.buf.indexOf('<');
      if (i < 0) { emit(this.buf); this.buf = ''; break; }
      emit(this.buf.slice(0, i)); this.buf = this.buf.slice(i);
      const head = this.buf.slice(0, 9).toLowerCase();
      const maybe = this.prev !== '`' && '<claudio-'.startsWith(head);
      if (maybe) {
        const m = matchOpen(this.buf);
        if (m && m.index === 0) { if (!SELF_CLOSED.test(m[0])) this.inside = m[1].toLowerCase(); this.buf = this.buf.slice(m[0].length); continue; }
        if (this.buf.length < 600 && !/\n\s*\n/.test(this.buf)) break; // pode completar no próximo trecho
      }
      emit('<'); this.buf = this.buf.slice(1);
    }
    return { text, closed };
  }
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
    this.liveText = ''; // só o que aparece na tela (sem tags)
    this.liveRaw = '';
    this.tags = new TagStream();
    this.questions = [];
    this.seen = new Set();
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
        this.phase = phase; this.detail = detail; this.seen.add(phase);
        out.push({ type: 'phase', phase, detail });
      }
    };

    const ask = (questions) => {
      if (!questions.length) return;
      this.questions = questions;
      setPhase('perguntando', questions.length === 1 ? '1 pergunta' : `${questions.length} perguntas`);
      out.push({ type: 'questions', questions });
    };
    const resetLive = () => { this.liveText = ''; this.liveRaw = ''; this.tags = new TagStream(); };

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
          this.liveRaw += e.delta.text;
          const r = this.tags.feed(e.delta.text);
          this.liveText += r.text;
          if (r.text) out.push({ type: 'delta', text: r.text });
          if (this.tags.inside === 'pergunta') setPhase('perguntando', this.detail);
          if (r.closed) ask(extractQuestions(this.liveRaw).questions);
        } else if (e.type === 'message_start') {
          resetLive();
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
            out.push({ type: 'text', text: stripTags(block.text) });
            resetLive();
            if (ANY_OPEN.test(block.text)) ask(extractQuestions(this.finalText()).questions);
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
      errors: Array.isArray(r.errors) ? r.errors.join('\n') : '',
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

module.exports = { RunState, LineSplitter, TagStream, describeTool, extractMemories, extractQuestions, extractHandoff, stripTags, shortPath, READ_TOOLS, EDIT_TOOLS, EXEC_TOOLS };
