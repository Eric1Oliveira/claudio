// O robô: um só personagem para a barra lateral, a página dele e a ilha. Aqui ficam corpo, roupa, pose, fala e
// efeitos; quem decide o que fazer é mind.js. Animações só em transform/opacity.
import { h } from '../ui.js';
import { BODY, HEAD, EYES, HATS, FACES, NECKS, BACKS, PROPS, SCENES, GARLANDS, BITS } from './art.js';

const NS = 'http://www.w3.org/2000/svg';
// Conteúdo fixo do próprio app, sem dados externos.
function svg(viewBox, cls, markup) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', viewBox); el.setAttribute('class', cls); el.setAttribute('aria-hidden', 'true');
  el.innerHTML = markup;
  return el;
}
const fill = (el, markup = '') => { if (el && el.__m !== markup) { el.__m = markup; el.innerHTML = markup; } };

// Cada pose: olhos, objeto e efeito. O movimento em si está em pet.css (.is-<pose>).
export const MODES = {
  idle: {}, walk: {}, look: {}, hop: {}, sit: {}, wave: { eyes: 'happy' }, wink: { eyes: 'wink' }, celebrate: { eyes: 'happy', fx: 'brilho' },
  sleep: { eyes: 'sleep', prop: 'zzz' }, tinker: { prop: 'chave' }, work: { prop: 'laptop' }, scan: { prop: 'lupa' }, worried: { prop: 'gota' }, wait: { prop: 'pergunta' }, think: { prop: 'ideia' },
  dance: { eyes: 'happy', fx: 'notas' }, guitar: { eyes: 'happy', prop: 'violao', fx: 'notas' }, samba: { eyes: 'happy', prop: 'pandeiro', fx: 'notas' },
  coffee: { eyes: 'happy', prop: 'cafe', fx: 'fumaca' }, eat: { eyes: 'happy', prop: 'pao' }, water: { prop: 'agua' }, read: { prop: 'livro' }, sweep: { prop: 'vassoura' }, ball: { prop: 'bola' },
  love: { eyes: 'love', fx: 'coracoes' }, dizzy: { eyes: 'dizzy' }, stretch: { eyes: 'sleep' }, fly: { eyes: 'star', back: 'jato', fx: 'fumaca' }, gift: { eyes: 'star', prop: 'presente', fx: 'brilho' },
  flip: { eyes: 'wink' }, saci: { eyes: 'wink' }, focus: { prop: 'timer' }, held: { eyes: 'star' }, flag: { eyes: 'happy', prop: 'bandeira' }, swing: {},
};

export class Robot {
  constructor({ scale = 1, title = 'Robô CLAUDIO' } = {}) {
    this.svg = svg('0 0 64 80', 'rb', BODY.replace('__HEAD__', HEAD));
    const q = (s) => this.svg.querySelector(s);
    this.slots = { hat: q('.s-hat'), face: q('.s-face'), eyes: q('.s-eyes'), neck: q('.s-neck'), back: q('.s-back'), hand: q('.s-hand'), front: q('.s-front'), over: q('.s-over') };
    this.gazeEl = q('.b-gaze'); this.batt = q('.b-charge');
    this.inner = h('div', { class: 'robot-inner' }, this.svg);
    this.sayEl = h('div', { class: 'robot-say', 'aria-live': 'polite' });
    this.el = h('div', { class: 'robot', role: 'img', 'aria-label': title, style: { '--ms': scale } }, this.sayEl, this.inner);
    this.mode = 'idle'; this.look = {}; this.reduce = false; this.muted = false;
    this.pose('idle');
  }

  // ---------- roupa ----------
  dress({ hat = '', face = '', neck = '', back = '', skin = 'latao', tier = 1 }) {
    this.look = { hat, face, neck, back };
    this.el.dataset.skin = skin; this.el.dataset.tier = tier;
    this.el.toggleAttribute('data-hat', !!hat);
    fill(this.slots.hat, HATS[hat]); fill(this.slots.face, FACES[face]); fill(this.slots.neck, NECKS[neck]);
    fill(this.slots.back, BACKS[(MODES[this.mode] || {}).back || back]);
  }
  battery(pct) { // null = sem leitura do limite
    const p = pct == null ? 1 : pct;
    this.batt.setAttribute('width', String(Math.max(1.2, 11.2 * p).toFixed(1)));
    this.batt.setAttribute('class', `b-charge ${p < 0.1 ? 'low' : p < 0.3 ? 'mid' : ''}`);
  }

  // ---------- pose ----------
  pose(mode, { left } = {}) {
    const m = MODES[mode] || {}; this.mode = MODES[mode] ? mode : 'idle';
    const cl = this.el.classList; if (left != null) cl.toggle('face-left', left);
    cl.remove(...[...cl].filter((c) => c.startsWith('is-'))); cl.add(`is-${this.mode}`); cl.toggle('eyes-x', !!m.eyes);
    if (this.mode !== 'idle') this.gazeEl.style.transform = '';
    const p = PROPS[m.prop] || {};
    fill(this.slots.eyes, EYES[m.eyes]); fill(this.slots.hand, p.hand); fill(this.slots.front, p.front); fill(this.slots.over, p.over);
    fill(this.slots.back, BACKS[m.back || this.look.back]);
    if (m.fx) this.fx(m.fx, { n: 5 });
  }
  // Pose passageira: no fim volta para `rest`, que cada lugar pode trocar.
  act(mode, ms = 3600) { clearTimeout(this.modeTimer); this.pose(mode); this.modeTimer = setTimeout(() => { if (this.mode === mode) this.rest(); }, ms); if (this.afterAct) this.afterAct(ms); }
  rest() { this.pose('idle'); }
  pause(p) { this.el.classList.toggle('paused', p); }
  setReduce(r) { this.reduce = r; this.el.classList.toggle('reduce', r); }

  // Pisca por comando: uma animação eterna manteria a ilha redesenhando o tempo todo.
  blink() { if (!this.reduce && !this.el.classList.contains('eyes-x')) this.svg.querySelector('.b-eyes').animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.1)' }, { transform: 'scaleY(1)' }], { duration: 190 }); }

  // Os olhos acompanham o ponteiro (só parado, para não brigar com as poses).
  gaze(x, y) {
    if (!this.el.isConnected) return;
    let dx = 0; let dy = 0;
    if (x != null && !this.reduce && ['idle', 'sit', 'swing', 'focus'].includes(this.mode)) {
      const r = this.el.getBoundingClientRect(); const vx = x - (r.left + r.width / 2); const vy = y - (r.top + r.height * 0.35); const d = Math.hypot(vx, vy) || 1; const k = Math.min(1, d / 160);
      dx = (vx / d) * 3.2 * k * (this.el.classList.contains('face-left') ? -1 : 1); dy = (vy / d) * 2 * k;
    }
    this.gazeEl.style.transform = dx || dy ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)` : '';
  }

  // ---------- fala e efeitos ----------
  speak(text, ms = 0) {
    if (this.muted || !text) return;
    this.sayEl.textContent = text; this.sayEl.classList.add('on');
    clearTimeout(this.sayTimer); this.sayTimer = setTimeout(() => this.hush(), ms || Math.min(7000, 2200 + text.length * 45));
  }
  hush() { clearTimeout(this.sayTimer); this.sayEl.classList.remove('on'); }
  fx(kind, opts) { if (!this.reduce) burst(this.inner, kind, opts); }
}

// Só a cabeça, para a ilha fechada.
export function headIcon(look = {}, eyes = '') {
  const el = svg('0 -2 64 46', `rb rb-head ${eyes ? 'eyes-x' : ''}`, HEAD);
  fill(el.querySelector('.s-hat'), HATS[look.hat]); fill(el.querySelector('.s-face'), FACES[look.face]); fill(el.querySelector('.s-eyes'), EYES[eyes]);
  return h('span', { class: 'robot-head', dataset: { skin: look.skin || 'latao' }, ...(look.hat ? { 'data-hat': '' } : {}) }, el);
}

export const scene = (kind) => (SCENES[kind] ? svg('0 0 44 48', 'pet-scene', SCENES[kind]) : null);

// Varal de enfeites. Os itens se espalham sozinhos na largura que tiver.
export function garland(kind, n = 9) {
  const set = GARLANDS[kind]; if (!set) return null;
  const wire = svg('0 0 100 10', 'wire', '<path d="M0 0.500Q50 12 100 0.500" vector-effect="non-scaling-stroke"/>'); wire.setAttribute('preserveAspectRatio', 'none');
  const el = h('div', { class: 'garland', 'aria-hidden': 'true' }, wire);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n; const item = svg('0 0 12 16', `g-item ${i % 2 ? 'odd' : ''}`, set[i % set.length]);
    item.style.setProperty('left', `${t * 100}%`); item.style.setProperty('top', `${(1 - (2 * t - 1) ** 2) * 5.5}px`); // acompanha a curva do fio
    el.append(item);
  }
  return el;
}

// ---------- partículas ----------
const rnd = (a, b) => a + Math.random() * (b - a);
const FALL = new Set(['neve', 'confete', 'confeteBr', 'petalas', 'ovinhos', 'codigo']);
// Solta uma rajada dentro de `host` e limpa tudo no fim.
export function burst(host, kind, { n = 12, size = 10, ms = 2200 } = {}) {
  const set = BITS[kind]; if (!set || !host.isConnected || document.hidden) return;
  const box = h('div', { class: 'fx', 'aria-hidden': 'true' }); host.append(box);
  const W = box.clientWidth || 60; const H = box.clientHeight || 70; let last = 0;
  for (let i = 0; i < n; i++) {
    const p = svg('0 0 10 10', 'px', set[i % set.length]); const s = size * rnd(0.7, 1.25); Object.assign(p.style, { width: `${s}px`, height: `${s}px` });
    let from; let to; let delay = rnd(0, ms * 0.45); let dur = ms * rnd(0.75, 1.15); let easing = 'linear';
    if (kind === 'fogos') { // estouros em pontos diferentes
      const g = Math.floor(i / 10); const a = (i % 10) / 10 * Math.PI * 2; const cx = W * [0.3, 0.7, 0.5, 0.18, 0.84][g % 5]; const cy = H * [0.3, 0.22, 0.12, 0.2, 0.34][g % 5]; const r = Math.min(W, H) * rnd(0.16, 0.26);
      from = [cx, cy, 0.4]; to = [cx + Math.cos(a) * r, cy + Math.sin(a) * r + 8, 0.8]; delay = g * 320; dur = 950; easing = 'cubic-bezier(.1,.7,.3,1)';
    } else if (kind === 'morcegos') { const y = rnd(0.05, 0.5) * H; from = [-s, y, 1]; to = [W + s, y + rnd(-20, 20), 1]; } else if (FALL.has(kind)) { const x = rnd(0, W); from = [x, -s, 1]; to = [x + rnd(-18, 18), H, 1]; } else { const x = rnd(0.15, 0.85) * W; from = [x, H * rnd(0.25, 0.55), 0.6]; to = [x + rnd(-16, 16), -rnd(6, 20), 1]; easing = 'ease-out'; }
    const spin = FALL.has(kind) && kind !== 'codigo' && kind !== 'neve' ? rnd(-260, 260) : 0;
    p.animate([{ transform: `translate(${from[0]}px, ${from[1]}px) scale(${from[2]})`, opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.7 }, { transform: `translate(${to[0]}px, ${to[1]}px) scale(${to[2]}) rotate(${spin}deg)`, opacity: 0 }], { duration: dur, delay, easing, fill: 'both' });
    last = Math.max(last, delay + dur); box.append(p);
  }
  setTimeout(() => box.remove(), last + 60);
}

// Luzinhas: uma troca a cada 0,9 s em vez de animação contínua, que gastaria CPU com a tela parada.
setInterval(() => { if (!document.hidden) document.documentElement.toggleAttribute('data-twk'); }, 900);

// Bipes curtos feitos na hora (sem arquivo de áudio).
let audio = null;
const TUNES = { oi: [660, 880], feliz: [523, 659, 784, 1047], carinho: [784, 988], triste: [392, 311], chute: [420], aviso: [880, 660, 880] };
export function beep(name) {
  try {
    audio = audio || new AudioContext(); if (audio.state === 'suspended') audio.resume();
    (TUNES[name] || TUNES.oi).forEach((f, i) => {
      const t = audio.currentTime + i * 0.09; const o = audio.createOscillator(); const g = audio.createGain();
      o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.16);
    });
  } catch { /* sem saída de áudio */ }
}
