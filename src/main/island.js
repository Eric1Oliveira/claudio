'use strict';
// Ilha: janela pequena, sem moldura e sempre visível no topo da tela, com o estado do CLAUDIO e atalhos.
// A janela tem tamanho fixo e transparente; a ilha cresce e encolhe só em CSS, sem redimensionar janela (o que
// piscaria no Windows). Fora da ilha, os cliques atravessam para o que está atrás.

const path = require('path');
const { app, BrowserWindow, screen } = require('electron');
const { safeJson } = require('./util');

const W = 440; const H = 520; const TOP = 6;
const SNAP = 90; // soltar perto do centro devolve a ilha ao lugar
const ASK_MAX_AGE = 24 * 3600 * 1000;

class Island {
  constructor({ db, settings, projects, runner, usage, pet, isFront }) {
    Object.assign(this, { db, settings, projects, runner, usage, pet, isFront });
    this.win = null; this.timer = null; this.lastSent = ''; this.dragFrom = null;
  }

  // Liga ou desliga conforme a configuração.
  apply() { if (this.settings.get('island.enabled')) this.show(); else this.close(); }

  show() {
    if (this.win && !this.win.isDestroyed()) { this.win.showInactive(); return; }
    const win = new BrowserWindow({
      ...this.bounds(), show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false, roundedCorners: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
      focusable: false, // nunca rouba o foco do que você está fazendo
      title: 'Ilha do CLAUDIO',
      webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: false, devTools: !app.isPackaged },
    });
    this.win = win;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true);
    this.setInteractive(false);
    win.loadURL('app://claudio/island.html');
    win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.showInactive(); this.lastSent = ''; this.push(); } });
    win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.reload(); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    if (!this.onDisplay) {
      this.onDisplay = () => this.place();
      for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, this.onDisplay);
    }
  }

  close() { if (this.win && !this.win.isDestroyed()) this.win.destroy(); this.win = null; }

  // ---------- posição ----------
  home() { const a = screen.getPrimaryDisplay().workArea; return { x: Math.round(a.x + (a.width - W) / 2), y: a.y + TOP }; }

  bounds() {
    const pos = this.settings.get('island.position');
    if (!pos) return { ...this.home(), width: W, height: H };
    const a = screen.getDisplayNearestPoint({ x: pos.x + W / 2, y: pos.y }).workArea;
    return { x: Math.round(Math.min(Math.max(pos.x, a.x), a.x + a.width - W)), y: Math.round(Math.min(Math.max(pos.y, a.y + TOP), a.y + a.height - H)), width: W, height: H };
  }

  place() { if (this.win && !this.win.isDestroyed()) this.win.setBounds(this.bounds()); }

  drag(phase, dx, dy) {
    if (!this.win || this.win.isDestroyed()) return;
    if (phase === 'start') { const b = this.win.getBounds(); this.dragFrom = { x: b.x, y: b.y }; return; }
    if (!this.dragFrom) return;
    const pos = { x: this.dragFrom.x + dx, y: this.dragFrom.y + dy };
    if (phase === 'move') { this.win.setBounds({ x: Math.round(pos.x), y: Math.round(pos.y), width: W, height: H }); return; }
    this.dragFrom = null;
    const home = this.home();
    const back = Math.abs(pos.x - home.x) < SNAP && Math.abs(pos.y - home.y) < SNAP;
    this.settings.set('island.position', back ? null : pos);
    if (!back) { const b = this.bounds(); this.settings.set('island.position', { x: b.x, y: b.y }); }
    this.place(); this.push();
  }

  center() { this.settings.set('island.position', null); this.place(); this.push(); }

  // Só a ilha recebe o mouse; `forward` mantém a janela sabendo onde o ponteiro está, para ela reagir ao passar por cima.
  setInteractive(on) { if (this.win && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(!on, on ? undefined : { forward: true }); }

  // ---------- estado ----------
  state() {
    const p = this.projects.active();
    const name = (id) => (this.db.get('SELECT name FROM projects WHERE id = ?', id) || {}).name || '';
    const title = (id) => (this.db.get('SELECT title FROM conversations WHERE id = ?', id) || {}).title || '';
    const active = this.runner.activeList();
    const r = active[active.length - 1];
    return {
      project: p ? { id: p.id, name: p.name } : null,
      projects: this.db.all('SELECT id, name FROM projects ORDER BY COALESCE(last_opened_at, created_at) DESC LIMIT 7'),
      run: r ? { runId: r.runId, conversationId: r.conversationId, project: name(r.projectId), title: title(r.conversationId), phase: r.phase, detail: r.detail, startedAt: r.startedAt, count: active.length } : null,
      ask: this.waiting(new Set(active.map((x) => x.conversationId))),
      last: p ? this.db.get(`SELECT c.id, c.title, c.updated_at at, (SELECT status FROM runs r WHERE r.conversation_id = c.id ORDER BY r.id DESC LIMIT 1) status
        FROM conversations c WHERE c.project_id = ? AND c.archived = 0 AND c.kind != 'agendada' ORDER BY c.updated_at DESC, c.id DESC LIMIT 1`, p.id) || null : null,
      usage: this.usageNow(),
      economy: !!(p && p.profile_id && p.profile_id === this.projects.ecoProfileId()),
      hover: !!this.settings.get('island.hover'),
      reduceMotion: !!this.settings.get('ui.reduceMotion'),
      moved: !!this.settings.get('island.position'),
      pet: this.pet.state(), mascot: this.look(),
      front: this.isFront(), // com o app em primeiro plano, o robô está lá, não aqui
    };
  }

  // Preferências do robô (as chaves "mascot.*"), para ele se vestir igual nas duas janelas.
  look() { return Object.fromEntries(Object.entries(this.settings.all()).filter(([k]) => k.startsWith('mascot.'))); }

  // Conversa mais recente parada à espera de você (pergunta ou autorização).
  waiting(running) {
    const rows = this.db.all(`SELECT c.id, c.title, r.status, r.denials, (SELECT meta FROM messages m WHERE m.run_id = r.id AND m.role = 'assistant' ORDER BY m.id DESC LIMIT 1) meta
      FROM conversations c JOIN runs r ON r.id = (SELECT MAX(id) FROM runs WHERE conversation_id = c.id)
      WHERE c.archived = 0 AND r.status IN ('waiting_answer', 'waiting_permission') AND r.finished_at > ? ORDER BY r.id DESC LIMIT 5`, new Date(Date.now() - ASK_MAX_AGE).toISOString());
    const c = rows.find((x) => !running.has(x.id));
    if (!c) return null;
    const questions = safeJson(c.meta, {}).questions || [];
    return { conversationId: c.id, title: c.title, kind: c.status === 'waiting_answer' ? 'pergunta' : 'permissao', count: questions.length, text: questions[0] ? questions[0].title : '' };
  }

  usageNow() {
    const a = this.usage.accountCurrent();
    if (!a || (!a.session && !a.week)) return null;
    const pick = (l) => (l ? { pct: Math.max(0, Math.min(1, l.pct)), resetsAt: l.resetsAt } : null);
    return { session: pick(a.session), week: pick(a.week) };
  }

  // Junta mudanças próximas e só envia quando algo mudou de fato.
  push() {
    if (!this.win || this.win.isDestroyed() || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.win || this.win.isDestroyed() || !this.db.db) return;
      const state = this.state(); const json = JSON.stringify(state);
      if (json === this.lastSent) return;
      this.lastSent = json;
      this.send('island', state);
    }, 60);
  }

  send(topic, payload) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('claudio:event', { topic, payload }); }
  flash(payload) { this.send('flash', payload); }
}

module.exports = { Island };
