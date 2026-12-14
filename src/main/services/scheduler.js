'use strict';
// Agendador local: roda enquanto o CLAUDIO está aberto (inclusive minimizado na bandeja).
// Horários perdidos com o app fechado ou o PC desligado são registrados e avisados — nunca executados em silêncio.

const { nowIso } = require('../util');

const RECURRENCES = ['once', 'daily', 'weekdays', 'weekly', 'monthly', 'interval'];
const ACTIONS = ['claude', 'relatorio_dia', 'relatorio_semana'];
const GRACE_MS = 5 * 60 * 1000;

function atTime(base, hhmm) {
  const [h, m] = String(hhmm || '08:00').split(':').map((n) => parseInt(n, 10) || 0);
  const d = new Date(base); d.setHours(h, m, 0, 0); return d;
}

// Próxima execução estritamente depois de `fromMs`.
function computeNext(s, fromMs) {
  const from = new Date(fromMs);
  const days = Array.isArray(s.days) ? s.days : [];
  switch (s.recurrence) {
    case 'once': {
      if (!s.date) return null;
      const d = atTime(new Date(`${s.date}T00:00:00`), s.time);
      return d.getTime() > fromMs ? d : null;
    }
    case 'interval': {
      const step = Math.max(5, Number(s.interval_min) || 60) * 60000;
      const anchor = s.last_run_at ? Date.parse(s.last_run_at) : Date.parse(s.created_at || nowIso());
      let next = anchor + step;
      if (next <= fromMs) next = fromMs + step - ((fromMs - anchor) % step);
      return new Date(next);
    }
    case 'monthly': {
      const dom = Math.min(28, Math.max(1, Number(days[0]) || 1));
      for (let i = 0; i < 3; i++) {
        const d = atTime(new Date(from.getFullYear(), from.getMonth() + i, dom), s.time);
        if (d.getTime() > fromMs) return d;
      }
      return null;
    }
    default: {
      for (let i = 0; i < 8; i++) {
        const d = atTime(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i), s.time);
        if (d.getTime() <= fromMs) continue;
        const wd = d.getDay();
        if (s.recurrence === 'daily') return d;
        if (s.recurrence === 'weekdays' && wd >= 1 && wd <= 5) return d;
        if (s.recurrence === 'weekly' && days.includes(wd)) return d;
      }
      return null;
    }
  }
}

const fmt = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

class Scheduler {
  constructor({ db, runner, notify, usage, economy, projects, emit }) {
    Object.assign(this, { db, runner, notify, usage, economy, projects, emit });
    this.timer = null; this.lastTick = Date.now(); this.pending = new Map(); // runId -> scheduleRunId
    runner.on('finished', (r) => this.onRunFinished(r));
  }

  hydrate(s) { return s && { ...s, days: JSON.parse(s.days || '[]') }; }

  list() {
    return this.db.all(`SELECT s.*, p.name project_name,
      (SELECT status FROM schedule_runs r WHERE r.schedule_id = s.id ORDER BY r.id DESC LIMIT 1) last_status
      FROM schedules s LEFT JOIN projects p ON p.id = s.project_id ORDER BY s.enabled DESC, s.next_run_at`).map((s) => this.hydrate(s));
  }

  get(id) { return this.hydrate(this.db.get('SELECT * FROM schedules WHERE id = ?', id)); }

  save(data) {
    const recurrence = RECURRENCES.includes(data.recurrence) ? data.recurrence : 'once';
    const action = ACTIONS.includes(data.action) ? data.action : 'claude';
    const name = String(data.name || '').trim().slice(0, 120);
    if (!name) throw new Error('Dê um nome ao agendamento.');
    if (action === 'claude') {
      if (!data.project_id) throw new Error('Escolha o projeto.');
      if (!String(data.prompt || '').trim()) throw new Error('Escreva a mensagem que será enviada ao Claude.');
    }
    if (!/^\d{2}:\d{2}$/.test(String(data.time || ''))) throw new Error('Informe o horário no formato HH:MM.');
    if (recurrence === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(String(data.date || ''))) throw new Error('Informe a data.');
    if (recurrence === 'weekly' && !(data.days || []).length) throw new Error('Escolha ao menos um dia da semana.');
    const row = {
      name, project_id: data.project_id || null, action, prompt: String(data.prompt || '').slice(0, 8000), recurrence,
      time: data.time, days: JSON.stringify((data.days || []).map(Number).filter((n) => n >= 0 && n <= 31)), date: data.date || null,
      interval_min: recurrence === 'interval' ? Math.max(5, Number(data.interval_min) || 60) : null,
      model: data.model || 'auto', allow_edits: data.allow_edits ? 1 : 0, catch_up: data.catch_up === 'executar' ? 'executar' : 'avisar', enabled: data.enabled === false ? 0 : 1,
    };
    const now = nowIso();
    let id = data.id;
    if (id) {
      this.db.run(`UPDATE schedules SET name=?, project_id=?, action=?, prompt=?, recurrence=?, time=?, days=?, date=?, interval_min=?, model=?, allow_edits=?, catch_up=?, enabled=?, updated_at=? WHERE id=?`,
        row.name, row.project_id, row.action, row.prompt, row.recurrence, row.time, row.days, row.date, row.interval_min, row.model, row.allow_edits, row.catch_up, row.enabled, now, id);
    } else {
      id = this.db.insert(`INSERT INTO schedules(name, project_id, action, prompt, recurrence, time, days, date, interval_min, model, allow_edits, catch_up, enabled, created_at, updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, row.name, row.project_id, row.action, row.prompt, row.recurrence, row.time, row.days, row.date, row.interval_min, row.model, row.allow_edits, row.catch_up, row.enabled, now, now);
    }
    const s = this.get(id);
    const next = computeNext(s, Date.now());
    this.db.run('UPDATE schedules SET next_run_at = ? WHERE id = ?', next ? next.toISOString() : null, id);
    return this.get(id);
  }

  toggle(id, enabled) {
    const s = this.get(id);
    if (!s) throw new Error('Agendamento não encontrado');
    const next = enabled ? computeNext(s, Date.now()) : null;
    this.db.run('UPDATE schedules SET enabled = ?, next_run_at = ?, updated_at = ? WHERE id = ?', enabled ? 1 : 0, next ? next.toISOString() : null, nowIso(), id);
    return this.get(id);
  }

  remove(id) { this.db.run('DELETE FROM schedules WHERE id = ?', id); }

  runs(scheduleId, limit = 50) {
    return scheduleId
      ? this.db.all('SELECT * FROM schedule_runs WHERE schedule_id = ? ORDER BY id DESC LIMIT ?', scheduleId, limit)
      : this.db.all('SELECT r.*, s.name FROM schedule_runs r JOIN schedules s ON s.id = r.schedule_id ORDER BY r.id DESC LIMIT ?', limit);
  }

  start() {
    this.checkMissed('startup');
    this.timer = setInterval(() => this.tick(), 30000);
    setTimeout(() => this.tick(), 3000);
  }

  stop() { clearInterval(this.timer); this.timer = null; }

  // Horários que passaram sem o app aberto (ou com o PC dormindo).
  checkMissed(reason) {
    const now = Date.now();
    for (const s of this.list()) {
      if (!s.enabled || !s.next_run_at) continue;
      const due = Date.parse(s.next_run_at);
      if (now - due <= GRACE_MS) continue;
      const why = reason === 'startup' ? 'o CLAUDIO estava fechado ou o computador desligado' : 'o computador estava suspenso';
      if (s.catch_up === 'executar') {
        this.execute(s, s.next_run_at, `Atrasada: ${why} em ${fmt(s.next_run_at)}. Executada ao voltar, como configurado.`);
      } else {
        this.db.insert('INSERT INTO schedule_runs(schedule_id, planned_at, status, detail) VALUES(?, ?, ?, ?)', s.id, s.next_run_at, 'perdida', `Não executada: ${why} em ${fmt(s.next_run_at)}.`);
        this.notify.add('agendamento', { level: 'warn', title: `Agendamento perdido: ${s.name}`, body: `Não pôde rodar em ${fmt(s.next_run_at)} porque ${why}.`, link: { view: 'agendador' } });
      }
      this.advance(s, now);
    }
    this.emit('schedules-updated');
  }

  advance(s, fromMs) {
    const next = computeNext({ ...s, last_run_at: new Date(fromMs).toISOString() }, fromMs);
    const enabled = next ? 1 : s.recurrence === 'once' ? 0 : 1;
    this.db.run('UPDATE schedules SET next_run_at = ?, enabled = ? WHERE id = ?', next ? next.toISOString() : null, enabled, s.id);
  }

  tick() {
    const now = Date.now();
    const gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 3 * 60 * 1000) { this.checkMissed('sleep'); return; }
    for (const s of this.list()) {
      if (!s.enabled || !s.next_run_at || Date.parse(s.next_run_at) > now) continue;
      this.execute(s, s.next_run_at);
      this.advance(s, now);
    }
  }

  runNow(id) {
    const s = this.get(id);
    if (!s) throw new Error('Agendamento não encontrado');
    return this.execute(s, nowIso(), 'Executado manualmente.');
  }

  async execute(s, plannedIso, note = '') {
    const srId = this.db.insert('INSERT INTO schedule_runs(schedule_id, planned_at, started_at, status, detail) VALUES(?, ?, ?, ?, ?)', s.id, plannedIso, nowIso(), 'executando', note);
    this.db.run('UPDATE schedules SET last_run_at = ? WHERE id = ?', nowIso(), s.id);
    this.emit('schedules-updated');
    try {
      if (s.action === 'claude') {
        const project = this.projects.get(s.project_id);
        if (!project) throw new Error('O projeto deste agendamento foi removido.');
        // Agendamento nunca recebe terminal: no máximo lê e edita arquivos do projeto, se você liberou.
        const options = { model: s.model, toolsProfile: s.allow_edits ? 'edicao' : 'leitura', permissionMode: s.allow_edits ? 'acceptEdits' : 'default', skillMode: 'none' };
        const conv = this.runner.createConversation(project.id, `[Agendado] ${s.name} — ${fmt(nowIso())}`, 'agendada');
        const { runId, conversationId } = await this.runner.start({ projectId: project.id, conversationId: conv.id, prompt: s.prompt, options, scheduleId: s.id, kind: 'agendada' });
        this.db.run('UPDATE schedule_runs SET run_id = ?, conversation_id = ? WHERE id = ?', runId, conversationId, srId);
        this.pending.set(runId, srId);
      } else {
        const days = s.action === 'relatorio_semana' ? 7 : 1;
        const md = this.report(days);
        this.db.run('UPDATE schedule_runs SET status = ?, finished_at = ?, detail = ? WHERE id = ?', 'sucesso', nowIso(), md, srId);
        this.notify.add('agendamento', { level: 'success', title: `${s.name} pronto`, body: `Relatório local (sem IA) dos últimos ${days === 1 ? 'dia' : '7 dias'}.`, link: { view: 'agendador', scheduleRunId: srId } });
        this.emit('schedules-updated');
      }
    } catch (e) {
      this.db.run('UPDATE schedule_runs SET status = ?, finished_at = ?, detail = ? WHERE id = ?', 'erro', nowIso(), String(e.message || e).slice(0, 1000), srId);
      this.notify.add('agendamento', { level: 'error', title: `Agendamento falhou: ${s.name}`, body: String(e.message || e).slice(0, 240), link: { view: 'agendador' } });
      this.emit('schedules-updated');
    }
    return srId;
  }

  onRunFinished({ runId, status, text, error }) {
    const srId = this.pending.get(runId);
    if (!srId) return;
    this.pending.delete(runId);
    const map = { success: 'sucesso', error: 'erro', cancelled: 'cancelada', waiting_permission: 'bloqueada', waiting_answer: 'bloqueada' };
    const detail = status === 'waiting_permission' ? 'O Claude precisou de uma permissão que o agendamento não concede. Abra a conversa para autorizar.'
      : status === 'waiting_answer' ? 'O Claude fez perguntas antes de continuar. Abra a conversa para responder.' : (error || text || '').slice(0, 4000);
    this.db.run('UPDATE schedule_runs SET status = ?, finished_at = ?, detail = ? WHERE id = ?', map[status] || status, nowIso(), detail, srId);
    this.emit('schedules-updated');
  }

  // Relatório local (sem chamada ao Claude).
  report(days) {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const runs = this.db.all('SELECT r.status, r.cost_usd, r.input_tokens + r.output_tokens + r.cache_create_tokens + r.cache_read_tokens t, p.name FROM runs r LEFT JOIN projects p ON p.id = r.project_id WHERE r.started_at >= ?', since);
    const eco = this.economy.summary(days);
    const lines = [`# Relatório de ${days === 1 ? 'hoje' : 'últimos 7 dias'} — ${new Date().toLocaleDateString('pt-BR')}`, ''];
    lines.push(`- Uso observado no Claude Code: **${eco.observed.tokens.toLocaleString('pt-BR')} tokens** em ${eco.observed.calls} chamadas (transcripts locais).`);
    lines.push(`- Equivalente em API (estimado, não é cobrança): US$ ${eco.observed.cost.toFixed(2)}.`);
    lines.push(`- Tarefas pelo CLAUDIO: ${runs.length} (${runs.filter((r) => r.status === 'success').length} concluídas, ${runs.filter((r) => r.status === 'error').length} com erro).`);
    const byProject = {};
    for (const r of runs) byProject[r.name || '—'] = (byProject[r.name || '—'] || 0) + (r.t || 0);
    const top = Object.entries(byProject).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (top.length) { lines.push('', '## Projetos com mais consumo (tarefas do CLAUDIO)'); for (const [n, t] of top) lines.push(`- ${n}: ${t.toLocaleString('pt-BR')} tokens`); }
    if (eco.waste.length) { lines.push('', '## Desperdícios detectados'); for (const w of eco.waste.slice(0, 5)) lines.push(`- ${w.label}: ${w.n}× (~${Math.round(w.tokens || 0).toLocaleString('pt-BR')} tokens, estimado)`); }
    if (eco.savings.length) { lines.push('', '## Economias registradas'); for (const s of eco.savings.slice(0, 5)) lines.push(`- ${s.label}: US$ ${(s.cost || 0).toFixed(3)} (${s.basis})`); }
    return lines.join('\n');
  }
}

module.exports = { Scheduler, computeNext, RECURRENCES };
