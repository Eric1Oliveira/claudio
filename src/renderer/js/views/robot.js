// Página do robô: cuidar, brincar, foco, lembretes, guarda-roupa e calendário brasileiro.
import { h, icon, btn, mount, input, select, promptDialog } from '../ui.js';
import { state, call, go, on, setSetting } from '../store.js';
import { Robot, garland, scene, burst } from '../pet/robot.js';
import * as mind from '../pet/mind.js';
import { THEMES, upcoming, whenLabel, WEEKDAY } from '../pet/dates.js';
import { care, snack, danceMove, tellReport, askReminder, clock, FOCUS_MIN } from '../mascot.js';

const MONTH = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const JK = ['Pedra', 'Papel', 'Tesoura'];

export default async function robotView(root, params) {
  let pet = await call('pet:state'); let preview = null; let game = null; const jk = { you: 0, bot: 0 };
  const cfg = () => mind.config(state.settings);
  const robot = new Robot({ scale: 2.6 }); robot.el.classList.add('mascot');
  const reduce = () => !!state.settings['ui.reduceMotion'] || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = h('div', { class: 'pet-stage' }); const acts = h('div', { class: 'pet-acts' });
  const idCard = h('section', { class: 'panel pet-card' }); const focusCard = h('section', { class: 'panel pet-card' }); const wearCard = h('section', { class: 'panel pet-card pet-wide' }); const dateCard = h('section', { class: 'panel pet-card pet-wide' });
  root.append(h('header', { class: 'view-head' }, h('div', h('h1', { class: 'view-title' }, 'Robô'), h('p', { class: 'view-sub' }, 'Ele acompanha seu trabalho, cresce com as tarefas concluídas e se veste conforme as datas do Brasil.')),
    h('div', { class: 'view-actions' }, btn('Ajustes', { icon: 'gear', kind: 'ghost', onClick: () => go('config', { s: 'mascote' }) }))),
  h('div', { class: 'view-body' }, h('div', { class: 'pet-page' }, h('div', stage, acts), h('div', idCard, focusCard), wearCard, dateCard)));

  const event = () => (preview ? { id: preview, ...THEMES[preview], isDay: true } : mind.today(cfg()));
  // ---------- palco ----------
  function paintStage() {
    const ev = event();
    robot.setReduce(reduce()); robot.muted = false; robot.dress(mind.outfit(cfg(), { event: ev, level: pet.level, focus: !!pet.focus && !preview })); robot.battery(pet.energy);
    const label = preview ? `Prévia: ${ev.name}` : ev ? (ev.isDay ? `Hoje: ${ev.name}` : ev.daysLeft ? `${ev.name} ${whenLabel({ days: ev.daysLeft })}` : ev.name) : null;
    mount(stage, ev ? garland(ev.garland, 13) : null, ev ? scene(ev.scene) : null, label ? h('div', { class: 'pet-event' }, h('span', { class: 'badge brass' }, label), preview ? btn('Voltar para hoje', { size: 'sm', kind: 'ghost', onClick: () => { preview = null; paintStage(); } }) : null) : null, robot.el);
    robot.el.style.transform = '';
  }
  function showOff() { const ev = event(); if (!ev) return; robot.act(mind.helloPose(ev), 4600); robot.speak(mind.pick((ev.isDay && ev.dayLines) || ev.lines, 'ev')); if (ev.fx && !reduce()) burst(stage, ev.fx, { n: 40, size: 14, ms: 3200 }); }
  robot.el.addEventListener('click', () => { if (!game) care(robot, 'carinho', 'love', 3000); });
  const gaze = (e) => robot.gaze(e.clientX, e.clientY); root.addEventListener('pointermove', gaze);

  function paintActs() {
    const [pose, label] = snack();
    mount(acts, btn('Carinho', { icon: 'heart', onClick: () => care(robot, 'carinho', 'love', 3000) }), btn(label, { icon: 'cup', onClick: () => care(robot, 'lanche', pose, 5200) }), btn('Dançar', { icon: 'music', onClick: () => care(robot, 'danca', danceMove(), 5200) }),
      btn('Embaixadinha', { icon: 'ball', onClick: playBall }), btn('Jokempô', { icon: 'hand', onClick: playJk }), btn('Como foi o dia?', { icon: 'chart', onClick: () => tellReport(robot) }));
  }

  // ---------- embaixadinha ----------
  function playBall() {
    endGame(); preview = null; paintStage(); robot.hush();
    const W = stage.clientWidth; const FLOOR = stage.clientHeight - 64; const R = 17; let x = W / 2; let y = 60; let vx = 40; let vy = 0; let score = 0; let prev = performance.now(); let frame = 0; let over = false; let rot = 0; let rx = 0;
    const ball = h('svg', { class: 'gball', viewBox: '0 0 24 24' }, h('circle', { cx: 12, cy: 12, r: 11, fill: '#f6f2ea' }), h('path', { d: 'M12 7.500l4 3-1.500 4.700h-5L8 10.500zM12 1v6.500M22.500 9.500l-6.500 1M18.500 20.500l-4-5.300M5.500 20.500l4-5.300M1.500 9.500l6.500 1', fill: '#2b3036', stroke: '#2b3036', 'stroke-width': 1.3 }));
    const sc = h('div', { class: 'score num' }, '0'); const hint = h('div', { class: 'hint' }, `Clique na bola (ou Espaço) para não deixar cair. Recorde: ${pet.best}`);
    const layer = h('div', { class: 'pet-game' }, sc, hint, ball); stage.append(layer);
    const kick = () => { if (over || y < FLOOR * 0.3) return; vy = -(430 + Math.random() * 70 + Math.min(120, score * 4)); vx = Math.max(-230, Math.min(230, vx * 0.4 + (Math.random() - 0.5) * (170 + score * 9))); score++; sc.textContent = score; robot.pose('hop'); robot.fx('brilho', { n: 3, size: 12 }); };
    layer.addEventListener('pointerdown', (e) => { const r = stage.getBoundingClientRect(); if (Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y) < 50) kick(); });
    const key = (e) => { if (e.code === 'Space') { e.preventDefault(); kick(); } else if (e.key === 'Escape') endGame(); }; document.addEventListener('keydown', key);
    const loop = (t) => {
      const dt = Math.min(0.034, (t - prev) / 1000); prev = t; vy += (780 + score * 9) * dt; x += vx * dt; y += vy * dt; rot += vx * dt * 3;
      if (x < R) { x = R; vx = Math.abs(vx); } if (x > W - R) { x = W - R; vx = -Math.abs(vx); } if (y < R + 4) { y = R + 4; vy = Math.abs(vy) * 0.5; }
      rx += (x - W / 2 - rx) * Math.min(1, dt * 6); robot.el.style.transform = `translateX(${rx}px)`;
      ball.style.transform = `translate(${x - R}px, ${y - R}px) rotate(${rot}deg)`;
      if (y >= FLOOR) { finish(); return; }
      frame = requestAnimationFrame(loop);
    };
    const finish = async () => {
      over = true; document.removeEventListener('keydown', key);
      const r = score ? await call('pet:act', { kind: 'jogo', score }, { quiet: true }).catch(() => null) : null;
      if (!game) return;
      hint.textContent = r && r.record ? `Recorde novo: ${score}!` : `Caiu! Você fez ${score}.`; robot.act(r && r.record ? 'celebrate' : score > 5 ? 'wave' : 'worried', 2600); if (r && r.record && !reduce()) robot.fx('confete', { n: 22, size: 16 });
      layer.append(h('div', { class: 'pet-jk' }, btn('Jogar de novo', { kind: 'primary', icon: 'ball', onClick: playBall }), btn('Sair', { onClick: endGame })));
    };
    game = { stop: () => { cancelAnimationFrame(frame); over = true; document.removeEventListener('keydown', key); layer.remove(); robot.el.style.transform = ''; robot.rest(); } };
    frame = requestAnimationFrame(loop);
  }
  // ---------- jokempô ----------
  function playJk() {
    endGame(); preview = null; paintStage();
    const bar = h('div', { class: 'pet-jk' }); stage.append(bar); let timer = null; game = { stop: () => { clearTimeout(timer); bar.remove(); } };
    const buttons = () => mount(bar, JK.map((n, i) => btn(n, { onClick: () => round(i) })), btn('Sair', { kind: 'ghost', onClick: endGame }));
    const round = (mine) => {
      mount(bar, h('span', { class: 'muted' }, `Você escolheu ${JK[mine].toLowerCase()}…`)); robot.act('hop', 1000); robot.speak('Jo… ken… pô!', 1100);
      timer = setTimeout(() => {
        const his = Math.floor(Math.random() * 3); const res = (mine - his + 3) % 3; // 0 empate, 1 você, 2 ele
        if (res === 1) { jk.you++; robot.act('worried', 2200); } else if (res === 2) { jk.bot++; robot.act('celebrate', 2200); } else robot.act('look', 2200);
        robot.speak(`${JK[his]}! ${res === 0 ? 'Empate.' : res === 1 ? 'Você ganhou!' : 'Ganhei!'} Você ${jk.you} × ${jk.bot} eu.`, 4200);
        if (res === 1) call('pet:act', { kind: 'jogo' }, { quiet: true }).catch(() => {});
        buttons();
      }, 1150);
    };
    robot.speak('Pode escolher. Eu não espio.'); buttons();
  }
  function endGame() { if (game) { const g = game; game = null; g.stop(); } }

  // ---------- nível ----------
  function paintId() {
    const c = cfg(); const pct = pet.levelTo ? (pet.xp - pet.levelFrom) / (pet.levelTo - pet.levelFrom) : 1; const next = [...mind.WARDROBE, ...mind.SKINS].filter((x) => x.level > pet.level).sort((a, b) => a.level - b.level)[0];
    const fact = (v, t) => h('div', h('b', { class: 'num' }, v), h('span', t));
    mount(idCard, h('div', { class: 'pet-name' }, h('b', c.name), h('span', { class: 'muted' }, `${mind.titleOf(pet.level)}, nível ${pet.level}`), h('span', { style: { marginLeft: 'auto' } }, btn('', { icon: 'pencil', size: 'sm', kind: 'ghost', title: 'Mudar o nome', onClick: async () => { const n = await promptDialog({ title: 'Nome do robô', label: 'Como ele se chama?', value: c.name }); if (n && n.trim()) setSetting('mascot.name', n.trim().slice(0, 24)); } }))),
      h('div', { class: 'pet-xp', role: 'progressbar', 'aria-valuenow': Math.round(pct * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${Math.max(3, pct * 100)}%` } })),
      h('p', { class: 'hint' }, pet.levelTo ? `Faltam ${pet.levelTo - pet.xp} pontos para o nível ${pet.level + 1}.${next ? ` No nível ${next.level} libera: ${next.name}.` : ''} Cada tarefa concluída vale 10; foco, 15; carinho e jogos também contam.` : 'Nível máximo. Ele já sabe tudo desta bancada.'),
      h('div', { class: 'pet-facts' }, fact(pet.streak, pet.streak === 1 ? 'dia seguido' : 'dias seguidos'), fact(pet.tasks, 'tarefas juntos'), fact(pet.focusDone, 'focos feitos'), fact(pet.energy == null ? '–' : `${Math.round(pet.energy * 100)}%`, 'bateria (limite de 5 h)')));
  }

  // ---------- foco e lembretes ----------
  let clockEl = null;
  function paintFocus() {
    const f = pet.focus; clockEl = f ? h('span', { class: 'pet-clock' }, clock(f.endsAt)) : null;
    const start = (m) => btn(`${m} min`, { kind: m === FOCUS_MIN ? 'primary' : '', onClick: () => call('pet:focus', { minutes: m }).catch(() => {}) });
    mount(focusCard, h('h2', icon('clock'), 'Foco'), h('div', { class: 'pet-focus' }, f ? [clockEl, btn('Parar', { icon: 'stop', onClick: () => call('pet:focus', { minutes: 0 }).catch(() => {}) })] : [h('span', { class: 'muted grow' }, 'Ele marca o tempo, fica quieto e avisa no fim.'), start(15), start(FOCUS_MIN), start(50)]),
      h('h2', { style: { marginTop: '20px' } }, icon('bell'), 'Lembretes', h('span', { style: { marginLeft: 'auto' } }, btn('Novo', { size: 'sm', icon: 'plus', onClick: askReminder }))),
      pet.reminders.length ? h('ul', { class: 'pet-reminders' }, pet.reminders.map((r) => { const d = new Date(r.at); const same = d.toDateString() === new Date().toDateString(); return h('li', h('b', { class: 'num' }, `${same ? '' : `${d.getDate()}/${d.getMonth() + 1} `}${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`), h('span', { class: 'grow ellipsis' }, r.text), btn('', { icon: 'x', size: 'sm', kind: 'ghost', title: 'Apagar lembrete', onClick: () => call('pet:forget', { id: r.id }).catch(() => {}) })); }))
        : h('p', { class: 'hint', style: { margin: 0 } }, 'Nenhum por enquanto. O aviso chega mesmo com o CLAUDIO na bandeja.'));
  }
  const ticker = setInterval(() => { if (clockEl && pet.focus) clockEl.textContent = clock(pet.focus.endsAt); if (!game && robot.mode === 'idle' && Math.random() < 0.25) robot.blink(); }, 1000);

  // ---------- guarda-roupa ----------
  function paintWear() {
    const c = cfg(); const own = c.wear; const thumb = (x) => { const r = new Robot({ scale: 0.8 }); r.dress({ [x.slot]: x.id, skin: c.skin, tier: 1 }); return r.el; };
    const locked = (x) => x.level > pet.level; const swap = (x) => setSetting('mascot.wear', { ...own, [x.slot]: own[x.slot] === x.id ? '' : x.id });
    const ev = mind.today(c);
    mount(wearCard, h('h2', 'Guarda-roupa'), h('div', { class: 'pet-skins' }, mind.SKINS.map((x) => h('button', { class: 'pet-skin', dataset: { skin: x.id }, 'aria-pressed': String(c.skin === x.id), disabled: locked(x), title: locked(x) ? `Libera no nível ${x.level}` : x.name, onclick: () => setSetting('mascot.skin', x.id) }, h('i'), locked(x) ? `${x.name}, nível ${x.level}` : x.name))),
      h('div', { class: 'pet-wear' }, mind.WARDROBE.map((x) => h('button', { class: 'pet-item', 'aria-pressed': String(own[x.slot] === x.id), disabled: locked(x), onclick: () => swap(x) }, thumb(x), h('span', x.name), h('small', locked(x) ? `Nível ${x.level}` : own[x.slot] === x.id ? 'Usando' : 'Vestir')))),
      ev && ev.wear ? h('p', { class: 'hint' }, `Agora ele está com a roupa de ${ev.name}. O que você escolher aparece quando a data passar.`) : null);
  }

  // ---------- datas ----------
  function paintDates() {
    const c = cfg(); const m = /^(\d{2})-(\d{2})$/.exec(c.birthday); const opt = (n, f) => [{ value: '', label: '–' }, ...Array.from({ length: n }, (_, i) => ({ value: String(i + 1).padStart(2, '0'), label: f ? f(i) : i + 1 }))];
    let d = m ? m[1] : ''; let mo = m ? m[2] : ''; const saveB = () => { if ((d && mo) || (!d && !mo)) setSetting('mascot.birthday', d && mo ? `${d}-${mo}` : ''); };
    mount(dateCard, h('h2', 'Próximas datas no Brasil'), h('ul', { class: 'pet-dates' }, upcoming(new Date(), 12, c.birthday).map((x) => h('li', h('div', { class: 'd num' }, x.date.getDate(), h('small', MONTH[x.date.getMonth()])),
      h('div', { class: 'grow' }, h('b', x.name), h('small', `${WEEKDAY[x.date.getDay()]}, ${whenLabel(x)}${x.holiday ? ', feriado nacional' : ''}`)),
      THEMES[x.id].wear || THEMES[x.id].fx ? btn('Ver', { size: 'sm', kind: 'ghost', title: `Ver o robô em ${x.name}`, onClick: () => { endGame(); preview = x.id; paintStage(); showOff(); stage.scrollIntoView({ block: 'center', behavior: reduce() ? 'auto' : 'smooth' }); } }) : null))),
    h('div', { class: 'row-wrap', style: { marginTop: '16px' } }, h('span', 'Seu aniversário'), select(opt(31), d, (v) => { d = v; saveB(); }, { 'aria-label': 'Dia', style: { width: '76px' } }), select(opt(12, (i) => MONTH[i]), mo, (v) => { mo = v; saveB(); }, { 'aria-label': 'Mês', style: { width: '86px' } }), h('span', { class: 'muted small' }, 'Fica só neste computador. No dia, tem festa.')));
  }

  const paint = () => { paintId(); paintFocus(); paintWear(); paintDates(); if (!game) paintStage(); };
  paint(); paintActs();
  const offs = [on('pet', (s) => { const lv = s.level !== pet.level; const changed = JSON.stringify([s.focus, s.reminders]) !== JSON.stringify([pet.focus, pet.reminders]); pet = s; paintId(); if (changed) paintFocus(); if (lv) paintWear(); robot.battery(s.energy); if (changed && !game) paintStage(); }),
    on('settings', paint)];
  if (params.jogo) playBall(); else setTimeout(() => { if (robot.el.isConnected && !game) showOff(); }, 500);
  return { update: (p) => { if (p.jogo) playBall(); }, cleanup: () => { endGame(); clearInterval(ticker); root.removeEventListener('pointermove', gaze); offs.forEach((f) => f()); } };
}
