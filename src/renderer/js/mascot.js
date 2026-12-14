// O robô dentro do app: anda pela bancada, reage ao Claude, comemora datas e atende no clique.
// Pausa com a janela oculta; nunca cobre a conversa.
import { h, menu, modal, field, input, seg, toast } from './ui.js';
import { state, go, call, emit } from './store.js';
import { Robot, garland, scene, burst, beep } from './pet/robot.js';
import * as mind from './pet/mind.js';
import { dayKey } from './pet/dates.js';

const SIZES = { s: 0.72, m: 0.9, l: 1.15 };
export const FOCUS_MIN = 25;
export const clock = (iso) => { const s = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// Cuidar dele rende experiência (com teto por dia) e uma reação.
export async function care(robot, kind, pose, ms = 3600) {
  robot.act(pose, ms); robot.speak(mind.careLine(kind === 'lanche' ? pose : kind));
  if (mind.config(state.settings).sounds) beep(kind === 'carinho' ? 'carinho' : 'feliz');
  await call('pet:act', { kind }, { quiet: true }).catch(() => {});
}
export const snack = () => { const hr = new Date().getHours(); return hr >= 11 && hr < 14 ? ['eat', 'Dar um lanche'] : hr >= 19 || hr < 5 ? ['water', 'Dar água'] : ['coffee', 'Dar um café']; };
export const danceMove = () => mind.choose([['dance', 0, 3], ['guitar', 0, 2], ['samba', 0, 2]])[0];
export async function tellReport(robot) { try { robot.speak(mind.reportLine(await call('pet:report')), 7000); robot.act('read', 4200); } catch { /* aviso já exibido */ } }

// Lembrete em duas escolhas: do quê e quando.
export function askReminder() {
  let mins = 30;
  const inp = input('', { placeholder: 'Ex.: ligar para o cliente', attrs: { maxlength: 200 } });
  const time = input('', { type: 'time', attrs: { 'aria-label': 'Horário' } }); const when = h('div');
  const paint = () => when.replaceChildren(seg([{ value: 10, label: '10 min' }, { value: 30, label: '30 min' }, { value: 60, label: '1 h' }, { value: 120, label: '2 h' }, { value: 0, label: 'Às…' }], mins, (v) => { mins = v; paint(); if (!v) time.focus(); }),
    ...(mins ? [] : [h('div', { style: { marginTop: '8px', width: '130px' } }, time)]));
  paint();
  const save = async () => {
    let at = new Date(Date.now() + mins * 60000);
    if (!mins) { const m = /^(\d{2}):(\d{2})$/.exec(time.value); if (!m) { toast('Escolha o horário.', 'warn'); return false; } at = new Date(); at.setHours(+m[1], +m[2], 0, 0); if (at <= new Date()) at.setDate(at.getDate() + 1); }
    try { await call('pet:remind', { text: inp.value, at: at.toISOString() }); } catch { return false; }
    toast(`Combinado. Lembro você às ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}.`); return true;
  };
  const m = modal({ title: 'Novo lembrete', body: h('div', field('Do que devo lembrar?', inp), h('div', { style: { marginTop: '14px' } }, field('Quando?', when))), actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: 'Criar lembrete', kind: 'primary', onClick: save }] });
  inp.addEventListener('keydown', async (e) => { if (e.key === 'Enter' && await save()) m.close(); });
}

// Festa na janela inteira, uma vez por data.
export function party(kind) {
  const box = h('div', { class: 'party', 'aria-hidden': 'true' }); document.body.append(box);
  burst(box, kind, { n: 48, size: 16, ms: 4200 }); setTimeout(() => box.remove(), 7500);
}

// Com a ilha ligada e o app atrás de outra janela, quem toca o som é ela.
const tune = (t) => { const s = state.settings; if (mind.config(s).sounds && (document.hasFocus() || !s['island.enabled'])) beep(t); };

export class Mascot {
  constructor(bench, settings) {
    this.bench = bench;
    this.floor = h('div', { class: 'mascot-floor' }); document.getElementById('app').append(this.floor);
    this.robot = new Robot(); this.root = this.robot.el; this.root.classList.add('mascot');
    this.root.tabIndex = 0; this.root.setAttribute('role', 'button'); this.root.setAttribute('aria-label', 'Robô CLAUDIO: abrir opções');
    // Poses passageiras voltam para o estado certo daqui (trabalhando, esperando, foco), não para "parado".
    this.robot.rest = () => this.rest(); this.robot.afterAct = (ms) => this.schedule(ms + 4000 + Math.random() * 5000);
    this.x = 40; this.sticky = null; this.busy = false; this.waiting = null; this.pet = null; this.clicks = []; this.stroke = { len: 0, at: 0, last: 0 }; this.lastTalk = Date.now();
    this.bind();
    document.addEventListener('visibilitychange', () => { this.robot.pause(document.hidden); if (document.hidden) this.stop(); else { this.newDay(); this.schedule(); } });
    this.configure(settings);
    // A barra lateral some e volta (boas-vindas, modo foco, janela estreita): o robô acompanha.
    new ResizeObserver(() => this.relayout()).observe(bench);
    call('pet:state', null, { quiet: true }).then((s) => { this.setPet(s); setTimeout(() => this.hello(), 1800); }).catch(() => {});
    setInterval(() => this.newDay(), 60000);
  }

  // ---------- aparência ----------
  configure(s) {
    this.cfg = mind.config(s);
    Object.assign(this, { enabled: s['mascot.enabled'] !== false, size: SIZES[s['mascot.size']] || SIZES.m, position: s['mascot.position'] || 'sidebar', reduce: !!s['ui.reduceMotion'] || matchMedia('(prefers-reduced-motion: reduce)').matches });
    this.root.style.setProperty('--ms', this.size); this.robot.setReduce(this.reduce); this.robot.muted = this.cfg.muted; if (this.cfg.muted) this.robot.hush();
    this.root.title = this.cfg.name;
    this.dress(); this.relayout();
  }
  get level() { return this.pet ? this.pet.level : 1; }
  get focusing() { return !!(this.pet && this.pet.focus); }
  dress() {
    const ev = mind.today(this.cfg); this.event = ev;
    this.robot.dress(mind.outfit(this.cfg, { event: ev, level: this.level, focus: this.focusing })); this.robot.battery(this.pet ? this.pet.energy : null);
    const decor = ev && this.enabled && this.position === 'sidebar' ? ev.id : '';
    if (decor === this.decor) return;
    this.decor = decor; this.bench.querySelectorAll('.garland, .pet-scene').forEach((x) => x.remove());
    if (decor) this.bench.prepend(...[scene(ev.scene), garland(ev.garland, 11)].filter(Boolean));
  }
  setPet(s) { this.pet = s; this.dress(); emit('pet', s); }

  // ---------- lugar ----------
  stage() {
    if (!this.enabled) return null;
    // Sem a barra lateral (recolhida, janela estreita ou modo foco) ele some em vez de cobrir a conversa.
    if (this.position === 'sidebar') return this.bench.offsetParent !== null && this.bench.clientWidth > 120 ? { el: this.bench, kind: 'sidebar' } : null;
    return { el: this.floor, kind: this.position === 'rodape' ? 'rodape' : 'canto' };
  }
  relayout() {
    const st = this.stage();
    this.floor.className = `mascot-floor ${st ? st.kind : ''}`;
    if (!st) { this.root.remove(); this.stop(); return; }
    if (this.root.parentNode !== st.el) st.el.append(this.root);
    this.kind = st.kind; const max = this.maxX();
    this.moveTo(this.kind === 'canto' ? max : Math.min(Math.max(8, this.x), max));
    this.schedule();
  }
  maxX() { const el = this.root.parentNode; return Math.max(8, (el ? el.clientWidth : 200) - 64 * this.size - 8); }
  moveTo(x, secs = 0) {
    this.x = x; this.root.style.transition = secs ? `left ${secs}s linear` : 'none'; this.root.style.left = `${x}px`;
    if (this.kind === 'sidebar') this.root.style.setProperty('--say-x', `${Math.round(8 - x)}px`); // o balão cabe na barra
  }

  // ---------- rotina ----------
  stop() { clearTimeout(this.timer); this.timer = null; }
  schedule(delay) { this.stop(); if (this.enabled && !document.hidden) this.timer = setTimeout(() => this.tick(), delay ?? 5000 + Math.random() * 7000); }
  rest() { this.robot.pose(this.sticky || (this.busy ? 'work' : this.focusing ? 'focus' : 'idle')); }
  talk(text) { this.lastTalk = Date.now(); this.robot.speak(text); }

  tick() {
    if (this.busy || this.sticky || this.held || this.focusing) { this.robot.blink(); this.schedule(); return; }
    const a = mind.choose(mind.idleActs(this.cfg, { level: this.level, energy: this.pet && this.pet.energy, canWalk: this.kind !== 'canto', reduce: this.reduce }));
    if (!a) { this.robot.blink(); this.schedule(); return; }
    if (a[0] === 'walk') this.walk(); else { this.robot.act(a[0], a[1]); if (this.event && this.event.fx && a[0] === this.event.act) this.robot.fx(this.event.fx, { n: 10 }); }
    // Fala pouco: no máximo uma vez a cada 15 minutos por conta própria.
    if (a[0] !== 'sleep' && Date.now() - this.lastTalk > 15 * 60000 && Math.random() < 0.4) this.talk(mind.energyLine(this.pet && this.pet.energy) || mind.smallTalk(this.cfg));
  }

  walk(target) {
    const max = this.maxX(); let to = target ?? 8 + Math.random() * (max - 8);
    if (Math.abs(to - this.x) < 24) to = this.x > max / 2 ? 8 : max;
    const secs = Math.max(0.8, Math.abs(to - this.x) / 38);
    this.robot.pose('walk', { left: to < this.x });
    requestAnimationFrame(() => this.moveTo(to, secs));
    clearTimeout(this.walkTimer);
    this.walkTimer = setTimeout(() => {
      this.root.style.transition = 'none'; this.root.classList.remove('face-left');
      if (this.robot.mode === 'walk') this.rest();
      if (this.kind === 'rodape' && this.overControl() && (this.walkTries = (this.walkTries || 0) + 1) < 4) { this.walk(); return; }
      this.walkTries = 0; this.schedule();
    }, secs * 1000 + 60);
  }
  // No rodapé, o robô não para em cima de botões ou campos.
  overControl() {
    const r = this.root.getBoundingClientRect(); this.root.style.visibility = 'hidden';
    const under = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height * 0.4); this.root.style.visibility = '';
    return under.some((el) => el.matches && el.matches('button, a, input, textarea, select, [role="button"], .composer, .msg-actions'));
  }

  // ---------- datas ----------
  async hello() {
    if (!this.enabled || document.hidden) return; // escondido, quem cumprimenta é a ilha
    this.day = dayKey(new Date());
    const r = await call('pet:hello', null, { quiet: true }).catch(() => null); if (!r) return;
    this.setPet(r.state);
    if (!r.first || this.busy || this.sticky) return;
    const ev = this.event; this.talk(mind.greeting(this.cfg, { streak: r.state.streak })); this.robot.act(mind.helloPose(ev), 4200);
    tune('oi');
    if (ev && ev.fx && !this.reduce) { if (ev.isDay) party(ev.fx); else this.robot.fx(ev.fx, { n: 12 }); }
  }
  // App aberto de um dia para o outro: troca a roupa e cumprimenta.
  newDay() { if (this.pet && this.day !== dayKey(new Date()) && !document.hidden) { this.dress(); this.hello(); } }

  // ---------- reações ao Claude ----------
  onRun(ev) {
    if (!this.enabled || !this.cfg.b.reagir) return;
    if (ev.type === 'start') { this.sticky = null; this.waiting = null; this.busy = true; this.robot.pose('work'); this.schedule(); }
    else if (ev.type === 'phase' && this.busy) { const p = mind.PHASE_POSE[ev.phase] || 'work'; if (this.robot.mode !== p) this.robot.pose(p); }
    else if (ev.type === 'done') {
      this.busy = state.activeRuns.length > 0;
      const seeing = state.openConversation === ev.conversationId; // quem está na conversa já viu: o robô só se mexe
      const say = (t, sound) => { if (seeing) return; this.robot.speak(t); tune(sound); };
      if (ev.status === 'success') { this.robot.act('celebrate', 2600); if (this.event && this.event.fx) this.robot.fx(this.event.fx, { n: 12 }); say('Pronto!', 'feliz'); }
      else if (ev.status === 'waiting_permission' || ev.status === 'waiting_answer') { this.sticky = 'wait'; this.waiting = ev.conversationId; this.rest(); say(ev.status === 'waiting_answer' ? 'Tenho uma pergunta para você.' : 'Preciso da sua autorização.', 'aviso'); }
      else if (ev.status === 'error') { this.waiting = ev.conversationId; this.robot.act('worried', 4500); say('Algo deu errado. Clique para ver.', 'triste'); }
      else this.rest();
    }
  }
  react(kind) { if (this.enabled && this.cfg.b.reagir) this.robot.act(kind, 4000); }

  // Nível, foco e lembretes (vêm do processo principal).
  onPet(ev) {
    const had = this.focusing; this.setPet(ev.state);
    if (!this.enabled) return;
    if (ev.type === 'level') { const got = mind.unlockedAt(ev.level); this.robot.act('celebrate', 3200); this.robot.fx('confete', { n: 16 }); this.talk(`Subi para o nível ${ev.level}!${got.length ? ` Liberou: ${got.join(', ')}.` : ''}`); tune('feliz'); }
    else if (ev.type === 'focus') { this.rest(); if (this.focusing) this.robot.speak(`Foco de ${ev.state.focus.minutes} minutos. Eu marco o tempo e fico quietinho.`); else if (had) this.robot.speak('Foco encerrado. Tudo bem!'); }
    else if (ev.type === 'focus-end') { this.robot.act('stretch', 2400); this.talk('Foco concluído! Levanta, estica e bebe uma água.'); tune('feliz'); }
    else if (ev.type === 'reminder') { this.robot.act('wave', 4000); this.lastTalk = Date.now(); this.robot.speak(`Lembrete: ${ev.text}`, 12000); tune('aviso'); }
  }

  // ---------- mouse ----------
  bind() {
    const el = this.root; let frame = 0; let down = null;
    document.addEventListener('pointermove', (e) => { if (!frame && this.enabled && !document.hidden) frame = requestAnimationFrame(() => { frame = 0; this.robot.gaze(e.clientX, e.clientY); }); }, { passive: true });
    // Esfregar o mouse em cima dele é carinho.
    el.addEventListener('pointermove', (e) => {
      if (down) { this.drag(e, down); return; }
      const now = Date.now(); const s = this.stroke; if (now - s.at > 500) s.len = 0; s.at = now; s.len += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (s.len > 320 && !this.busy && !this.sticky && now - s.last > 6000) { s.len = 0; s.last = now; care(this.robot, 'carinho', 'love', 3000); }
    });
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) { down = { x: e.clientX, y: e.clientY, left: this.x, moved: false, dy: 0 }; el.setPointerCapture(e.pointerId); } });
    const up = (e) => { const d = down; down = null; if (!d) return; if (d.moved) this.drop(d); else if (e.type === 'pointerup') this.onClick(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.openMenu(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onClick(); } });
  }
  // Dá para pegar o robô no colo e soltar em outro canto.
  drag(e, d) {
    const dx = e.clientX - d.x; const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      d.moved = true; this.held = true; this.stop(); clearTimeout(this.walkTimer); clearTimeout(this.robot.modeTimer);
      this.root.classList.remove('face-left'); this.root.style.transition = 'none'; this.robot.hush(); this.robot.pose('held'); this.root.classList.add('held');
    }
    d.dy = Math.min(0, dy); this.x = Math.min(Math.max(4, d.left + dx), this.maxX());
    this.root.style.left = `${this.x}px`; this.root.style.transform = `translateY(${d.dy}px) rotate(${Math.max(-12, Math.min(12, e.movementX * 1.5))}deg)`;
  }
  drop(d) {
    const high = Math.abs(d.dy); this.held = false; this.root.style.transform = '';
    const land = () => { this.root.classList.remove('held'); this.moveTo(this.x); if (high > 220) { this.robot.act('dizzy', 2600); this.robot.speak('Uau! De novo?'); } else this.robot.act('hop', 1000); };
    if (this.reduce) { land(); return; }
    this.root.animate([{ transform: `translateY(${d.dy}px)`, easing: 'cubic-bezier(.5,0,1,.6)' }, { transform: 'translateY(0)', offset: 0.62, easing: 'ease-out' }, { transform: `translateY(${-Math.min(16, high * 0.12)}px)`, offset: 0.8, easing: 'ease-in' }, { transform: 'translateY(0)' }], { duration: Math.min(620, 180 + high * 1.4) }).onfinish = land;
  }

  onClick() {
    const run = state.activeRuns[0];
    if (this.waiting || run) { const c = this.waiting || run.conversationId; this.waiting = null; this.sticky = null; if (!run) this.rest(); go('chat', { c }); return; }
    this.openMenu();
  }
  openMenu() {
    const now = Date.now(); this.clicks = [...this.clicks.filter((t) => now - t < 3000), now]; const r = this.robot;
    if (this.clicks.length >= 3) { this.clicks = []; r.act('dizzy', 3000); r.speak('Opa, opa! Fiquei tonto.'); return; }
    const [pose, label] = snack(); const f = this.pet && this.pet.focus;
    if (!f) r.act('wave', 1800);
    menu(this.root, [
      { header: `${this.cfg.name}, nível ${this.level}` },
      { label: 'Fazer carinho', icon: 'heart', onClick: () => care(r, 'carinho', 'love', 3000) }, { label, icon: 'cup', onClick: () => care(r, 'lanche', pose, 5200) },
      { label: 'Dançar', icon: 'music', onClick: () => care(r, 'danca', danceMove(), 5200) }, { label: 'Brincar', icon: 'ball', onClick: () => go('robo', { jogo: '1' }) }, { sep: true },
      { label: f ? `Parar foco (${clock(f.endsAt)})` : `Foco de ${FOCUS_MIN} min`, icon: 'clock', onClick: () => call('pet:focus', { minutes: f ? 0 : FOCUS_MIN }).catch(() => {}) },
      { label: 'Criar lembrete', icon: 'bell', onClick: askReminder }, { label: 'Como foi o dia?', icon: 'chart', onClick: () => tellReport(r) }, { label: 'Me dá uma dica', icon: 'info', onClick: () => { r.act('think', 3600); r.speak(mind.tip()); } }, { sep: true },
      { label: 'Roupas, datas e mais', icon: 'bot', onClick: () => go('robo') }], { width: 236 });
  }
}
