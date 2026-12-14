'use strict';
// Porta do celular: entrega a mesma interface do CLAUDIO e repassa pedidos e eventos.
// Escuta só em 127.0.0.1; quem traz o celular até aqui é o Tailscale, com HTTPS. Sem conectar antes pelo QR, nada responde.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const channels = require('./channels');
const { createVapid, validSubscription, sendPush } = require('./push');
const { randomId } = require('./store');
const { friendlyError } = require('../util');

const RENDERER = path.join(__dirname, '..', '..', 'renderer');
const PAIR_MS = 10 * 60 * 1000;
const MAX_BODY = 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const MANIFEST = JSON.stringify({ name: 'CLAUDIO', short_name: 'CLAUDIO', description: 'O Claude Code do seu PC, no celular', id: '/', start_url: '/', scope: '/', display: 'standalone', lang: 'pt-BR', background_color: '#111315', theme_color: '#111315',
  icons: [{ src: '/assets/icon.png', sizes: '256x256', type: 'image/png', purpose: 'any' }, { src: '/assets/icon-app.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/assets/icon-app.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] });

// Arquivos da interface que o celular usa, por caminho de URL (a ilha é só do PC).
function listFiles(dir = RENDERER, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), `${base}/${e.name}`) : [`${base}/${e.name}`]))
    .filter((f) => TYPES[path.extname(f)] && !/\/(index|island)\.(html|js|css)$/.test(f) && !f.endsWith('/sw.js'));
}

// A mesma página do PC, com o que só o celular precisa.
function phonePage() {
  const swap = (html, from, to) => { if (!html.includes(from)) throw new Error(`index.html mudou: falta ${from}`); return html.replace(from, to); };
  let html = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  html = swap(html, "connect-src 'self'", "connect-src 'self' https://*.voicemonkey.io");
  html = swap(html, 'content="width=device-width, initial-scale=1"', 'content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"');
  html = swap(html, '</head>', '  <link rel="stylesheet" href="css/remote.css">\n  <link rel="manifest" href="/manifest.webmanifest">\n  <link rel="icon" href="assets/icon.png">\n  <link rel="apple-touch-icon" href="assets/icon.png">\n  <meta name="theme-color" content="#111315">\n  <meta name="referrer" content="no-referrer">\n</head>');
  return swap(html, 'js/app.js', 'js/remote/boot.js');
}

class RemoteServer {
  // handlers: os mesmos canais da janela. onChange(channel): o PC acompanha o que o celular mudou.
  // takeover: devolve as conversas em andamento e encerra (só o CLAUDIO sem janela usa).
  constructor({ store, handlers, version, headless = false, onChange = () => {}, takeover = null, localSecret = '' }) {
    Object.assign(this, { store, handlers, version, headless, onChange, takeover, localSecret });
    this.server = null; this.error = null; this.pairing = null;
    this.streams = new Set(); // { res, deviceId }
  }

  get running() { return !!this.server; }

  start() {
    if (this.server) return Promise.resolve();
    this.files = listFiles();
    const hash = crypto.createHash('sha256').update(this.version);
    for (const f of this.files) hash.update(f).update(fs.readFileSync(path.join(RENDERER, f)));
    this.page = phonePage(); hash.update(this.page);
    this.build = hash.digest('hex').slice(0, 16);
    if (!this.store.data.vapid) this.store.set({ vapid: createVapid() });
    const server = http.createServer((req, res) => {
      this.handle(req, res).catch((e) => { if (!res.headersSent) this.json(res, e.status || 500, { error: e.status ? e.message : friendlyError(e) }); else res.end(); });
    });
    return new Promise((resolve, reject) => {
      server.once('error', (e) => { this.error = e.code === 'EADDRINUSE' ? `A porta ${this.store.data.port} já está em uso neste PC.` : e.message; reject(e); });
      server.listen(this.store.data.port, '127.0.0.1', () => {
        this.server = server; this.error = null;
        this.beat = setInterval(() => { for (const s of this.streams) s.res.write(': vivo\n\n'); }, 20000);
        resolve();
      });
    });
  }

  stop() {
    clearInterval(this.beat);
    for (const s of this.streams) s.res.end();
    this.streams.clear();
    if (this.server) { this.server.close(); this.server.closeAllConnections(); this.server = null; }
  }

  // ---------- conexão de um celular novo ----------
  startPairing() { this.pairing = { code: randomId(16), until: Date.now() + PAIR_MS }; return this.pairing; }

  pair({ code, name }) {
    const p = this.pairing;
    const same = p && typeof code === 'string' && code.length === p.code.length && crypto.timingSafeEqual(Buffer.from(code), Buffer.from(p.code));
    if (!same || Date.now() > p.until) throw Object.assign(new Error('Este código não vale mais. Gere outro no PC, em Configurações › Celular.'), { status: 403 });
    this.pairing = null; // uso único
    const { token, device } = this.store.addDevice(name);
    this.onChange('phone:paired', device);
    return { token };
  }

  // ---------- pedidos ----------
  json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(body)); }

  // Nome de site desconhecido, página de outro site e acesso pela internet aberta (Funnel) não passam.
  guard(req) {
    const host = String(req.headers.host || '').toLowerCase();
    const origin = req.headers.origin;
    const known = host === `127.0.0.1:${this.store.data.port}` || host === `localhost:${this.store.data.port}` || /^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host);
    if (!known || req.headers['tailscale-funnel-request'] || (origin && origin.replace(/^https?:\/\//, '').toLowerCase() !== host)) throw Object.assign(new Error('Origem não autorizada'), { status: 403 });
  }

  device(req) {
    const d = this.store.findByToken((/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1]);
    if (!d) throw Object.assign(new Error('Este celular não está conectado a este PC.'), { status: 401 });
    this.store.seen(d);
    return d;
  }

  async body(req) {
    let size = 0; const parts = [];
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw Object.assign(new Error('Pedido grande demais.'), { status: 413 }); parts.push(chunk); }
    try { const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { throw Object.assign(new Error('Pedido inválido.'), { status: 400 }); }
  }

  async handle(req, res) {
    this.guard(req);
    const { pathname } = new URL(req.url, 'http://claudio');
    if (pathname.startsWith('/api/')) return this.api(req, res, pathname.slice(5));
    if (pathname === '/local/takeover') return this.local(req, res);
    if (req.method !== 'GET') return this.json(res, 405, { error: 'Método não aceito' });
    if (pathname === '/' || pathname === '/index.html') return this.send(res, '.html', this.page);
    if (pathname === '/manifest.webmanifest') return this.send(res, '.webmanifest', MANIFEST);
    if (pathname === '/sw.js') return this.send(res, '.js', this.serviceWorker());
    if (!this.files.includes(pathname)) return this.json(res, 404, { error: 'Não encontrado' });
    return this.send(res, path.extname(pathname), fs.readFileSync(path.join(RENDERER, pathname)));
  }

  send(res, ext, body) { res.writeHead(200, { 'Content-Type': TYPES[ext], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' }); res.end(body); }

  // Guarda a interface no celular: ela precisa abrir com o PC desligado para ter o botão de ligar.
  serviceWorker() {
    const code = fs.readFileSync(path.join(RENDERER, 'js', 'remote', 'sw.js'), 'utf8');
    return `const BUILD = ${JSON.stringify(this.build)};\nconst FILES = ${JSON.stringify(['/', '/manifest.webmanifest', ...this.files])};\n${code}`;
  }

  async api(req, res, route) {
    if (route === 'ping') return this.json(res, 200, { ok: true });
    if (route === 'pair' && req.method === 'POST') return this.json(res, 200, this.pair(await this.body(req)));
    const device = this.device(req);
    if (route === 'events') return this.stream(res, device);
    if (route === 'invoke' && req.method === 'POST') {
      const { channel, payload } = await this.body(req);
      try { return this.json(res, 200, { result: (await this.invoke(device, String(channel), payload && typeof payload === 'object' ? payload : {})) ?? null }); }
      catch (e) { return this.json(res, 200, { error: friendlyError(e) }); }
    }
    return this.json(res, 404, { error: 'Não encontrado' });
  }

  async invoke(device, channel, payload) {
    if (channel.startsWith('phone:')) return this.phone(device, channel, payload);
    channels.check(channel, payload);
    const result = channels.clean(channel, await this.handlers[channel](payload));
    this.onChange(channel, payload);
    return result;
  }

  // O que diz respeito só a este celular.
  async phone(device, channel, payload) {
    const { data } = this.store;
    if (channel === 'phone:me') return { id: device.id, name: device.name, push: !!device.push, vapidKey: data.vapid.publicKey, wakeUrl: data.wakeUrl, headless: this.headless, version: this.version };
    if (channel === 'phone:push') {
      const sub = payload.subscription ? validSubscription(payload.subscription) : null;
      if (payload.subscription && !sub) throw new Error('Este navegador não aceita avisos. Use o Chrome.');
      device.push = sub; this.store.save();
      return !!sub;
    }
    if (channel === 'phone:testPush') return (await this.pushTo(device, { title: 'Avisos ligados', body: 'É assim que o CLAUDIO chama você.', link: null })) === 'ok';
    if (channel === 'phone:leave') { this.store.removeDevice(device.id); this.onChange(channel, payload); return true; }
    throw new Error('Canal desconhecido');
  }

  // ---------- eventos ao vivo ----------
  stream(res, device) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write(': conectado\n\n');
    const s = { res, deviceId: device.id };
    this.streams.add(s);
    res.on('close', () => this.streams.delete(s));
  }

  broadcast(topic, payload) {
    if (!this.streams.size || !channels.EVENTS.has(topic)) return;
    const data = `data: ${JSON.stringify({ topic, payload: topic === 'settings' ? channels.cleanSettings(payload) : payload })}\n\n`;
    for (const s of this.streams) s.res.write(data);
  }

  drop(deviceId) { for (const s of this.streams) if (s.deviceId === deviceId) s.res.end(); }

  // ---------- avisos ----------
  async pushTo(device, payload) {
    if (!device.push) return 'gone';
    const r = await sendPush(device.push, { title: String(payload.title).slice(0, 120), body: String(payload.body || '').slice(0, 400), link: payload.link || null }, this.store.data.vapid);
    if (r === 'gone') { device.push = null; this.store.save(); }
    return r;
  }

  // Quem está com o CLAUDIO aberto no celular já vê acontecer; o aviso vai para os outros.
  notify(payload) {
    if (!this.server) return;
    const watching = new Set([...this.streams].map((s) => s.deviceId));
    for (const d of this.store.data.devices) if (d.push && !watching.has(d.id)) this.pushTo(d, payload);
  }

  // ---------- troca de turno com a janela do PC ----------
  async local(req, res) {
    const key = Buffer.from(String(req.headers['x-claudio-local'] || ''));
    const want = Buffer.from(this.localSecret);
    if (!this.takeover || req.method !== 'POST' || !want.length || key.length !== want.length || !crypto.timingSafeEqual(key, want)) return this.json(res, 404, { error: 'Não encontrado' });
    const resume = await this.takeover();
    this.json(res, 200, { resume });
    return res.once('finish', () => setTimeout(() => process.exit(0), 50));
  }
}

module.exports = { RemoteServer, phonePage, listFiles };
