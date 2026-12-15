'use strict';
// Acesso pelo celular visto do PC: ligar e desligar, conectar aparelhos, endereço seguro e preparação do Windows.

const path = require('path');
const { RemoteStore } = require('./store');
const { RemoteServer } = require('./server');
const { qrMatrix } = require('./qr');
const { takeOver } = require('./shift');
const tailscale = require('./tailscale');
const windows = require('./windows');

const VOICE_MONKEY_DOWN = 'O Voice Monkey não respondeu. Confira a internet e tente de novo.';

// Gatilhos de rotina da conta, para achar o certo quando o link colado não diz qual é.
async function listTriggers(origin, token) {
  let r; try { r = await fetch(`${origin}/devices?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(15000), redirect: 'error' }); } catch { throw new Error(VOICE_MONKEY_DOWN); }
  const body = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) throw new Error('O Voice Monkey recusou o token. Copie de novo do site deles.');
  if (!r.ok || !Array.isArray(body.data)) throw new Error(`O Voice Monkey não mostrou os gatilhos (erro ${r.status}). Cole o link do gatilho, que termina em &device=…`);
  return body.data;
}

function pickTrigger(devices) {
  const triggers = devices.filter((d) => d && d.capability === 'routines' && typeof d.id === 'string');
  const named = triggers.filter((d) => /liga|pc|acord|wake/i.test(`${d.id} ${d.name || ''}`));
  const pick = triggers.length === 1 ? triggers[0] : named.length === 1 ? named[0] : null;
  if (pick) return pick.id;
  if (!triggers.length) throw new Error('Sua conta do Voice Monkey ainda não tem gatilho de rotina. Crie um chamado "Ligar PC" no site deles e salve de novo.');
  throw new Error(`Sua conta do Voice Monkey tem ${triggers.length} gatilhos (${triggers.map((d) => d.name || d.id).join(', ')}). Cole o link do gatilho certo, que termina em &device=…`);
}

// Link que dispara a rotina da Alexa. Aceita o token ou um link de qualquer parte do Voice Monkey e monta o
// de gatilho; sem o gatilho no link, procura na conta. Só esse serviço: o celular chama este endereço sozinho.
async function cleanWakeUrl(text, { lookup = listTriggers } = {}) {
  const value = String(text || '').trim();
  if (!value) return '';
  let url;
  if (/^[\w-]{20,200}$/.test(value)) url = new URL(`https://api-v3.voicemonkey.io/trigger?token=${value}`);
  else { try { url = new URL(value); } catch { throw new Error('Cole o token ou um link do Voice Monkey, como aparecem no site deles.'); } }
  const token = url.searchParams.get('token');
  if (url.protocol !== 'https:' || !/^api(-v\d+)?\.voicemonkey\.io$/.test(url.hostname) || !token) throw new Error('Esse não é um link do Voice Monkey. Ele começa com https://api-v3.voicemonkey.io e tem o seu token.');
  const device = url.searchParams.get('device') || pickTrigger(await lookup(url.origin, token));
  const out = new URL('/trigger', url.origin);
  out.searchParams.set('token', token); out.searchParams.set('device', device);
  return out.href;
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
  // Celulares abertos agora buscam o link novo na hora; os outros, quando abrirem o CLAUDIO com o PC ligado.
  async setWakeUrl(text) {
    this.store.set({ wakeUrl: await cleanWakeUrl(text) });
    this.server.broadcast('phone', null);
    return this.store.data.wakeUrl;
  }

  // Com o PC ligado, o sinal não muda nada; serve para ver se o link dispara a rotina.
  async testWake() {
    if (!this.store.data.wakeUrl) throw new Error('Cole o link do Voice Monkey primeiro.');
    let r; try { r = await fetch(this.store.data.wakeUrl, { signal: AbortSignal.timeout(15000), redirect: 'error' }); } catch { throw new Error(VOICE_MONKEY_DOWN); }
    if (r.ok) return true;
    const code = String((await r.json().catch(() => ({}))).error || '');
    throw new Error(r.status === 401 || /TOKEN/.test(code) ? 'O Voice Monkey recusou o token. Salve o link de novo.'
      : r.status === 404 || /NOT_FOUND|DEVICE/.test(code) ? 'O Voice Monkey não achou esse gatilho. Apague o fim do link a partir de &device= e salve de novo: o CLAUDIO procura o gatilho certo.'
      : r.status === 429 ? 'O limite de pedidos do Voice Monkey acabou por este mês.'
      : `O Voice Monkey respondeu com erro ${r.status}${code ? ` (${code})` : ''}.`);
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
