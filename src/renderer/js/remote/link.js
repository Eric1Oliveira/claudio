// Ligação do celular com o PC: pedidos, eventos ao vivo e o sinal de ligar. Faz o papel da ponte do Electron
// (window.claudio), para o resto da interface ser o mesmo nos dois.

const TOKEN = 'claudio.token'; const WAKE = 'claudio.ligar'; const PROJECT = 'claudio.projeto'; const WAKING = 'claudio.ligando';
const SILENCE_MS = 45000; // o PC dá sinal de vida a cada 20 s
const WAKING_MS = 15 * 60 * 1000; // depois disso, o pedido de ligar é assunto encerrado
const listeners = new Set(); const watchers = new Set();
const keep = { get: (k) => localStorage.getItem(k) || '', set: (k, v) => { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } };

export const link = { paired: () => !!keep.get(TOKEN), state: 'conectando', since: Date.now(), me: null, canWake: () => !!keep.get(WAKE), wakingSince: () => { const t = Number(keep.get(WAKING)) || 0; return Date.now() - t < WAKING_MS ? t : 0; } };
export const onLink = (fn) => { watchers.add(fn); return () => watchers.delete(fn); };

function setState(state) {
  if (link.state !== state) { link.state = state; link.since = Date.now(); }
  if (state === 'ok') keep.set(WAKING, '');
  for (const fn of watchers) fn(state);
}
const emit = (msg) => { for (const fn of listeners) fn(msg); };

// O que está acontecendo do outro lado, do ponto de vista do celular.
async function probe() {
  const t0 = Date.now();
  try {
    const r = await fetch('/api/ping', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    return r.ok ? 'ok' : 'abrindo'; // o Tailscale do PC respondeu, mas o CLAUDIO ainda não
  } catch {
    if (!navigator.onLine) return 'sem-internet';
    return Date.now() - t0 < 1500 ? 'sem-tailscale' : 'desligado'; // falha imediata: o endereço nem foi achado
  }
}

async function post(path, body) {
  let r;
  try { r = await fetch(path, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(60000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keep.get(TOKEN)}` }, body: JSON.stringify(body) }); }
  catch { reconnect(); throw new Error('Sem conexão com o PC. Tentando de novo…'); }
  if (r.status >= 502 && r.status <= 504) { reconnect(); throw new Error('O CLAUDIO do PC não respondeu. Tentando de novo…'); }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { keep.set(TOKEN, ''); stopStream(); setState('desconectado'); }
  if (!r.ok || data.error) throw new Error(data.error || 'O PC recusou o pedido.');
  return data;
}

export const invoke = async (channel, payload) => (await post('/api/invoke', { channel, payload: payload || {} })).result;

export async function pair(code) {
  const model = navigator.userAgentData && navigator.userAgentData.getHighEntropyValues ? (await navigator.userAgentData.getHighEntropyValues(['model']).catch(() => ({}))).model : '';
  const { token } = await post('/api/pair', { code, name: (/Android/.test(navigator.userAgent) ? 'Celular Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'Navegador') + (model ? ` (${model})` : '') });
  keep.set(TOKEN, token);
}

export async function refreshMe() {
  link.me = await invoke('phone:me');
  keep.set(WAKE, link.me.wakeUrl); // guardado aqui: com o PC desligado não há a quem perguntar
  return link.me;
}

// O Voice Monkey não deixa ler a resposta a partir de uma página; sem erro de rede, o sinal saiu.
export async function wake() {
  const url = keep.get(WAKE);
  if (!url) throw new Error('O link de ligar ainda não foi configurado no PC.');
  try { await fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error('O sinal não saiu. Confira a internet do celular e tente de novo.'); }
  keep.set(WAKING, String(Date.now())); setState(link.state);
}
export const stopWaiting = () => { keep.set(WAKING, ''); setState(link.state); };

export async function leave() { await invoke('phone:leave').catch(() => {}); keep.set(TOKEN, ''); keep.set(WAKE, ''); location.replace('/'); }

// ---------- eventos ao vivo ----------
let stream = null; let lastBeat = 0; let loop = null; let wasOpen = false;

function stopStream() { if (stream) { stream.abort(); stream = null; } }
function reconnect() { stopStream(); if (!loop && link.paired()) connect(); }

async function listen() {
  const ctl = new AbortController(); stream = ctl;
  const r = await fetch('/api/events', { cache: 'no-store', signal: ctl.signal, headers: { Authorization: `Bearer ${keep.get(TOKEN)}` } });
  if (r.status === 401) { keep.set(TOKEN, ''); setState('desconectado'); return; }
  if (!r.ok) throw new Error('sem eventos');
  lastBeat = Date.now(); setState('ok');
  if (wasOpen) emit({ topic: 'resync', payload: null }); // ficou fora um tempo: a tela busca o que perdeu
  wasOpen = true;
  (async () => {
    let text = '';
    try {
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        lastBeat = Date.now(); text += value;
        let cut;
        while ((cut = text.indexOf('\n\n')) !== -1) {
          const part = text.slice(0, cut); text = text.slice(cut + 2);
          if (!part.startsWith('data: ')) continue;
          const msg = JSON.parse(part.slice(6));
          if (msg.topic === 'phone') refreshMe().catch(() => {}); // o PC mudou algo deste acesso, como o link de ligar
          else emit(own(msg));
        }
      }
    } catch { /* caiu ou foi encerrado de propósito */ }
    if (stream === ctl) { stream = null; if (!document.hidden) reconnect(); }
  })();
}

// Tenta até conseguir. Com a tela apagada não insiste: os avisos chegam por fora.
export async function connect() {
  clearTimeout(loop); loop = null;
  if (!link.paired() || document.hidden || stream) return;
  loop = -1;
  const state = await probe();
  if (state === 'ok') { try { await listen(); loop = null; if (!stream) loop = setTimeout(connect, 1500); return; } catch { stopStream(); } } else setState(state);
  loop = setTimeout(connect, link.wakingSince() ? 2500 : 4000);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopStream(); return; } // fechado aqui, o PC sabe que deve mandar aviso
  if (!stream) { if (loop !== -1) connect(); }
});
window.addEventListener('online', () => { if (!stream && loop !== -1) connect(); });
setInterval(() => { if (stream && Date.now() - lastBeat > SILENCE_MS) reconnect(); }, 5000);

// ---------- o que muda no celular ----------
// O projeto aberto é de cada aparelho: trocar no celular não mexe na janela do PC.
const ownProject = () => Number(keep.get(PROJECT)) || null;
function own(msg) { return msg.topic === 'projects' ? { ...msg, payload: { activeProjectId: ownProject() || msg.payload.activeProjectId } } : msg; }
const LOCAL = {
  'app:rememberRoute': () => true,
  'app:openExternal': ({ url }) => { if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener'); return true; },
  'projects:setActive': ({ projectId }) => { keep.set(PROJECT, String(projectId)); return true; },
};
const PATCH = { 'app:bootstrap': (r) => { const mine = ownProject(); return r.projects.some((p) => p.id === mine) ? { ...r, activeProjectId: mine } : r; } };

export function installBridge() {
  window.claudio = {
    remote: true,
    async invoke(channel, payload) {
      if (LOCAL[channel]) return LOCAL[channel](payload || {});
      const r = await invoke(channel, payload);
      return PATCH[channel] ? PATCH[channel](r) : r;
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

// ---------- tela inicial ----------
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; document.dispatchEvent(new Event('claudio-install')); });
export const installState = () => (matchMedia('(display-mode: standalone)').matches ? 'instalado' : installPrompt ? 'pronto' : 'manual');
export async function install() { const p = installPrompt; installPrompt = null; if (p) await p.prompt(); }

// ---------- avisos ----------
const keyBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)), (c) => c.charCodeAt(0));
export const pushState = () => (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window) ? 'sem-suporte' : Notification.permission === 'denied' ? 'bloqueado' : link.me && link.me.push ? 'ligado' : 'desligado');
export async function enablePush() {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('O celular não deixou o CLAUDIO mandar avisos. Libere nas configurações do site, no cadeado do navegador.');
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe(); // a chave do PC pode ter mudado
  let sub;
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(link.me.vapidKey) }); }
  catch (e) {
    // "push service error": o Chrome não conseguiu falar com o serviço de avisos do Google, antes de chegar ao PC.
    throw new Error(/push service/i.test(String(e && e.message)) ? 'O Chrome não conseguiu se registrar no serviço de avisos do Google. Reinicie o celular e tente de novo. Se continuar, deixe o Chrome e o Google Play Services sem restrição de bateria, nas configurações do Android.'
      : 'Não deu para ligar os avisos neste celular. Tente de novo.');
  }
  await invoke('phone:push', { subscription: sub.toJSON() });
  await refreshMe();
}
export async function disablePush() { await invoke('phone:push', { subscription: null }); await refreshMe(); }
