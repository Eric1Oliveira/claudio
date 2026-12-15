// Entrada do CLAUDIO no celular: conecta, mostra o que fazer quando o PC não responde e só então abre o app.
import { h, icon, btn, mount, toast } from '../ui.js';
import { Robot } from '../pet/robot.js';
import { link, onLink, connect, pair, refreshMe, wake, stopWaiting, installBridge, enablePush, pushState, install, installState } from './link.js';

const GRACE_MS = 5000; // uma oscilação curta não cobre a tela
const SLOW_MS = 4 * 60 * 1000;
document.documentElement.classList.add('remote');
installBridge();

let started = false;

// ---------- tela de quando não há PC ----------
const robot = new Robot({ scale: 1.9 });
const gate = h('section', { class: 'gate', 'aria-live': 'polite', hidden: true });
document.body.append(gate);
let drawn = '';

const VIEW = {
  conectando: () => ({ pose: 'scan', title: 'Conectando ao seu PC…' }),
  'sem-internet': () => ({ pose: 'worried', title: 'Seu celular está sem internet', text: 'Assim que ela voltar, o CLAUDIO reconecta sozinho.' }),
  'sem-tailscale': () => ({ pose: 'worried', title: 'O PC não foi encontrado', text: 'Abra o Tailscale no celular e veja se ele está conectado. Se já estiver, o PC deve estar desligado.', wake: true }),
  desligado: () => ({ pose: 'sleep', title: 'O PC está desligado', text: link.canWake() ? 'Posso pedir para a Alexa ligar. Leva de 1 a 2 minutos.' : 'Para ligar daqui, configure a Alexa uma vez no PC, em Configurações › Celular.', wake: true }),
  abrindo: () => ({ pose: 'tinker', title: 'O PC está ligado', text: 'O CLAUDIO ainda está abrindo. Isso leva alguns segundos.' }),
  desconectado: () => ({ pose: 'wait', title: 'Conecte este celular', text: 'No PC, abra o CLAUDIO em Configurações › Celular, clique em "Conectar celular" e aponte a câmera para o código.' }),
};

function steps(state) {
  const row = (label, st) => h('li', { class: st }, st === 'ok' ? icon('check') : st === 'now' ? h('span', { class: 'spinner' }) : h('span', { class: 'ask-dot' }), label);
  const opening = state === 'abrindo';
  return h('ol', { class: 'gate-steps' }, row('Sinal enviado para a Alexa', 'ok'), row('PC ligando', opening ? 'ok' : 'now'), row('CLAUDIO abrindo', opening ? 'now' : ''));
}

async function doWake(e) {
  const b = e.currentTarget; b.disabled = true;
  try { await wake(); } catch (err) { toast(err.message, 'err', 5200); } finally { b.disabled = false; }
}

function drawGate() {
  const state = link.state; const waking = link.wakingSince();
  const show = state !== 'ok' && (!started || state === 'desconectado' || Date.now() - link.since > GRACE_MS);
  gate.hidden = !show; document.documentElement.classList.toggle('offline', started && state !== 'ok');
  if (!show) { drawn = ''; return; }
  const slow = waking && Date.now() - waking > SLOW_MS; const on = waking && state !== 'desconectado' && state !== 'sem-internet';
  const key = `${state}|${!!on}|${!!slow}|${link.canWake()}`;
  if (key === drawn) return;
  drawn = key;
  const v = on && !slow ? { pose: state === 'abrindo' ? 'stretch' : 'sleep', title: 'Ligando o PC…', text: 'Costuma levar de 1 a 2 minutos. Pode deixar esta tela aberta.', steps: true }
    : on && slow ? { pose: 'worried', title: 'O PC ainda não respondeu', text: 'Confira no app da Alexa se a rotina rodou e se o Echo está online. Se a luz caiu na casa, o PC pode precisar ser ligado no botão.', wake: true, again: true } : VIEW[state]();
  robot.pose(v.pose);
  mount(gate, h('div', { class: 'gate-in' }, robot.el, h('h1', v.title), v.text ? h('p', v.text) : null, v.steps ? steps(state) : null,
    v.wake && link.canWake() ? btn(v.again ? 'Mandar o sinal de novo' : 'Ligar o PC', { kind: 'primary', icon: 'bolt', onClick: doWake }) : null,
    on ? btn('Parar de esperar', { kind: 'ghost', onClick: stopWaiting }) : null));
}

// ---------- primeiro uso ----------
function welcome() {
  const host = h('div', { class: 'gate' });
  const draw = () => {
    const push = pushState(); const app = installState();
    mount(host, h('div', { class: 'gate-in' }, h('h1', 'Celular conectado'), h('p', 'Dois toques e ele fica como um aplicativo, avisando quando o Claude terminar ou perguntar algo.'),
      push === 'ligado' ? h('p', { class: 'gate-ok' }, icon('check'), 'Avisos ligados') : btn('Ligar os avisos', { kind: 'primary', icon: 'bell', onClick: async () => { try { await enablePush(); } catch (e) { toast(e.message, 'err', 6000); } draw(); } }),
      app === 'pronto' ? btn('Colocar na tela inicial', { icon: 'phone', onClick: async () => { await install(); draw(); } }) : app === 'manual' ? h('p', { class: 'hint' }, 'Para a tela inicial: menu do Chrome (⋮) › Adicionar à tela inicial.') : null,
      btn('Começar', { kind: 'ghost', onClick: () => { document.removeEventListener('claudio-install', draw); host.remove(); } })));
  };
  document.addEventListener('claudio-install', draw); draw(); document.body.append(host);
}

async function openApp(fresh) {
  started = true;
  const ready = refreshMe();
  await import('../app.js');
  await ready.catch(() => {});
  if (fresh) welcome();
}

async function start() {
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    // Versão nova do CLAUDIO no PC: a interface guardada é trocada e a página recarrega uma vez.
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.go) location.hash = e.data.go; });
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((r) => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
  }
  const code = (/^#\/parear\?k=([\w-]+)$/.exec(location.hash) || [])[1]; let fresh = false;
  if (code) {
    history.replaceState(null, '', '/#/overview'); // o código não fica no histórico
    try { await pair(code); fresh = true; } catch (e) { toast(e.message, 'err', 8000); }
  }
  let opening = false;
  onLink((state) => {
    drawGate();
    if (state !== 'ok') return;
    if (!opening) { opening = true; openApp(fresh).catch((e) => toast(e.message, 'err', 8000)); }
    else refreshMe().catch(() => {}); // a cada volta: o link de ligar pode ter mudado no PC enquanto estava fora
  });
  if (!link.paired()) link.state = 'desconectado';
  drawGate(); setInterval(drawGate, 1000);
  connect();
}
start();
