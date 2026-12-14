// Ilha: mostra em uma linha o que o CLAUDIO está fazendo e, ao passar o mouse, abre os atalhos.
import { h, icon, mount, fmt } from './ui.js';
import { PHASE } from './widgets.js';
import { Robot, headIcon, garland, scene, beep } from './pet/robot.js';
import * as mind from './pet/mind.js';
import { dayKey } from './pet/dates.js';

const root = document.getElementById('island');
const compact = document.getElementById('compact');
const full = document.getElementById('full');
const decor = document.getElementById('decor'); const visitor = document.getElementById('visitor');
const OPEN_AFTER = 160; const CLOSE_AFTER = 320; // passar de raspão não abre; escapar um pouco não fecha

let S = null;
let open = false; let view = 'main'; let flash = null; let git = null; let error = '';
let over = false; let interactive = false; let timer = null; let drag = null;

const ask = (channel, payload) => window.claudio.invoke(channel, payload);
const level = (p) => (p >= 0.9 ? 'err' : p >= 0.7 ? 'warn' : '');
const elapsed = () => (S && S.run ? fmt.dur(Date.now() - Date.parse(S.run.startedAt)) : '');
const phaseLabel = (r) => (PHASE[r.phase] || PHASE.pensando).label;

// ---------- robô ----------
// Três aparições do mesmo personagem: a cabeça na barrinha, o corpo na ilha aberta e a visita no balanço.
const pal = new Robot({ scale: 0.5 }); const guest = new Robot({ scale: 0.6 }); const star = new Robot({ scale: 1.4 });
guest.rest = () => guest.pose('swing'); guest.rest();
visitor.append(h('div', { class: 'swing' }, h('i', { class: 'rope l' }), h('i', { class: 'rope r' }), h('i', { class: 'seat' }), guest.el), guest.sayEl); // o balão fica fora do balanço, parado
let look = {}; let event = null; let said = ''; let decorKey = ''; let visitTimer = null; let onGuest = null; let lastVisit = Date.now(); let greeted = ''; let later = null;
const cfg = () => mind.config(S.mascot); const lives = () => S.mascot['mascot.enabled'] !== false; const visits = () => lives() && S.mascot['mascot.island'] !== false;
const tune = (t) => { if (cfg().sounds && !S.front) beep(t); }; // com o app na frente, quem toca é ele

function dress() {
  event = lives() ? mind.today(cfg()) : null;
  look = lives() ? mind.outfit(cfg(), { event, level: S.pet.level, focus: !!S.pet.focus }) : {};
  for (const r of [pal, guest, star]) { r.dress(look); r.battery(S.pet.energy); r.setReduce(S.reduceMotion); }
  guest.muted = cfg().muted;
  const key = visits() && event && event.garland ? `${event.garland}${open}` : '';
  if (key !== decorKey) { decorKey = key; decor.replaceChildren(...(key ? [garland(event.garland, open ? 15 : 5)] : [])); }
}
const bot = (mood = '') => h('span', { class: `head ${mood}`, ...(look.hat ? { 'data-hat': '' } : {}) }, headIcon(look));

// Ele só vem à ilha quando você não está com o CLAUDIO na frente (lá ele já está na barra lateral).
// Recado que chega com a ilha aberta espera ela fechar.
function visit(pose, opts = {}) {
  if (!S || !visits() || S.front) return;
  if (open || drag) { if (opts.text) later = [pose, opts]; return; }
  const { text = '', ms = 6000, fx = '', click = null } = opts;
  clearTimeout(visitTimer); lastVisit = Date.now(); onGuest = click;
  visitor.classList.add('down');
  setTimeout(() => { if (pose) guest.act(pose, Math.min(ms, 4200)); if (text) guest.speak(text, ms - 500); if (fx) guest.fx(fx, { n: 12 }); }, 650);
  visitTimer = setTimeout(leave, ms + 700);
}
function leave() { clearTimeout(visitTimer); visitor.classList.remove('down'); guest.hush(); onGuest = null; }
guest.el.addEventListener('click', () => { if (onGuest) { const f = onGuest; leave(); f(); } else care('carinho', 'love', guest); });

async function care(kind, pose, who = star) {
  who.act(pose, 4000); const line = mind.careLine(kind === 'lanche' ? pose : kind); tune(kind === 'carinho' ? 'carinho' : 'feliz');
  if (who === guest) { who.speak(line); clearTimeout(visitTimer); visitTimer = setTimeout(leave, 5000); } else tell(line);
  try { await ask('pet:act', { kind }); } catch { /* sem experiência desta vez */ }
}
let sayTimer = null;
function tell(text) { said = text; const el = full.querySelector('.p-say'); if (el) el.textContent = text; clearTimeout(sayTimer); sayTimer = setTimeout(() => { said = ''; const e2 = full.querySelector('.p-say'); if (e2) e2.textContent = ''; }, 5000); }
const left = (iso) => { const s = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function petView() {
  const f = S.pet.focus; const hr = new Date().getHours(); const snack = hr >= 11 && hr < 14 ? ['eat', 'Lanche'] : hr >= 19 || hr < 5 ? ['water', 'Água'] : ['coffee', 'Café'];
  const a = (ic, label, fn, on) => h('button', { class: ['act', on && 'on'], onclick: fn }, icon(ic), label);
  mount(full, h('div', { class: 'f-head' }, h('div', { class: 'grow' }, h('b', { class: 'f-project' }, cfg().name), h('div', { class: 'f-state ellipsis' }, `${mind.titleOf(S.pet.level)}, nível ${S.pet.level}`)), iconBtn('x', 'Voltar', () => show('main'))),
    h('div', { class: 'p-stage' }, event ? [garland(event.garland, 15), scene(event.scene)] : null, star.el), h('div', { class: 'p-say' }, said),
    h('div', { class: 'acts' }, a('heart', 'Carinho', () => care('carinho', 'love')), a('cup', snack[1], () => care('lanche', snack[0])), a('music', 'Dançar', () => care('danca', mind.choose([['dance', 0, 3], ['guitar', 0, 2], ['samba', 0, 2]])[0]))),
    h('div', { class: 'acts' }, h('button', { class: ['act', f && 'on'], onclick: () => act('pet:focus', { minutes: f ? 0 : 25 }) }, icon('clock'), f ? ['Parar foco ', h('span', { class: 'num', dataset: { focus: '' } }, left(f.endsAt))] : 'Foco de 25 min'), a('bot', 'Roupas e jogos', () => go({ view: 'robo' }))));
}
star.el.addEventListener('click', () => care('carinho', 'love'));

function ring(pct) {
  const c = 2 * Math.PI * 6;
  return h('svg', { class: `ring ${level(pct)}`, viewBox: '0 0 16 16' }, h('circle', { class: 't', cx: 8, cy: 8, r: 6 }),
    h('circle', { class: 'v', cx: 8, cy: 8, r: 6, 'stroke-dasharray': c, 'stroke-dashoffset': c * (1 - Math.max(0.03, pct)) }));
}

const askLabel = (a) => (a.kind === 'permissao' ? 'O Claude pede autorização' : a.count > 1 ? `O Claude tem ${a.count} perguntas` : 'O Claude tem uma pergunta');

// ---------- compacta ----------
function renderCompact() {
  const u = S.usage && S.usage.session;
  if (flash) mount(compact, h('span', { class: flash.ok ? 'good' : 'bad' }, icon(flash.ok ? 'check' : 'alert')), h('span', { class: 'c-label ellipsis' }, flash.ok ? 'Pronto' : 'Parou com erro'), h('span', { class: 'c-side c-label ellipsis' }, flash.title));
  else if (S.ask) mount(compact, bot('alert'), h('span', { class: 'c-label ellipsis' }, askLabel(S.ask)), h('span', { class: 'count' }, S.ask.kind === 'permissao' ? '!' : '?'));
  else if (S.run) mount(compact, bot('work'), h('span', { class: 'c-label ellipsis' }, phaseLabel(S.run)), h('span', { class: 'c-side num', dataset: { elapsed: '' } }, elapsed()));
  else if (S.pet.focus) mount(compact, bot(), h('span', { class: 'c-label' }, 'Foco'), h('span', { class: 'c-side num', dataset: { focus: '' } }, left(S.pet.focus.endsAt)));
  else mount(compact, bot(), h('span', { class: 'c-label ellipsis' }, S.project ? S.project.name : 'CLAUDIO'), u ? [ring(u.pct), h('span', { class: 'c-side num' }, fmt.pct(u.pct))] : null);
}

// ---------- aberta ----------
const tile = (ic, title, sub, onClick, disabled) => h('button', { class: 'tile', disabled, onclick: onClick }, icon(ic), h('b', title), h('small', { class: 'ellipsis' }, sub));

function usageBlock() {
  const u = S.usage;
  if (!u) return h('button', { class: 'usage none', onclick: () => go({ view: 'consumo' }) }, 'Limite da assinatura: sem leitura agora. Ver consumo');
  const one = (label, l) => l && h('div', h('div', { class: 'u-top' }, h('span', label), h('b', { class: 'num' }, fmt.pct(l.pct))), h('div', { class: 'bar' }, h('i', { class: level(l.pct), style: { width: `${Math.max(2, l.pct * 100)}%` } })),
    h('small', l.resetsAt ? `Volta ${fmt.rel(l.resetsAt)}` : ''));
  return h('button', { class: 'usage', title: 'Ver consumo', onclick: () => go({ view: 'consumo' }) }, one('Agora (5 h)', u.session), one('Semana', u.week));
}

function gitBlock() {
  if (!git) return null;
  if (git.loading) return h('div', { class: 'git' }, 'Lendo o git…');
  if (!git.ok) return h('div', { class: 'git' }, git.text);
  const sync = [git.ahead && `${git.ahead} para enviar`, git.behind && `${git.behind} para baixar`].filter(Boolean).join(' · ');
  return h('div', { class: 'git' }, h('b', git.branch), ` · ${git.count ? `${git.count} arquivo${git.count > 1 ? 's' : ''} com mudanças` : 'tudo salvo'}${sync ? ' · ' + sync : ''}`,
    git.files.length ? h('ul', git.files.map((f) => h('li', h('span', f.state), h('div', { class: 'ellipsis' }, f.path)))) : null);
}

function renderFull() {
  if (view === 'pet') { petView(); return; }
  if (view === 'projects') {
    mount(full, h('div', { class: 'f-head' }, h('div', { class: 'grow' }, h('b', { class: 'f-project' }, 'Trocar projeto')), iconBtn('x', 'Voltar', () => show('main'))),
      h('div', { class: 'list' }, S.projects.map((p) => h('button', { class: 'row', onclick: () => act('projects:setActive', { projectId: p.id }, () => { git = null; show('main'); }) }, h('span', { class: 'grow ellipsis' }, p.name), S.project && p.id === S.project.id ? icon('check') : null))));
    return;
  }
  const r = S.run; const last = S.last; const a = S.ask;
  const paused = !r && last && last.status === 'cancelled';
  mount(full,
    h('div', { class: 'f-head' }, h('button', { class: 'f-pal', title: 'Brincar com o robô', 'aria-label': 'Brincar com o robô', onclick: () => show('pet') }, pal.el),
      h('div', { class: 'grow' }, h('button', { class: 'f-project', title: 'Trocar projeto', onclick: () => show('projects') }, h('span', { class: 'ellipsis' }, S.project ? S.project.name : 'Escolher projeto'), icon('chevron-down')),
        h('div', { class: 'f-state ellipsis' }, a ? 'Esperando você' : r ? 'Trabalhando' : S.pet.focus ? ['Em foco: ', h('span', { class: 'num', dataset: { focus: '' } }, left(S.pet.focus.endsAt))] : event ? mind.countdown(cfg()) : 'Pronto para começar')),
      S.moved ? iconBtn('refresh', 'Voltar para o centro', () => act('island:center')) : null,
      iconBtn('external', 'Abrir o CLAUDIO', () => go({})),
      iconBtn('x', 'Esconder a ilha (volta em Configurações ou na bandeja)', () => ask('island:hide'))),
    a ? h('button', { class: 'call', onclick: () => go({ view: 'chat', conversationId: a.conversationId }) }, h('div', { class: 'grow' }, h('b', askLabel(a)), h('span', { class: 'ellipsis' }, a.text || a.title)), icon('chevron-right')) : null,
    r ? h('div', { class: 'run' }, h('span', { class: 'led' }), h('div', { class: 'grow' }, h('b', { class: 'ellipsis' }, r.detail && !['pensando', 'escrevendo', 'finalizando', 'perguntando'].includes(r.phase) ? r.detail : phaseLabel(r)),
      h('small', { class: 'ellipsis num' }, h('span', { dataset: { elapsed: '' } }, elapsed()), ` · ${r.project}${r.count > 1 ? ` · mais ${r.count - 1}` : ''}`)),
    h('button', { class: 'pill', onclick: () => act('run:cancel', { runId: r.runId }) }, icon('stop'), 'Pausar')) : null,
    h('div', { class: 'tiles' },
      paused ? tile('play', 'Retomar tarefa pausada', last.title, () => act('run:resume', { conversationId: last.id }))
        : tile('history', 'Continuar conversa', last ? last.title : 'Nenhuma ainda', () => go({ view: 'chat', conversationId: last.id }), !last),
      tile('plus', 'Nova conversa', S.project ? `em ${S.project.name}` : 'Escolha um projeto', () => go({ view: 'chat', newConversation: true }))),
    usageBlock(),
    h('div', { class: 'acts' },
      h('button', { class: ['act', git && 'on'], disabled: !S.project, onclick: toggleGit }, icon('git'), 'Git'),
      h('button', { class: ['act', S.economy && 'on'], disabled: !S.project, title: 'Menos contexto e só ferramentas de leitura e edição, para gastar menos', onclick: () => act('projects:toggleEconomy', { projectId: S.project.id }) }, icon('leaf'), S.economy ? 'Econômico ligado' : 'Modo econômico'),
      h('button', { class: 'act', onclick: () => show('projects') }, icon('folder'), 'Projetos')),
    gitBlock(),
    error ? h('div', { class: 'err-line' }, error) : null);
}

const iconBtn = (ic, title, onClick) => h('button', { class: 'f-ico', title, 'aria-label': title, onclick: onClick }, icon(ic));

async function toggleGit() {
  if (git) { git = null; render(); return; }
  git = { loading: true }; render();
  try { git = await ask('island:git'); } catch (e) { git = { ok: false, text: clean(e) }; }
  render();
}

const clean = (e) => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
async function act(channel, payload, after) {
  error = '';
  try { await ask(channel, payload); S = await ask('island:state'); if (after) after(); }
  catch (e) { error = clean(e); }
  render();
}
function go(target) { setOpen(false); ask('island:open', target).catch(() => {}); }
function show(v) { view = v; render(); }

// ---------- tamanho ----------
function render() {
  if (!S) return;
  document.body.classList.toggle('calm', S.reduceMotion);
  root.classList.toggle('asking', !!S.ask && !flash);
  dress();
  const mood = S.ask ? 'wait' : S.run ? mind.PHASE_POSE[S.run.phase] || 'work' : S.pet.focus ? 'focus' : 'idle'; if (pal.mode !== mood) pal.pose(mood);
  renderCompact();
  if (open) renderFull();
  layout();
}
function layout() {
  root.classList.toggle('open', open);
  full.setAttribute('aria-hidden', String(!open));
  document.body.style.setProperty('--w', `${(open ? 400 : compact.offsetWidth) + 2}px`);
  document.body.style.setProperty('--h', `${open ? full.offsetHeight + 2 : 34}px`);
}
function setOpen(v) {
  clearTimeout(timer); timer = null;
  if (open === v) return;
  open = v;
  if (v) { view = 'main'; error = ''; leave(); } else { git = null; if (later) { const a = later; later = null; setTimeout(() => visit(...a), 500); } }
  render();
}

// ---------- mouse ----------
// A janela é maior que a ilha: só recebe cliques enquanto o ponteiro está sobre ela.
function setOver(v, hit = v) {
  if (drag) return;
  if (hit !== interactive) { interactive = hit; ask('island:interactive', { on: hit }).catch(() => {}); }
  if (v === over) return;
  over = v;
  clearTimeout(timer);
  if (v && !open && S && S.hover) timer = setTimeout(() => setOpen(true), OPEN_AFTER);
  if (!v && open) timer = setTimeout(() => setOpen(false), CLOSE_AFTER);
}
document.addEventListener('mousemove', (e) => {
  const on = (sel) => !!(e.target.closest && e.target.closest(sel)); const isle = on('#island');
  setOver(isle, isle || on('.visitor.down .robot'));
  for (const r of open ? [pal, star] : [guest]) r.gaze(e.clientX, e.clientY);
});
document.documentElement.addEventListener('mouseleave', () => setOver(false));

root.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || (open && e.target.closest('button, .robot'))) return;
  drag = { x: e.screenX, y: e.screenY, moved: false, id: e.pointerId, frame: 0 };
  root.setPointerCapture(e.pointerId);
});
root.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.dx = e.screenX - drag.x; drag.dy = e.screenY - drag.y;
  if (!drag.moved) {
    if (Math.hypot(drag.dx, drag.dy) < 6) return;
    drag.moved = true; root.classList.add('dragging'); setOpen(false);
    ask('island:drag', { phase: 'start' });
  }
  if (!drag.frame) drag.frame = requestAnimationFrame(() => { if (drag) { drag.frame = 0; ask('island:drag', { phase: 'move', dx: drag.dx, dy: drag.dy }); } });
});
function endDrag(e) {
  if (!drag) return;
  const d = drag; drag = null;
  cancelAnimationFrame(d.frame); root.classList.remove('dragging');
  if (d.moved) { ask('island:drag', { phase: 'end', dx: d.dx, dy: d.dy }); return; }
  if (e.type !== 'pointerup' || open) return;
  if (S && S.ask) go({ view: 'chat', conversationId: S.ask.conversationId }); else setOpen(true);
}
root.addEventListener('pointerup', endDrag);
root.addEventListener('pointercancel', endDrag);

// ---------- dados ----------
window.claudio.on(({ topic, payload }) => {
  if (topic === 'island') {
    const before = S; S = payload; render();
    if (S.ask && (!before || !before.ask || before.ask.conversationId !== S.ask.conversationId)) { tune('aviso'); visit('wait', { text: S.ask.text || askLabel(S.ask), ms: 14000, click: () => go({ view: 'chat', conversationId: S.ask.conversationId }) }); }
  } else if (topic === 'pet') petEvent(payload);
  else if (topic === 'flash') {
    flash = payload; render();
    const mine = flash; setTimeout(() => { if (flash === mine) { flash = null; render(); } }, 4500);
    if (!S) return;
    visit(mine.ok ? 'celebrate' : 'worried', { ms: 4500, fx: mine.ok ? (event && event.fx) || 'confete' : '' }); tune(mine.ok ? 'feliz' : 'triste');
  }
});
setInterval(() => {
  if (!S) return;
  if (S.run) { for (const el of document.querySelectorAll('[data-elapsed]')) el.textContent = elapsed(); layout(); }
  if (S.pet.focus) for (const el of document.querySelectorAll('[data-focus]')) el.textContent = left(S.pet.focus.endsAt);
  if (!open && !S.reduceMotion && Math.random() < 0.18) { const e = compact.querySelector('.b-eyes'); if (e && !S.run) e.animate([{ transform: 'scaleY(1)' }, { transform: 'scaleY(.1)' }, { transform: 'scaleY(1)' }], { duration: 190 }); }
}, 1000);

// Foco, lembretes e nível chegam aqui mesmo com o app fechado na bandeja.
function petEvent(ev) {
  if (!S) return;
  S.pet = ev.state; render();
  if (ev.type === 'reminder') visit('wave', { text: `Lembrete: ${ev.text}`, ms: 20000 });
  else if (ev.type === 'focus-end') visit('stretch', { text: 'Foco concluído! Levanta, estica e bebe uma água.', ms: 12000 });
  else if (ev.type === 'level') visit('celebrate', { text: `Subi para o nível ${ev.level}!`, ms: 7000, fx: 'confete' });
}
// Cumprimenta no primeiro uso do dia e aparece de vez em quando (no máximo a cada 40 min, nunca durante foco ou tarefa).
async function social() {
  if (!S || S.front || !visits()) return;
  const day = dayKey(new Date());
  if (greeted !== day) {
    greeted = day; const r = await ask('pet:hello').catch(() => null); render();
    if (r && r.first) { const c = cfg(); visit(mind.helloPose(event), { text: mind.greeting(c, { streak: r.state.streak }), ms: 9000, fx: event && event.fx }); }
    return;
  }
  if (S.run || S.ask || S.pet.focus || !cfg().b.aleatorio || Date.now() - lastVisit < 40 * 60000) return;
  const a = mind.choose(mind.idleActs(cfg(), { level: S.pet.level, energy: S.pet.energy, canWalk: false }).filter((x) => !['sit', 'sleep', 'sweep', 'look'].includes(x[0])));
  if (a) visit(a[0], { text: mind.energyLine(S.pet.energy) || mind.smallTalk(cfg()), ms: 8000 });
}
setTimeout(social, 20000); setInterval(social, 60000);

root.classList.add('boot');
ask('island:state').then((s) => { S = s; render(); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('boot'))); });
document.fonts.ready.then(() => S && layout());
