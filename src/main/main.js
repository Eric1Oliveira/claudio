'use strict';
// CLAUDIO — processo principal do Electron.

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, nativeImage, Notification, protocol, net, session } = require('electron');
const { pathToFileURL } = require('url');

// Perfil isolado para testes/capturas: --user-data=<pasta>
const userDataArg = process.argv.find((a) => a.startsWith('--user-data='));
if (userDataArg) app.setPath('userData', path.resolve(userDataArg.slice('--user-data='.length)));
const shotsArg = process.argv.find((a) => a.startsWith('--shots='));
const startHiddenArg = process.argv.includes('--hidden');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!shotsArg && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const { openWithRecovery } = require('./db');
const { Settings } = require('./services/settings');
const { ClaudeCli } = require('./claude/cli');
const { Projects } = require('./services/projects');
const { Brain } = require('./services/brain');
const { Skills } = require('./services/skills');
const { Economy } = require('./services/economy');
const { Usage } = require('./services/usage');
const { Notify } = require('./services/notify');
const { Runner } = require('./claude/runner');
const { Scheduler } = require('./services/scheduler');
const { Backup } = require('./services/backup');
const { LocalActions } = require('./services/local');
const { Updater } = require('./services/updater');
const { Island } = require('./island');
const { Pet } = require('./services/pet');
const { createHandlers } = require('./ipc');
const { friendlyError } = require('./util');

const RENDERER = path.join(__dirname, '..', 'renderer');
const ICON = path.join(RENDERER, 'assets', 'icon.png');
const THEME_BAR = { grafite: { color: '#111315', symbolColor: '#9aa0a6' }, claro: { color: '#f3f1ec', symbolColor: '#4b4f55' } };

let win = null; let tray = null; let quitting = false; let svc = null;

function send(topic, payload) {
  if (win && !win.isDestroyed()) win.webContents.send('claudio:event', { topic, payload });
}

function showWindow(nav) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (nav) send('navigate', nav);
}

function createWindow(hidden) {
  const theme = svc.settings.get('ui.theme');
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 980, minHeight: 640, show: false,
    title: 'CLAUDIO', icon: ICON,
    backgroundColor: theme === 'claro' ? '#f3f1ec' : '#111315',
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...(THEME_BAR[theme] || THEME_BAR.grafite), height: 40 },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false,
      devTools: !app.isPackaged,
      ...(shotsArg ? { offscreen: true, backgroundThrottling: false } : {}),
    },
  });
  win.loadURL('app://claudio/index.html');
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  for (const ev of ['focus', 'blur', 'hide', 'show']) win.on(ev, () => { if (svc) svc.island.push(); });
  win.on('close', (e) => {
    if (quitting || shotsArg) return;
    if (svc.settings.get('general.closeToTray')) {
      e.preventDefault(); win.hide();
      if (!svc.settings.get('general.trayHintShown')) {
        svc.settings.set('general.trayHintShown', true);
        showOsNotification({ title: 'O CLAUDIO continua na bandeja', body: 'Assim os agendamentos seguem funcionando. Para sair de vez, use "Sair" no ícone da bandeja.' });
      }
    } else { quitting = true; app.quit(); }
  });
}

function showOsNotification({ title, body, link }) {
  if (!Notification.isSupported()) return;
  if (win && win.isVisible() && win.isFocused()) return; // o usuário já está vendo o app
  const n = new Notification({ title, body: String(body || '').slice(0, 250), icon: ICON, silent: false });
  n.on('click', () => showWindow(link));
  n.show();
}

function createTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('CLAUDIO');
  tray.on('click', () => showWindow());
  updateTray();
}

function updateTray() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'Abrir o CLAUDIO', click: () => showWindow() },
    { label: 'Nova conversa', click: () => showWindow({ view: 'chat', newConversation: true }) },
    { label: 'Agendador', click: () => showWindow({ view: 'agendador' }) },
    { label: 'Mostrar a ilha no topo da tela', type: 'checkbox', checked: !!svc.settings.get('island.enabled'), click: (item) => svc.setSetting('island.enabled', item.checked) },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
}

function applyLoginItem() {
  if (!app.isPackaged) return; // em desenvolvimento não registra o electron.exe no logon
  app.setLoginItemSettings({ openAtLogin: !!svc.settings.get('general.startWithWindows'), args: svc.settings.get('general.startHidden') ? ['--hidden'] : [] });
}

const dialogs = {
  async openDir(title) {
    const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory'] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  },
  async openFile(opts) {
    const r = await dialog.showOpenDialog(win, { ...opts, properties: ['openFile'] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  },
  async saveFile(opts) {
    const r = await dialog.showSaveDialog(win, opts);
    return r.canceled || !r.filePath ? null : r.filePath;
  },
};

async function boot() {
  const dataDir = app.getPath('userData');
  const backupsDir = path.join(dataDir, 'backups');
  const { db, recovered } = openWithRecovery(path.join(dataDir, 'claudio.db'), backupsDir);
  const settings = new Settings(db);
  const cli = new ClaudeCli(settings);
  const projects = new Projects(db, settings);
  const brain = new Brain(db);
  const skills = new Skills(db);
  const economy = new Economy(db, settings);
  const usage = new Usage(db, settings, economy, projects);
  const notify = new Notify(db, settings, { emit: send, showOs: showOsNotification });
  const runner = new Runner({ db, settings, cli, projects, brain, skills, economy, usage, notify });
  const scheduler = new Scheduler({ db, runner, notify, usage, economy, projects, emit: (t) => send(t, null) });
  const backup = new Backup(db, settings, backupsDir);
  const local = new LocalActions({ shell });
  const updater = new Updater({ app, settings });
  const pet = new Pet({ db, settings, notify, usage });
  const island = new Island({ db, settings, projects, runner, usage, pet, isFront: () => !!win && !win.isDestroyed() && win.isVisible() && win.isFocused() });
  svc = { db, settings, cli, projects, brain, skills, economy, usage, notify, runner, scheduler, backup, local, updater, pet, island };
  pet.onEvent = (ev) => { send('pet', ev); island.send('pet', ev); island.push(); };
  runner.on('finished', (r) => pet.onRun(r));
  runner.recoverInterrupted();
  if (!settings.get('ui.onboarded') && projects.list().length) settings.set('ui.onboarded', true); // quem já usa não vê as boas-vindas

  skills.seed();
  try { skills.scan(projects.list()); } catch { /* pasta de skills ausente */ }
  runner.on('event', (ev) => {
    send('run', ev);
    if (ev.type === 'done' && ['success', 'error'].includes(ev.status)) island.flash({ ok: ev.status === 'success', title: ev.conversation ? ev.conversation.title : '' });
    if (ev.type !== 'delta' && ev.type !== 'text') island.push();
  });
  updater.on('state', (st) => send('update', st));
  updater.on('available', (info) => notify.add('atualizacao', { title: 'Atualização disponível', body: `A versão ${info.version} do CLAUDIO está pronta para baixar. Abra Configurações › Atualizações.`, level: 'info', onceKey: `upd-${info.version}` }));
  updater.on('downloaded', (info) => notify.add('atualizacao', { title: 'Atualização pronta para instalar', body: `Reinicie o CLAUDIO para aplicar a versão ${info.version}. Ele reabre onde você parou.`, level: 'info', onceKey: `updd-${info.version}` }));

  const actions = {
    showWindow,
    onSettingChanged(key, value) {
      if (key === 'island.enabled') { island.apply(); updateTray(); send('settings', settings.all()); }
      if (key === 'general.startWithWindows' || key === 'general.startHidden') applyLoginItem();
      if (key === 'ui.theme' && win) { try { win.setTitleBarOverlay({ ...(THEME_BAR[value] || THEME_BAR.grafite), height: 40 }); win.setBackgroundColor(value === 'claro' ? '#f3f1ec' : '#111315'); } catch { /* sem overlay */ } }
      if (key === 'claude.path') cli.check();
      if (key === 'usage.accountOfficial') usage.refreshAccount().then(() => send('run', { type: 'usage-updated' })).catch(() => {});
      if (key === 'update.repoOwner' || key === 'update.repoName' || key === 'update.repoToken') updater.applyFeed();
    },
    afterCliCheck(info) {
      const last = settings.get('claude.lastVersion');
      if (info.version && last && last !== info.version) notify.add('atualizacao', { title: 'Claude Code atualizado', body: `Versão ${last} → ${info.version}.`, level: 'info' });
      if (info.version) settings.set('claude.lastVersion', info.version);
      if (info.found && info.auth && !info.auth.loggedIn) notify.add('conexao', { title: 'Claude Code sem login', body: 'Abra um terminal e rode "claude" para entrar com sua conta.', level: 'error', onceKey: 'nologin' });
      if (info.paidEnv && info.paidEnv.length && settings.get('claude.blockPaidApi')) notify.add('atualizacao', { title: 'Chave de API detectada no sistema', body: `${info.paidEnv.join(', ')} existe nas variáveis de ambiente. O CLAUDIO remove essas variáveis ao chamar o Claude, para não cobrar fora da assinatura.`, level: 'warn', onceKey: 'paidenv' });
      send('cli', info);
    },
    async restoreBackup(name) {
      const src = backup.resolve(name);
      await backup.now('antes-de-restaurar');
      runner.cancelAll(); scheduler.stop(); pet.stop();
      const file = db.file;
      db.close();
      for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(file + ext); } catch { /* ausente */ } }
      fs.copyFileSync(src, file);
      actions.relaunchSoon();
      return true;
    },
    relaunchSoon() { setTimeout(() => { quitting = true; app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); app.exit(0); }, 600); },
    installUpdate() { quitting = true; runner.cancelAll(); scheduler.stop(); return updater.install(); },
  };

  svc.setSetting = (key, value) => { settings.set(key, value); actions.onSettingChanged(key, value); };
  const handlers = createHandlers({ app, ...svc, dialogs, shell, actions });
  ipcMain.handle('claudio:invoke', async (event, channel, payload) => {
    const url = event.senderFrame && event.senderFrame.url;
    if (!url || !url.startsWith('app://claudio/')) throw new Error('Origem não autorizada');
    const fromIsland = url.startsWith('app://claudio/island.html');
    const fn = Object.prototype.hasOwnProperty.call(handlers, channel) ? handlers[channel] : null;
    if (!fn) throw new Error(`Canal desconhecido: ${channel}`);
    try {
      const r = await fn(payload || {});
      // Uma janela mexeu no projeto: a outra acompanha.
      if (fromIsland && channel.startsWith('projects:')) send('projects', { activeProjectId: (projects.active() || {}).id || null });
      if (/^(projects|conv|settings):/.test(channel)) island.push();
      return r;
    } catch (e) { throw new Error(friendlyError(e)); }
  });

  if (recovered) notify.add('erro', { title: 'Banco de dados recuperado', body: `O arquivo estava danificado e foi restaurado do backup ${recovered}. O arquivo original foi guardado ao lado, com o sufixo "corrompido".`, level: 'warn' });

  createWindow(startHiddenArg && settings.get('general.startHidden'));
  if (!shotsArg) { createTray(); island.apply(); }
  applyLoginItem();

  cli.check().then((info) => actions.afterCliCheck(info)).catch(() => {});
  scheduler.start();
  pet.start();
  setTimeout(() => { usage.scan().then(() => send('run', { type: 'usage-updated' })).catch(() => {}); }, 4000);
  setInterval(() => { usage.scan().then(() => send('run', { type: 'usage-updated' })).catch(() => {}); }, 10 * 60 * 1000);
  const refreshAccount = () => usage.refreshAccount().then(() => { send('run', { type: 'usage-updated' }); island.push(); }).catch(() => {});
  setTimeout(refreshAccount, 2500);
  setInterval(refreshAccount, 5 * 60 * 1000);
  setTimeout(() => backup.auto().catch(() => {}), 15000);
  setInterval(() => backup.auto().catch(() => {}), 6 * 3600 * 1000);

  if (updater.supported) {
    const autoCheck = () => { if (settings.get('update.autoCheck')) updater.check().catch(() => {}); };
    setTimeout(autoCheck, 8000);
    setInterval(autoCheck, 6 * 3600 * 1000);
  }

  if (shotsArg) require('./shots').run({ win, dir: path.resolve(shotsArg.slice('--shots='.length)), svc, send, app });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.dumtech.claudio');
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(pathname)));
    if (!file.startsWith(RENDERER)) return new Response('Proibido', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  boot().catch((e) => {
    dialog.showErrorBox('CLAUDIO não pôde iniciar', String(e && e.stack || e));
    app.exit(1);
  });
});

app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => { if (!url.startsWith('app://claudio/')) e.preventDefault(); });
});

app.on('second-instance', () => showWindow());
app.on('before-quit', () => { quitting = true; if (svc) { svc.island.close(); svc.pet.stop(); svc.runner.cancelAll(); svc.scheduler.stop(); } });
app.on('will-quit', () => { if (svc) svc.db.close(); });
app.on('window-all-closed', () => { if (quitting || shotsArg) app.quit(); });
