'use strict';
// Núcleo do CLAUDIO sem nada do Electron: banco, serviços e tarefas de fundo.
// Roda igual com janela (main.js) e sem janela, na tela de senha do Windows (remote/service.js).

const path = require('path');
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
const { Pet } = require('./services/pet');

function createCore({ dataDir, app, shell, send, showOs }) {
  const backupsDir = path.join(dataDir, 'backups');
  const { db, recovered } = openWithRecovery(path.join(dataDir, 'claudio.db'), backupsDir);
  const settings = new Settings(db);
  const cli = new ClaudeCli(settings);
  const projects = new Projects(db, settings);
  try { projects.ensureGeneral(path.join(dataDir, 'geral')); } catch (e) { console.error('Conversa livre indisponível:', e.message); }
  const brain = new Brain(db);
  const skills = new Skills(db);
  const economy = new Economy(db, settings);
  const usage = new Usage(db, settings, economy, projects);
  const notify = new Notify(db, settings, { emit: send, showOs });
  const runner = new Runner({ db, settings, cli, projects, brain, skills, economy, usage, notify });
  const scheduler = new Scheduler({ db, runner, notify, usage, economy, projects, emit: (t) => send(t, null) });
  const backup = new Backup(db, settings, backupsDir);
  const local = new LocalActions({ shell });
  const updater = new Updater({ app, settings });
  const pet = new Pet({ db, settings, notify, usage });

  runner.on('finished', (r) => pet.onRun(r));
  runner.recoverInterrupted();
  skills.seed();
  try { skills.scan(projects.list()); } catch { /* pasta de skills ausente */ }

  function afterCliCheck(info) {
    const last = settings.get('claude.lastVersion');
    if (info.version && last && last !== info.version) notify.add('atualizacao', { title: 'Claude Code atualizado', body: `Versão ${last} → ${info.version}.`, level: 'info' });
    if (info.version) settings.set('claude.lastVersion', info.version);
    if (info.found && info.auth && !info.auth.loggedIn) notify.add('conexao', { title: 'Claude Code sem login', body: 'Abra um terminal e rode "claude" para entrar com sua conta.', level: 'error', onceKey: 'nologin' });
    if (info.paidEnv && info.paidEnv.length && settings.get('claude.blockPaidApi')) notify.add('atualizacao', { title: 'Chave de API detectada no sistema', body: `${info.paidEnv.join(', ')} existe nas variáveis de ambiente. O CLAUDIO remove essas variáveis ao chamar o Claude, para não cobrar fora da assinatura.`, level: 'warn', onceKey: 'paidenv' });
    send('cli', info);
  }

  // Agendador, robô, leitura de consumo e backup. `onAccount` avisa quem desenha o limite da conta.
  function startJobs({ onAccount = () => {} } = {}) {
    cli.check().then(afterCliCheck).catch(() => {});
    scheduler.start();
    pet.start();
    const scan = () => usage.scan().then(() => send('run', { type: 'usage-updated' })).catch(() => {});
    setTimeout(scan, 4000);
    setInterval(scan, 10 * 60 * 1000);
    const account = () => usage.refreshAccount().then(() => { send('run', { type: 'usage-updated' }); onAccount(); }).catch(() => {});
    setTimeout(account, 2500);
    setInterval(account, 5 * 60 * 1000);
    setTimeout(() => backup.auto().catch(() => {}), 15000);
    setInterval(() => backup.auto().catch(() => {}), 6 * 3600 * 1000);
  }

  return { db, settings, cli, projects, brain, skills, economy, usage, notify, runner, scheduler, backup, local, updater, pet, recovered, afterCliCheck, startJobs };
}

module.exports = { createCore };
