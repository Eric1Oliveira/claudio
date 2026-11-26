'use strict';
// Consumo: dados oficiais do Claude Code (eventos de limite e resultado das execuções do CLAUDIO)
// + dados observados localmente nos transcripts (~/.claude/projects). Estimativas sempre rotuladas.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { nowIso, safeJson } = require('../util');

const WINDOW_MS = 5 * 3600 * 1000;
const ACCOUNT_URL = 'https://api.anthropic.com/api/oauth/usage';
const ACCOUNT_FRESH_MS = 20 * 60000;

function pickLimit(x) {
  if (!x || typeof x.utilization !== 'number') return null;
  const t = x.resets_at ? Date.parse(x.resets_at) : NaN;
  return { pct: x.utilization / 100, resetsAt: Number.isFinite(t) ? new Date(t).toISOString() : null };
}
const stillOpen = (l) => l && (!l.resetsAt || Date.parse(l.resetsAt) > Date.now());

class Usage {
  constructor(db, settings, economy, projects) {
    this.db = db; this.settings = settings; this.economy = economy; this.projects = projects;
    this.scanning = null;
    this.lastScan = null;
    this.root = path.join(os.homedir(), '.claude', 'projects');
  }

  scan() {
    if (this.scanning) return this.scanning;
    const known = {};
    for (const r of this.db.all('SELECT * FROM transcript_files')) known[r.path] = { size: r.size, mtime: r.mtime, offset: r.offset };
    this.scanning = new Promise((resolve) => {
      // No app instalado o worker fica fora do .asar (asarUnpack), onde o Node consegue carregá-lo.
      const workerFile = path.join(__dirname, '..', 'workers', 'transcripts.js').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
      const worker = new Worker(workerFile, { workerData: { root: this.root, known } });
      let added = 0; let files = 0;
      const upsert = this.db.db.prepare(`INSERT INTO usage_events(msg_id, ts, session_id, project_path, model, input, output, cache_create, cache_read)
        VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(msg_id) DO UPDATE SET output = max(output, excluded.output), input = max(input, excluded.input),
        cache_create = max(cache_create, excluded.cache_create), cache_read = max(cache_read, excluded.cache_read)`);
      const off = this.db.db.prepare('INSERT INTO transcript_files(path, size, mtime, offset) VALUES(?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET size = excluded.size, mtime = excluded.mtime, offset = excluded.offset');
      worker.on('message', (msg) => {
        if (msg.type === 'batch') {
          this.db.tx(() => { for (const r of msg.rows) { upsert.run(...r); added++; } for (const o of msg.offsets) off.run(...o); });
        } else if (msg.type === 'done') files = msg.files;
      });
      const finish = (error) => { this.scanning = null; this.lastScan = { at: nowIso(), added, files, error: error || null }; resolve(this.lastScan); };
      worker.on('error', (e) => finish(String(e.message || e)));
      worker.on('exit', () => { if (this.scanning) finish(); });
    });
    return this.scanning;
  }

  // ---- Uso oficial da conta ----
  // Mesmo pedido que o painel de uso do Claude Code faz, com o login que ele já guarda neste PC.
  // O token é lido na hora, só vai para api.anthropic.com (sem seguir redirecionamento) e nunca é gravado.
  refreshAccount() {
    if (this.accountPending) return this.accountPending;
    this.accountPending = this.fetchAccount().finally(() => { this.accountPending = null; });
    return this.accountPending;
  }

  async fetchAccount() {
    if (!this.settings.get('usage.accountOfficial')) { this.account = null; this.accountError = null; return null; }
    let token;
    try {
      const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
      const o = JSON.parse(fs.readFileSync(path.join(dir, '.credentials.json'), 'utf8')).claudeAiOauth || {};
      if (!o.accessToken || (o.expiresAt && o.expiresAt < Date.now())) { this.accountError = 'login'; return this.account; }
      token = o.accessToken;
    } catch { this.accountError = 'login'; return this.account; }
    try {
      const r = await fetch(ACCOUNT_URL, { headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!r.ok) { this.accountError = r.status === 401 || r.status === 403 ? 'login' : `http ${r.status}`; return this.account; }
      const j = await r.json();
      this.account = { at: nowIso(), session: pickLimit(j.five_hour), week: pickLimit(j.seven_day), weekOpus: pickLimit(j.seven_day_opus), weekSonnet: pickLimit(j.seven_day_sonnet) };
      this.accountError = null;
    } catch { this.accountError = 'rede'; }
    return this.account;
  }

  accountCurrent() {
    const a = this.account;
    if (!a || Date.now() - Date.parse(a.at) > ACCOUNT_FRESH_MS) return null;
    return { at: a.at, session: stillOpen(a.session) ? a.session : null, week: stillOpen(a.week) ? a.week : null,
      weekOpus: stillOpen(a.weekOpus) ? a.weekOpus : null, weekSonnet: stillOpen(a.weekSonnet) ? a.weekSonnet : null };
  }

  // Resposta local (0 tokens) para "quanto tenho de limite?".
  limitsSummary() {
    const w = this.window();
    const a = w.account;
    const pct = (x) => `${Math.round(x * 100)}%`;
    const at = (iso, long) => new Date(iso).toLocaleString('pt-BR', long ? { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
    const line = (label, l, long) => `- **${label}:** ${pct(l.pct)} usado${l.resetsAt ? `, reinicia ${long ? at(l.resetsAt, true) : `às ${at(l.resetsAt)}`}` : ''}`;
    if (a && (a.session || a.week)) {
      const lines = [];
      if (a.session) lines.push(line('Sessão de 5 h', a.session));
      if (a.week) lines.push(line('Semana', a.week, true));
      if (a.weekOpus) lines.push(line('Semana (Opus)', a.weekOpus, true));
      if (a.weekSonnet) lines.push(line('Semana (Sonnet)', a.weekSonnet, true));
      const title = [a.session && `Sessão de 5 h: ${pct(a.session.pct)}`, a.week && `semana: ${pct(a.week.pct)}`].filter(Boolean).join(' · ');
      return { title, output: `${lines.join('\n')}\n\nOficial: lido agora da sua conta do Claude.`, plain: true };
    }
    const o = w.officialCurrent ? w.official : null;
    const why = this.accountError === 'login' ? 'o login do Claude neste PC expirou (renova na próxima tarefa)' : this.accountError ? 'sem conexão com a Anthropic agora' : 'a leitura da conta está desligada em Configurações';
    return { title: o ? `Janela de 5 h: ${o.status === 'allowed' ? 'liberada' : o.status}` : 'Limite sem dado recente', plain: true,
      output: `${o ? `- **Janela de 5 h:** ${o.status === 'allowed' ? 'liberada' : o.status}${o.resetsAt ? `, reinicia às ${at(o.resetsAt)}` : ''}\n\n` : ''}Percentual indisponível: ${why}.` };
  }

  // ---- Limites (oficial) ----
  recordRateLimit(info) {
    if (!info || typeof info !== 'object') return null;
    const resets = info.resetsAt ? new Date(Number(info.resetsAt) * 1000).toISOString() : null;
    const util = typeof info.utilization === 'number' ? info.utilization : null;
    const last = this.db.get('SELECT * FROM rate_limits ORDER BY id DESC LIMIT 1');
    const raw = JSON.stringify(info);
    if (last && last.raw === raw) { this.db.run('UPDATE rate_limits SET observed_at = ? WHERE id = ?', nowIso(), last.id); }
    else this.db.insert('INSERT INTO rate_limits(observed_at, status, limit_type, resets_at, utilization, raw) VALUES(?, ?, ?, ?, ?, ?)', nowIso(), info.status || null, info.rateLimitType || null, resets, util, raw);
    // Calibração: quando o Claude Code avisa que o limite está perto ou foi atingido, guardamos o consumo observado da janela.
    if (info.status && info.status !== 'allowed') {
      const w = this.windowObserved(resets);
      const fraction = util != null ? util : info.status === 'rejected' ? 1 : null;
      if (fraction && w.cost > 0) this.settings.set('usage.calibration', { at: nowIso(), status: info.status, type: info.rateLimitType, cost: w.cost, tokens: w.tokens, fraction });
    }
    return { status: info.status, type: info.rateLimitType, resetsAt: resets, utilization: util };
  }

  windowObserved(resetsAtIso) {
    let start;
    const resets = resetsAtIso ? Date.parse(resetsAtIso) : null;
    if (resets && resets > Date.now()) start = resets - WINDOW_MS; else start = Date.now() - WINDOW_MS;
    const rows = this.db.all('SELECT model, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr FROM usage_events WHERE ts >= ? GROUP BY model', new Date(start).toISOString());
    let cost = 0; let tokens = 0;
    for (const r of rows) {
      cost += this.economy.estimateCost(r.model, { input: r.input, output: r.output, cacheCreate: r.cc, cacheRead: r.cr });
      tokens += r.input + r.output + r.cc + r.cr;
    }
    return { start: new Date(start).toISOString(), cost, tokens, byModel: rows };
  }

  window() {
    const last = this.db.get('SELECT * FROM rate_limits ORDER BY id DESC LIMIT 1');
    const official = last ? { status: last.status, type: last.limit_type, resetsAt: last.resets_at, utilization: last.utilization, observedAt: last.observed_at, raw: safeJson(last.raw, {}) } : null;
    const resetsValid = official && official.resetsAt && Date.parse(official.resetsAt) > Date.now();
    const account = this.accountCurrent();
    const session = account && account.session;
    const observed = this.windowObserved(session ? session.resetsAt : resetsValid ? official.resetsAt : null);
    const cal = this.settings.get('usage.calibration');
    let estimate = null;
    if (session) estimate = { percent: session.pct, basis: 'oficial', at: account.at };
    else if (official && official.utilization != null && resetsValid) estimate = { percent: official.utilization, basis: 'oficial' };
    else if (cal && cal.cost > 0) estimate = { percent: Math.min(1.5, observed.cost / (cal.cost / cal.fraction)), basis: 'estimado', calibratedAt: cal.at };
    return { official, officialCurrent: !!resetsValid, observed, estimate, account, accountError: this.accountError || null };
  }

  // ---- Painel ----
  overview(days = 30) {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const daily = this.db.all(`SELECT date(ts, 'localtime') day, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr, COUNT(*) calls
      FROM usage_events WHERE ts >= ? GROUP BY day ORDER BY day`, since);
    const byModelRaw = this.db.all('SELECT model, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr, COUNT(*) calls FROM usage_events WHERE ts >= ? GROUP BY model', since);
    const byModel = byModelRaw.map((m) => ({ ...m, tokens: m.input + m.output + m.cc + m.cr, cost: this.economy.estimateCost(m.model, { input: m.input, output: m.output, cacheCreate: m.cc, cacheRead: m.cr }) }))
      .sort((a, b) => b.cost - a.cost);
    const list = this.projects.list();
    const byPathRaw = this.db.all('SELECT project_path, model, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr FROM usage_events WHERE ts >= ? GROUP BY project_path, model', since);
    const byProject = new Map();
    for (const r of byPathRaw) {
      const p = this.projects.matchPath(r.project_path, list);
      const key = p ? `p${p.id}` : r.project_path || '?';
      const name = p ? p.name : r.project_path ? path.basename(r.project_path) : 'Desconhecido';
      const cur = byProject.get(key) || { key, name, registered: !!p, path: p ? p.path : r.project_path, tokens: 0, cost: 0, output: 0 };
      cur.tokens += r.input + r.output + r.cc + r.cr; cur.output += r.output;
      cur.cost += this.economy.estimateCost(r.model, { input: r.input, output: r.output, cacheCreate: r.cc, cacheRead: r.cr });
      byProject.set(key, cur);
    }
    const sessions = this.db.all(`SELECT session_id, MIN(ts) first, MAX(ts) last, project_path, GROUP_CONCAT(DISTINCT model) models,
      SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr, COUNT(*) calls FROM usage_events WHERE ts >= ? AND session_id IS NOT NULL
      GROUP BY session_id ORDER BY (SUM(output) * 5 + SUM(input) + SUM(cache_create) * 1.25 + SUM(cache_read) * 0.1) DESC LIMIT 12`, since)
      .map((s) => { const p = this.projects.matchPath(s.project_path, list); return { ...s, project: p ? p.name : s.project_path ? path.basename(s.project_path) : '—', tokens: s.input + s.output + s.cc + s.cr }; });
    const topRuns = this.db.all(`SELECT r.id, r.prompt, r.model_used, r.cost_usd, r.input_tokens + r.output_tokens + r.cache_create_tokens + r.cache_read_tokens tokens,
      r.started_at, r.duration_ms, p.name project FROM runs r LEFT JOIN projects p ON p.id = r.project_id WHERE r.started_at >= ? AND r.cost_usd IS NOT NULL ORDER BY r.cost_usd DESC LIMIT 10`, since);

    const period = (fromMs, toMs) => {
      const rows = this.db.all('SELECT model, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr, COUNT(*) calls FROM usage_events WHERE ts >= ? AND ts < ? GROUP BY model',
        new Date(fromMs).toISOString(), new Date(toMs).toISOString());
      return rows.reduce((acc, r) => ({ tokens: acc.tokens + r.input + r.output + r.cc + r.cr, output: acc.output + r.output, calls: acc.calls + r.calls,
        cost: acc.cost + this.economy.estimateCost(r.model, { input: r.input, output: r.output, cacheCreate: r.cc, cacheRead: r.cr }) }), { tokens: 0, output: 0, calls: 0, cost: 0 });
    };
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const d0 = startOfDay.getTime(); const day = 86400000;
    const dow = (startOfDay.getDay() + 6) % 7; const w0 = d0 - dow * day;
    const compare = {
      today: period(d0, Date.now() + 1), yesterday: period(d0 - day, d0),
      week: period(w0, Date.now() + 1), lastWeek: period(w0 - 7 * day, w0),
      month: period(Date.now() - 30 * day, Date.now() + 1), lastMonth: period(Date.now() - 60 * day, Date.now() - 30 * day),
    };
    const app = this.db.get(`SELECT COUNT(*) runs, COALESCE(SUM(cost_usd),0) cost, COALESCE(SUM(input_tokens + output_tokens + cache_create_tokens + cache_read_tokens),0) tokens FROM runs WHERE started_at >= ? AND status != 'running'`, since);
    const hasData = this.db.get('SELECT COUNT(*) n FROM usage_events').n > 0;
    return { days, daily, byModel, byProject: [...byProject.values()].sort((a, b) => b.cost - a.cost).slice(0, 12), sessions, topRuns, compare, app, hasData,
      lastScan: this.lastScan, window: this.window(), calibration: this.settings.get('usage.calibration'), prices: this.settings.get('economy.learnedPrices') || {} };
  }

  todayTokens() {
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const r = this.db.get('SELECT COALESCE(SUM(input + output + cache_create + cache_read), 0) t FROM usage_events WHERE ts >= ?', startOfDay.toISOString());
    return r.t;
  }

  todayCost() {
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const rows = this.db.all('SELECT model, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr FROM usage_events WHERE ts >= ? GROUP BY model', startOfDay.toISOString());
    return rows.reduce((n, r) => n + this.economy.estimateCost(r.model, { input: r.input, output: r.output, cacheCreate: r.cc, cacheRead: r.cr }), 0);
  }
}

module.exports = { Usage, WINDOW_MS };
