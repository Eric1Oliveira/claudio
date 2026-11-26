// Mascote: o robô de bancada do CLAUDIO. Animações só em transform/opacity; pausa com a janela oculta.
import { h } from './ui.js';
import { state, go } from './store.js';

const NS = 'http://www.w3.org/2000/svg';
const SIZES = { s: 0.72, m: 0.9, l: 1.15 };
const IDLE_LINES = ['Tudo calmo por aqui.', 'Contexto enxuto, conta feliz.', 'Me chama no Chat quando precisar.', 'Revisei as ferramentas. Prontas.', 'Cache quente economiza tokens.', 'Bancada organizada.'];

const SVG = `
<ellipse class="b-shadow" cx="32" cy="77" rx="15" ry="2.6"/>
<g class="b-all">
  <g class="b-leg b-leg-l"><rect class="b-limb" x="22.5" y="59" width="7" height="12" rx="3.5"/><rect class="b-foot" x="20.5" y="68.5" width="11" height="5" rx="2.5"/></g>
  <g class="b-leg b-leg-r"><rect class="b-limb" x="34.5" y="59" width="7" height="12" rx="3.5"/><rect class="b-foot" x="32.5" y="68.5" width="11" height="5" rx="2.5"/></g>
  <g class="b-arm b-arm-l"><rect class="b-limb" x="10" y="45" width="6" height="14" rx="3"/></g>
  <g class="b-arm b-arm-r"><rect class="b-limb" x="48" y="45" width="6" height="14" rx="3"/>
    <g class="b-wrench"><rect x="49.6" y="56" width="2.8" height="10" rx="1.2"/><path d="M48 66.5a3.4 3.4 0 1 0 6 0l-1.3 1.2h-3.4z"/></g></g>
  <rect class="b-torso" x="17" y="42.5" width="30" height="19" rx="7"/>
  <rect class="b-plate" x="22" y="47" width="20" height="10" rx="3"/>
  <circle class="b-core" cx="32" cy="52" r="2.6"/>
  <g class="b-head">
    <line class="b-ant" x1="32" y1="11.5" x2="32" y2="5.5"/>
    <circle class="b-bulb" cx="32" cy="4.2" r="3"/>
    <rect class="b-ear" x="4" y="22" width="5" height="11" rx="2"/>
    <rect class="b-ear" x="55" y="22" width="5" height="11" rx="2"/>
    <rect class="b-shell" x="8" y="11" width="48" height="32" rx="13"/>
    <rect class="b-screen" x="13" y="16" width="38" height="22" rx="8"/>
    <g class="b-eyes"><rect class="b-eye" x="21" y="21.5" width="6" height="11" rx="3"/><rect class="b-eye" x="37" y="21.5" width="6" height="11" rx="3"/></g>
    <g class="b-happy"><path d="M20.5 29.5q3.5-5 7 0"/><path d="M36.5 29.5q3.5-5 7 0"/></g>
    <g class="b-brows"><path d="M20 19.6l6.5 2.2"/><path d="M44 19.6l-6.5 2.2"/></g>
  </g>
</g>
<path class="b-sweat" d="M56.5 15c2.4 3.4 2.4 5.6 0 6.6-2.4-1-2.4-3.2 0-6.6z"/>
<g class="b-zzz"><text x="50" y="12">z</text><text x="56" y="5">z</text></g>
<g class="b-sparks"><path d="M6 14l1.2 2.8L10 18l-2.8 1.2L6 22l-1.2-2.8L2 18l2.8-1.2z"/><path d="M57 30l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1z"/><path d="M50 2l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8z"/></g>
<g class="b-q"><rect x="44" y="-2" width="18" height="15" rx="5"/><text x="53" y="9.5" text-anchor="middle">?</text></g>`;

export class Mascot {
  constructor(bench, settings) {
    this.bench = bench;
    this.floor = h('div', { class: 'mascot-floor' });
    document.getElementById('app').append(this.floor);
    this.root = h('div', { class: 'mascot', role: 'img', 'aria-label': 'Robô CLAUDIO', title: 'CLAUDIO' });
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 -4 64 84');
    svg.setAttribute('class', 'bot');
    svg.innerHTML = SVG; // conteúdo fixo do próprio app, sem dados externos
    this.inner = h('div', { class: 'mascot-inner' }, svg);
    this.say = h('div', { class: 'mascot-say', 'aria-live': 'polite' });
    this.root.append(this.say, this.inner);
    this.root.addEventListener('click', () => this.onClick());
    this.x = 40; this.mode = 'idle'; this.sticky = null; this.busy = false; this.timer = null;
    document.addEventListener('visibilitychange', () => this.setPaused(document.hidden));
    this.configure(settings);
  }

  configure(s) {
    this.cfg = {
      enabled: s['mascot.enabled'] !== false, size: SIZES[s['mascot.size']] || SIZES.m, position: s['mascot.position'] || 'sidebar',
      muted: !!s['mascot.muted'], b: { andar: true, ferramentas: true, descansar: true, aleatorio: true, reagir: true, ...(s['mascot.behaviors'] || {}) },
      reduce: !!s['ui.reduceMotion'] || matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
    this.root.style.setProperty('--ms', this.cfg.size);
    this.relayout();
  }

  stage() {
    if (!this.cfg.enabled) return null;
    const pos = this.cfg.position;
    if (pos === 'sidebar' && this.bench.offsetParent !== null && this.bench.clientWidth > 120) return { el: this.bench, kind: 'sidebar' };
    return { el: this.floor, kind: pos === 'rodape' ? 'rodape' : 'canto' };
  }

  relayout() {
    const st = this.stage();
    this.floor.className = `mascot-floor ${st ? st.kind : ''}`;
    if (!st) { this.root.remove(); this.stop(); return; }
    if (this.root.parentNode !== st.el) st.el.append(this.root);
    this.kind = st.kind;
    const max = this.maxX();
    this.x = this.kind === 'canto' ? max : Math.min(Math.max(8, this.x), max);
    this.root.style.transition = 'none';
    this.root.style.left = this.x + 'px';
    this.schedule();
  }

  width() { return 64 * this.cfg.size; }
  maxX() { const el = this.root.parentNode; return Math.max(8, (el ? el.clientWidth : 200) - this.width() - 8); }

  setPaused(p) { this.root.classList.toggle('paused', p); if (p) this.stop(); else this.schedule(); }
  stop() { clearTimeout(this.timer); this.timer = null; }

  schedule(delay) {
    this.stop();
    if (!this.cfg.enabled || document.hidden) return;
    this.timer = setTimeout(() => this.tick(), delay ?? 4000 + Math.random() * 6000);
  }

  setMode(mode, ms) {
    this.mode = mode;
    const keepFace = this.root.classList.contains('face-left');
    this.root.className = `mascot is-${mode}${keepFace ? ' face-left' : ''}${document.hidden ? ' paused' : ''}`;
    if (ms) { clearTimeout(this.modeTimer); this.modeTimer = setTimeout(() => { if (this.mode === mode) { this.setMode(this.sticky || 'idle'); this.schedule(); } }, ms); }
  }

  tick() {
    if (this.busy || this.sticky) { this.schedule(); return; }
    const b = this.cfg.b;
    const options = [];
    if (b.andar && this.kind !== 'canto' && !this.cfg.reduce) options.push('walk', 'walk');
    if (b.ferramentas) options.push('tinker');
    if (b.descansar) options.push('sit');
    if (b.aleatorio) options.push('look', 'hop');
    if (!options.length) { this.schedule(); return; }
    const pick = options[Math.floor(Math.random() * options.length)];
    if (pick === 'walk') this.walk();
    else if (pick === 'tinker') { this.setMode('tinker', 5200); this.schedule(6500); }
    else if (pick === 'sit') { this.setMode('sit'); this.timer = setTimeout(() => { if (this.mode === 'sit') { this.setMode('sleep', 7000); } this.schedule(9000); }, 6000); }
    else if (pick === 'look') { this.setMode('look', 2600); this.schedule(3600); }
    else { this.setMode('hop', 900); this.schedule(2500); }
  }

  walk(target) {
    const max = this.maxX();
    let to = target ?? 8 + Math.random() * (max - 8);
    if (Math.abs(to - this.x) < 24) to = this.x > max / 2 ? 8 : max;
    const dist = Math.abs(to - this.x);
    const secs = Math.max(0.8, dist / 38);
    this.root.classList.toggle('face-left', to < this.x);
    this.setMode('walk');
    this.root.style.transition = `left ${secs}s linear`;
    requestAnimationFrame(() => { this.root.style.left = to + 'px'; });
    this.x = to;
    clearTimeout(this.walkTimer);
    this.walkTimer = setTimeout(() => {
      this.root.style.transition = 'none';
      if (this.mode === 'walk') this.setMode(this.sticky || 'idle');
      if (this.kind === 'rodape' && this.overControl() && (this.walkTries = (this.walkTries || 0) + 1) < 4) { this.walk(); return; }
      this.walkTries = 0;
      this.schedule();
    }, secs * 1000 + 60);
  }

  // No rodapé, o robô não para em cima de botões ou campos.
  overControl() {
    const r = this.root.getBoundingClientRect();
    this.root.style.visibility = 'hidden';
    const under = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height * 0.4);
    this.root.style.visibility = '';
    return under.some((el) => el.matches && el.matches('button, a, input, textarea, select, [role="button"], .composer, .msg-actions'));
  }

  onRun(ev) {
    if (!this.cfg.enabled || !this.cfg.b.reagir) return;
    if (ev.type === 'start') { this.sticky = null; this.busy = true; this.setMode('work'); }
    else if (ev.type === 'phase' && this.busy) {
      if (ev.phase === 'editando') this.setMode('tinker');
      else if (ev.phase === 'executando') this.setMode('work');
      else if (ev.phase === 'lendo' || ev.phase === 'pesquisando') this.setMode('scan');
      else if (this.mode !== 'work') this.setMode('work');
    } else if (ev.type === 'done') {
      const still = state.activeRuns.length > 0;
      this.busy = still;
      if (ev.status === 'success') { this.setMode('celebrate', 2600); this.speak('Pronto!'); }
      else if (ev.status === 'waiting_permission') { this.sticky = 'wait'; this.setMode('wait'); this.speak('Preciso da sua autorização.'); }
      else if (ev.status === 'error') { this.setMode('worried', 4500); this.speak('Algo deu errado. Veja no Chat.'); }
      else this.setMode('idle');
      this.schedule(5000);
    }
  }

  react(kind) { if (this.cfg.enabled && this.cfg.b.reagir) this.setMode(kind, 4000); }

  speak(text) {
    if (this.cfg.muted || !text) return;
    this.say.textContent = text;
    this.say.classList.add('on');
    clearTimeout(this.sayTimer);
    this.sayTimer = setTimeout(() => this.say.classList.remove('on'), 2600);
  }

  onClick() {
    if (this.sticky === 'wait') { this.sticky = null; const r = state.activeRuns[0]; go('chat', r ? { c: r.conversationId } : {}); this.setMode('idle'); return; }
    if (this.busy) { this.speak('Trabalhando nisso…'); this.setMode('hop', 900); return; }
    const reactions = ['wave', 'hop', 'celebrate'];
    this.setMode(reactions[Math.floor(Math.random() * reactions.length)], 1800);
    this.speak(IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)]);
    this.schedule(4000);
  }
}
