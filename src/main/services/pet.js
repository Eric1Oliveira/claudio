'use strict';
// Vida do robô: nível, dias seguidos, cronômetro de foco e lembretes. Mora no processo principal para valer nas
// duas janelas (app e ilha) e continuar com o app na bandeja. Tudo local, sem IA.

const { nowIso, safeJson, clampStr } = require('../util');

const XP = { tarefa: 10, foco: 15, dia: 5, carinho: 1, lanche: 2, jogo: 3, danca: 1 };
const DAILY = { carinho: 10, lanche: 3, jogo: 5, danca: 5 }; // cuidar dele conta, mas não vira tarefa
const MAX_LEVEL = 30; const MAX_REMINDERS = 20; const MAX_TIMER = 30000;
const xpFor = (level) => 20 * level * (level - 1); // nível 2 = 40, 3 = 120, 5 = 400, 10 = 1800
const levelOf = (xp) => { let n = 1; while (n < MAX_LEVEL && xp >= xpFor(n + 1)) n++; return n; };
const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

class Pet {
  constructor({ db, settings, notify, usage }) {
    Object.assign(this, { db, settings, notify, usage });
    this.timer = null; this.onEvent = () => {};
    this.s = { xp: null, streak: 0, lastDay: null, tasks: 0, focusDone: 0, best: 0, daily: { day: null }, focus: null, reminders: [], nextId: 1, ...settings.get('pet.state') };
    if (this.s.xp == null) { // quem já usava o CLAUDIO não começa do zero
      this.s.tasks = db.get("SELECT COUNT(*) n FROM runs WHERE status = 'success'").n;
      this.s.xp = Math.min(600, this.s.tasks * XP.tarefa);
      this.save();
    }
  }

  start() { this.schedule(); }
  stop() { clearTimeout(this.timer); this.timer = null; }
  save() { this.settings.set('pet.state', this.s); }
  send(type, data = {}) { this.onEvent({ type, ...data, state: this.state() }); }

  state() {
    const { xp, streak, tasks, focusDone, best, focus, reminders } = this.s; const level = levelOf(xp);
    const account = this.usage.accountCurrent(); const used = account && account.session ? account.session.pct : null;
    return { xp, level, levelFrom: xpFor(level), levelTo: level < MAX_LEVEL ? xpFor(level + 1) : null, streak, tasks, focusDone, best, focus, reminders,
      energy: used == null ? null : Math.max(0, Math.min(1, 1 - used)) }; // bateria do robô = o que resta do limite de 5 h
  }

  // ---------- carinho e experiência ----------
  gain(kind) {
    const today = dayOf();
    if (this.s.daily.day !== today) this.s.daily = { day: today };
    const cap = DAILY[kind]; const used = this.s.daily[kind] || 0;
    if (!XP[kind] || (cap && used >= cap)) return 0;
    this.s.daily[kind] = used + 1;
    const before = levelOf(this.s.xp); this.s.xp += XP[kind]; const after = levelOf(this.s.xp);
    this.save();
    this.send(after > before ? 'level' : 'state', after > before ? { level: after } : {});
    return XP[kind];
  }

  act(kind, { score } = {}) {
    if (!DAILY[kind]) throw new Error('Ação desconhecida.');
    let record = false;
    if (kind === 'jogo' && Number.isFinite(score) && score > this.s.best) { this.s.best = Math.min(9999, Math.floor(score)); record = true; this.save(); }
    return { gained: this.gain(kind), record, state: this.state() };
  }

  onRun({ status, scheduleId }) {
    if (status !== 'success' || scheduleId) return;
    this.s.tasks++; this.gain('tarefa');
  }

  // Primeiro oi do dia: só uma das janelas recebe `first`.
  hello() {
    const today = dayOf(); const first = this.s.lastDay !== today;
    if (first) {
      const y = new Date(); y.setDate(y.getDate() - 1);
      this.s.streak = this.s.lastDay === dayOf(y) ? this.s.streak + 1 : 1; this.s.lastDay = today;
      this.save(); this.gain('dia');
    }
    return { first, state: this.state() };
  }

  // ---------- foco ----------
  focusStart(minutes) {
    const m = Math.max(1, Math.min(180, Math.round(Number(minutes) || 25)));
    this.s.focus = { minutes: m, startedAt: nowIso(), endsAt: new Date(Date.now() + m * 60000).toISOString() };
    this.save(); this.schedule(); this.send('focus');
    return this.state();
  }
  focusStop() { this.s.focus = null; this.save(); this.schedule(); this.send('focus'); return this.state(); }

  // ---------- lembretes ----------
  remind(text, at) {
    const t = clampStr(String(text || '').trim(), 200); const when = new Date(at);
    if (!t) throw new Error('Escreva do que lembrar.');
    if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) throw new Error('Escolha um horário que ainda não passou.');
    if (this.s.reminders.length >= MAX_REMINDERS) throw new Error(`São no máximo ${MAX_REMINDERS} lembretes ao mesmo tempo.`);
    this.s.reminders = [...this.s.reminders, { id: this.s.nextId++, text: t, at: when.toISOString() }].sort((a, b) => a.at.localeCompare(b.at));
    this.save(); this.schedule(); this.send('state');
    return this.state();
  }
  forget(id) { this.s.reminders = this.s.reminders.filter((r) => r.id !== id); this.save(); this.schedule(); this.send('state'); return this.state(); }

  // Acorda no próximo compromisso, conferindo no máximo a cada 30 s: assim um PC que dormiu não perde o horário.
  schedule() {
    this.stop();
    const next = [this.s.focus && this.s.focus.endsAt, ...this.s.reminders.map((r) => r.at)].filter(Boolean).map(Date.parse).sort((a, b) => a - b)[0];
    if (next) this.timer = setTimeout(() => this.tick(), Math.max(0, Math.min(MAX_TIMER, next - Date.now())));
  }

  tick(now = Date.now()) {
    const f = this.s.focus;
    if (f && Date.parse(f.endsAt) <= now) {
      this.s.focus = null; this.s.focusDone++; this.save();
      this.notify.add('robo', { title: 'Foco concluído', body: `${f.minutes} min de foco. Levante, beba água e volte em 5 minutos.`, level: 'success', link: { view: 'robo' } });
      this.send('focus-end', { minutes: f.minutes }); this.gain('foco');
    }
    const due = this.s.reminders.filter((r) => Date.parse(r.at) <= now);
    if (due.length) {
      this.s.reminders = this.s.reminders.filter((r) => !due.includes(r)); this.save();
      for (const r of due) {
        const late = now - Date.parse(r.at) > 5 * 60000;
        this.notify.add('robo', { title: late ? 'Lembrete (atrasado)' : 'Lembrete', body: r.text, level: 'info', link: { view: 'robo' } });
        this.send('reminder', { text: r.text });
      }
    }
    this.schedule();
  }

  // Resumo do dia, direto do banco (0 tokens).
  report() {
    const from = new Date(); from.setHours(0, 0, 0, 0);
    const rows = this.db.all("SELECT status, files_edited, input_tokens + cache_create_tokens + cache_read_tokens ctx, cache_read_tokens hit FROM runs WHERE started_at >= ?", from.toISOString());
    const done = rows.filter((r) => r.status === 'success').length; const ctx = rows.reduce((n, r) => n + (r.ctx || 0), 0);
    return { total: rows.length, done, errors: rows.filter((r) => r.status === 'error').length, files: new Set(rows.flatMap((r) => safeJson(r.files_edited, []))).size,
      reused: ctx ? rows.reduce((n, r) => n + (r.hit || 0), 0) / ctx : null };
  }
}

module.exports = { Pet, levelOf, xpFor };
