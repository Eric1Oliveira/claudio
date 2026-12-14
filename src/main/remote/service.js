'use strict';
// CLAUDIO sem janela: sobe com o PC, ainda na tela de senha, e atende o celular até alguém entrar e abrir o app.
// Iniciado pela tarefa do Windows (remote/windows.js) com ELECTRON_RUN_AS_NODE=1 e --data=<pasta dos dados>.

const fs = require('fs');
const path = require('path');
const { RemoteStore, randomId } = require('./store');
const { RemoteServer } = require('./server');
const shift = require('./shift');

const arg = process.argv.find((a) => a.startsWith('--data='));
const dataDir = arg ? arg.slice('--data='.length) : path.join(process.env.APPDATA, 'CLAUDIO');
const { version } = require('../../../package.json');

const logFile = path.join(dataDir, 'celular.log');
function log(text) {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 200 * 1024) fs.renameSync(logFile, `${logFile}.antigo`);
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${text}\n`);
  } catch { /* o registro é só para diagnóstico */ }
}
process.on('uncaughtException', (e) => { log(`erro: ${e.stack || e}`); process.exit(1); });
process.on('unhandledRejection', (e) => log(`promessa: ${(e && e.stack) || e}`));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const store = new RemoteStore(dataDir);
  if (!store.data.enabled) { log('acesso pelo celular desligado; nada a fazer'); process.exit(0); }

  let core = null; let handlers = {};
  const secret = randomId(32);
  const server = new RemoteServer({ store, version, headless: true, localSecret: secret,
    handlers: new Proxy({}, { get: (_t, channel) => async (payload) => { if (!handlers[channel]) throw new Error('O CLAUDIO ainda está abrindo. Tente de novo em alguns segundos.'); return handlers[channel](payload); } }),
    onChange: (channel) => { if (channel === 'settings:set') server.broadcast('settings', core.settings.all()); },
    takeover: async () => {
      const resume = core ? await handOver() : [];
      shift.clear(dataDir); log(`turno passado para a janela; em andamento: ${resume.length}`);
      return resume;
    } });

  // A porta é a trava: se a janela do CLAUDIO está aberta, é ela quem atende. Ao sair dela, a porta leva uns segundos para soltar.
  for (let tries = 0; ; tries++) {
    try { await server.start(); break; }
    catch (e) { if (e.code !== 'EADDRINUSE' || tries >= 15) { log(`não subiu: ${e.message}`); process.exit(0); } await wait(2000); }
  }
  shift.announce(dataDir, { port: store.data.port, secret, pid: process.pid });

  const send = (topic, payload) => server.broadcast(topic, payload);
  const { createCore } = require('../core');
  const { createHandlers } = require('../ipc');
  core = createCore({ dataDir, send, showOs: (n) => server.notify(n), app: { isPackaged: false, getVersion: () => version, getPath: () => dataDir }, shell: {} });
  core.runner.on('event', (ev) => send('run', ev));
  handlers = createHandlers({ app: { getVersion: () => version, getPath: () => dataDir }, ...core, island: null, dialogs: {}, shell: {}, actions: { afterCliCheck: core.afterCliCheck, onSettingChanged() {} } });
  core.startJobs();
  log(`no ar, versão ${version}, porta ${store.data.port}`);

  async function handOver() {
    const { runner, scheduler, pet, db } = core;
    scheduler.stop(); pet.stop();
    const open = runner.activeList();
    runner.cancelAll(); // a sessão do Claude fica guardada; a janela continua dela
    for (let i = 0; i < 60 && runner.activeList().length; i++) await wait(150);
    db.close();
    return open.filter((r) => !r.scheduled).map((r) => r.conversationId);
  }
}

main().catch((e) => { log(`falhou: ${(e && e.stack) || e}`); process.exit(1); });
