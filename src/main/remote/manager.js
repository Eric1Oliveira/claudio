'use strict';
// Acesso pelo celular visto do PC: ligar e desligar, conectar aparelhos, endereço seguro e preparação do Windows.

const path = require('path');
const { RemoteStore } = require('./store');
const { RemoteServer } = require('./server');
const { qrMatrix } = require('./qr');
const { takeOver } = require('./shift');
const tailscale = require('./tailscale');
const windows = require('./windows');

// Link do Voice Monkey que dispara a rotina da Alexa. Só esse serviço: o celular chama este endereço sozinho.
function cleanWakeUrl(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  let url; try { url = new URL(value); } catch { throw new Error('Cole o link completo, começando com https://'); }
  if (url.protocol !== 'https:' || !/^api(-v\d+)?\.voicemonkey\.io$/.test(url.hostname) || !url.searchParams.get('token')) throw new Error('Esse não é um link de disparo do Voice Monkey. Ele começa com https://api-v3.voicemonkey.io/trigger e tem o seu token.');
  return url.href;
}

class PhoneAccess {
  constructor({ dataDir, handlers, version, packaged, isAway, onChange }) {
    Object.assign(this, { dataDir, packaged, isAway });
    this.store = new RemoteStore(dataDir);
    this.server = new RemoteServer({ store: this.store, handlers, version, onChange });
  }

  async start() {
    if (!this.store.data.enabled) return [];
    try { await this.server.start(); return []; }
    catch (e) {
      if (e.code !== 'EADDRINUSE') return [];
      const resume = await takeOver(this.dataDir); // o CLAUDIO sem janela subiu no mesmo instante
      await this.server.start().catch(() => {});
      return resume;
    }
  }
  stop() { this.server.stop(); }

  broadcast(topic, payload) { this.server.broadcast(topic, payload); }
  // Com você mexendo no PC, o aviso do Windows basta.
  notify(payload) { if (this.isAway()) this.server.notify(payload); }

  async status() {
    const { data } = this.store;
    const [ts, win] = await Promise.all([tailscale.status(data.port), windows.status().catch(() => null)]);
    return { enabled: data.enabled, running: this.server.running, error: this.server.error, packaged: this.packaged, wakeUrl: data.wakeUrl, tailscale: ts, windows: win,
      devices: data.devices.map(({ id, name, createdAt, lastSeenAt, push }) => ({ id, name, createdAt, lastSeenAt, push: !!push })) };
  }

  async setEnabled(on) {
    this.store.set({ enabled: !!on });
    if (on) { await this.server.start().catch(() => {}); } else { this.server.stop(); await tailscale.unserve(); }
    return this.status();
  }

  connectTailscale() { return tailscale.connect(); }
  secureAddress() { return tailscale.serve(this.store.data.port); }

  async startPairing() {
    const ts = await tailscale.status(this.store.data.port);
    if (!this.server.running || !ts.connected || !ts.served) throw new Error('Termine os passos anteriores antes de conectar o celular.');
    const { code, until } = this.server.startPairing();
    const url = `https://${ts.host}/#/parear?k=${code}`;
    return { url, host: ts.host, qr: qrMatrix(url), until };
  }

  forget(id) { this.server.drop(id); this.store.removeDevice(id); return this.status(); }
  setWakeUrl(text) { this.store.set({ wakeUrl: cleanWakeUrl(text) }); return this.store.data.wakeUrl; }

  // Com o PC ligado, o sinal não muda nada; serve para ver se o link dispara a rotina.
  async testWake() {
    if (!this.store.data.wakeUrl) throw new Error('Cole o link do Voice Monkey primeiro.');
    let r; try { r = await fetch(this.store.data.wakeUrl, { signal: AbortSignal.timeout(15000), redirect: 'error' }); } catch { throw new Error('O Voice Monkey não respondeu. Confira a internet e tente de novo.'); }
    if (r.ok) return true;
    throw new Error(r.status === 401 ? 'O Voice Monkey recusou o token. Copie o link de novo.' : r.status === 404 ? 'O Voice Monkey não achou esse dispositivo. Confira o nome do gatilho no link.' : r.status === 429 ? 'O limite de pedidos do Voice Monkey acabou por este mês.' : `O Voice Monkey respondeu com erro ${r.status}.`);
  }

  async prepare() {
    if (!this.packaged) throw new Error('Isso só funciona na versão instalada do CLAUDIO.');
    await windows.prepare({ script: path.join(__dirname, 'service.js'), dataDir: this.dataDir });
    return this.status();
  }
  async unprepare() { await windows.unprepare(); return this.status(); }

  // Ao sair do app, o CLAUDIO sem janela assume para o celular não ficar sem resposta.
  handOver() { if (this.store.data.enabled && this.packaged) windows.startTask(); }
}

module.exports = { PhoneAccess, cleanWakeUrl };
