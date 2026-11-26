'use strict';
// Atualização automática do app via GitHub Releases (electron-updater).
// Só funciona na versão instalada (empacotada); em desenvolvimento fica inativo.
// Não baixa sozinho: só verifica e avisa; o download e a instalação partem de um clique.

const EventEmitter = require('events');

class Updater extends EventEmitter {
  constructor({ app, settings }) {
    super();
    this.app = app;
    this.settings = settings;
    this.supported = app.isPackaged;
    this.autoUpdater = null;
    this.state = {
      status: 'idle', // idle | checking | available | not-available | downloading | downloaded | error | not-configured
      currentVersion: app.getVersion(),
      version: null,
      notes: null,
      progress: 0,
      error: null,
      checkedAt: null,
      repo: null,
      supported: this.supported,
    };
    if (this.supported) this._init();
  }

  _init() {
    try {
      this.autoUpdater = require('electron-updater').autoUpdater;
    } catch {
      this.supported = false;
      this.state.supported = false;
      this.state.status = 'error';
      this.state.error = 'Componente de atualização ausente nesta instalação.';
      return;
    }
    const au = this.autoUpdater;
    au.autoDownload = false;            // só baixa quando o usuário clica
    au.autoInstallOnAppQuit = true;     // se já baixou, aplica ao fechar
    au.allowDowngrade = false;
    au.logger = null;
    this.applyFeed();
    au.on('checking-for-update', () => this._set({ status: 'checking', error: null }));
    au.on('update-available', (info) => { this._set({ status: 'available', version: info.version, notes: notesText(info.releaseNotes), checkedAt: new Date().toISOString() }); this.emit('available', info); });
    au.on('update-not-available', () => this._set({ status: 'not-available', version: null, notes: null, checkedAt: new Date().toISOString() }));
    au.on('download-progress', (p) => this._set({ status: 'downloading', progress: Math.max(0, Math.min(100, Math.round(p.percent || 0))) }));
    au.on('update-downloaded', (info) => { this._set({ status: 'downloaded', version: info.version, progress: 100 }); this.emit('downloaded', info); });
    au.on('error', (err) => this._set({ status: 'error', error: friendly(err) }));
  }

  _configured() {
    const owner = String(this.settings.get('update.repoOwner') || '').trim();
    const repo = String(this.settings.get('update.repoName') || '').trim();
    return owner && repo ? { owner, repo } : null;
  }

  applyFeed() {
    if (!this.autoUpdater) return;
    const cfg = this._configured();
    if (!cfg) { this.state.repo = null; return; }
    const token = String(this.settings.get('update.repoToken') || '').trim();
    const feed = { provider: 'github', owner: cfg.owner, repo: cfg.repo };
    if (token) { feed.token = token; feed.private = true; } // repositório privado precisa de token para baixar
    try { this.autoUpdater.setFeedURL(feed); this.state.repo = `${cfg.owner}/${cfg.repo}`; }
    catch { /* mantém o feed embutido (app-update.yml) */ }
  }

  _set(patch) { Object.assign(this.state, patch); this.emit('state', this.snapshot()); }
  snapshot() { return { ...this.state }; }

  async check() {
    if (!this.supported) return { ...this.snapshot(), message: 'As atualizações automáticas só funcionam na versão instalada do CLAUDIO.' };
    if (!this._configured()) { this._set({ status: 'not-configured' }); return { ...this.snapshot(), message: 'Configure o repositório de atualizações em Configurações › Atualizações.' }; }
    this.applyFeed();
    try { await this.autoUpdater.checkForUpdates(); }
    catch (e) { this._set({ status: 'error', error: friendly(e) }); }
    return this.snapshot();
  }

  async download() {
    if (!this.supported || !this.autoUpdater) return this.snapshot();
    if (this.state.status === 'downloaded') return this.snapshot();
    this._set({ status: 'downloading', progress: this.state.progress || 0, error: null });
    try { await this.autoUpdater.downloadUpdate(); }
    catch (e) { this._set({ status: 'error', error: friendly(e) }); }
    return this.snapshot();
  }

  install() {
    if (!this.supported || !this.autoUpdater || this.state.status !== 'downloaded') return false;
    this.autoUpdater.quitAndInstall(false, true); // não silencioso, reabre ao terminar
    return true;
  }
}

function notesText(notes) {
  if (!notes) return null;
  const raw = typeof notes === 'string' ? notes
    : Array.isArray(notes) ? notes.map((n) => (n && n.note ? n.note : '')).join('\n')
    : '';
  const clean = raw.replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return clean ? clean.slice(0, 1200) : null;
}

function friendly(err) {
  const m = String((err && err.message) || err || '');
  if (/net::|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|getaddrinfo|ECONNREFUSED/i.test(m)) return 'Sem conexão para verificar atualizações.';
  if (/404|Cannot find|latest\.yml|No published versions/i.test(m)) return 'Nenhuma versão publicada encontrada no repositório.';
  if (/rate limit/i.test(m)) return 'Limite de consultas ao GitHub atingido. Tente mais tarde.';
  return m.slice(0, 200) || 'Falha ao verificar atualizações.';
}

module.exports = { Updater };
