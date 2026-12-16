// Inicialização, navegação, barra de status e eventos vindos do processo principal.
import { h, icon, btn, mount, fmt, menu, modal, toast, empty } from './ui.js';
import { state, remote, on, emit, call, go, parseHash, activeProject, refreshProjects, setSetting } from './store.js';
import { windowSummary, gauge, PHASE } from './widgets.js';
import { Mascot } from './mascot.js';
import { openPalette } from './palette.js';

// O dia a dia fica à vista; o resto mora em "Mais".
const NAV = [
  { id: 'overview', label: 'Início', icon: 'home', key: '1' },
  { id: 'chat', label: 'Conversas', icon: 'chat', key: '2' },
  { id: 'projetos', label: 'Projetos', icon: 'folder', key: '3' },
  { id: 'cerebro', label: 'Cérebro', icon: 'brain', key: '4', tip: 'O que o Claude lembra de cada projeto' },
];
const NAV_MORE = [
  { id: 'consumo', label: 'Consumo', icon: 'chart', key: '8', tip: 'Quanto da assinatura já foi usado' },
  { id: 'economia', label: 'Economia', icon: 'leaf', key: '9', tip: 'O que foi poupado e o que dá para melhorar' },
  { id: 'agendador', label: 'Agendador', icon: 'clock', key: '7', tip: 'Tarefas que rodam sozinhas' },
  { id: 'skills', label: 'Skills', icon: 'puzzle', key: '5', tip: 'Instruções extras que o Claude pode usar' },
  { id: 'modelos', label: 'Modelos', icon: 'cpu', key: '6', tip: 'Como o modelo é escolhido' },
  { id: 'robo', label: 'Robô', icon: 'bot', tip: 'Roupas, jogos, foco, lembretes e datas' },
];
const NAV_FOOT = [{ id: 'notificacoes', label: 'Avisos', icon: 'bell' }, { id: 'config', label: 'Configurações', icon: 'gear', tip: 'Configurações (Ctrl+,)' }];
const NAV_ALL = [...NAV, ...NAV_MORE, ...NAV_FOOT];
const VIEWS = {
  overview: './views/overview.js', chat: './views/chat.js', projetos: './views/projects.js', cerebro: './views/brain.js',
  skills: './views/skills.js', modelos: './views/models.js', agendador: './views/scheduler.js', consumo: './views/usage.js',
  economia: './views/economy.js', notificacoes: './views/notifications.js', config: './views/settings.js', robo: './views/robot.js', bemvindo: './views/welcome.js',
};
const SHORTCUTS = [
  ['Ctrl + K', 'Trocar de projeto ou abrir uma conversa'], ['Ctrl + N', 'Nova conversa'], ['Ctrl + L', 'Ir para o campo de mensagem'], ['Enter', 'Enviar'], ['Shift + Enter', 'Quebrar linha'],
  ['Esc', 'Pausar o Claude'], ['1 a 9', 'Responder uma pergunta do Claude'], ['Ctrl + Shift + F', 'Modo foco'], ['Ctrl + 1 a 4', 'Início, Conversas, Projetos, Cérebro'], ['Ctrl + ,', 'Configurações'], ['F1', 'Esta ajuda'],
];

let current = null; // { id, cleanup }
let mascot = null;

function applyLook() {
  const s = state.settings;
  document.documentElement.dataset.theme = s['ui.theme'] === 'claro' ? 'claro' : 'grafite';
  document.documentElement.classList.toggle('reduce-motion', !!s['ui.reduceMotion']);
  const app = document.getElementById('app');
  app.classList.toggle('collapsed', !remote && !!s['ui.sidebarCollapsed']);
  app.classList.toggle('focus', !remote && !!s['ui.focusMode']);
  const bar = document.querySelector('meta[name="theme-color"]'); if (bar) bar.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const fb = document.getElementById('focusBtn'); fb.classList.toggle('on', !!s['ui.focusMode']);
  fb.querySelector('span').textContent = s['ui.focusMode'] ? 'Sair do foco' : 'Foco';
}

function renderNav() {
  const here = state.route.view; const s = state.settings;
  const more = s['ui.navMore'] || NAV_MORE.some((n) => n.id === here);
  const item = (n) => h('button', { class: 'nav-item', 'aria-current': here === n.id ? 'page' : null, title: (n.tip || n.label) + (n.key ? ` (Ctrl+${n.key})` : ''), onclick: () => go(n.id) },
    icon(n.icon), h('span', { class: 'nav-label' }, n.label),
    n.id === 'notificacoes' ? badge() : null,
    n.id === 'chat' && state.activeRuns.length ? h('span', { class: 'nav-live', title: 'O Claude está trabalhando' }) : null);
  const badge = () => (state.unread ? h('span', { class: 'nav-badge' }, state.unread > 99 ? '99+' : state.unread) : null);
  if (remote) { // barra de baixo: o dia a dia e "Mais"
    const rest = [...NAV_MORE.filter((n) => n.id !== 'robo'), ...NAV_FOOT];
    mount(document.getElementById('nav'), NAV.map(item), h('button', { class: 'nav-item', 'aria-haspopup': 'menu', 'aria-current': rest.some((n) => n.id === here) ? 'page' : null,
      onclick: (e) => menu(e.currentTarget, rest.map((n) => ({ label: n.label, sub: n.id === 'notificacoes' && state.unread ? fmt.n(state.unread, 'aviso novo', 'avisos novos') : n.id === 'config' ? null : n.tip, icon: n.icon, onClick: () => go(n.id) }))) }, icon('more'), h('span', { class: 'nav-label' }, 'Mais'), badge()));
    return;
  }
  mount(document.getElementById('nav'), NAV.map(item),
    h('button', { class: 'nav-item nav-more', 'aria-expanded': String(!!more), title: more ? 'Mostrar menos' : 'Consumo, economia, agendador, skills, modelos e robô', onclick: () => setSetting('ui.navMore', !more) }, icon('chevron-right'), h('span', { class: 'nav-label' }, 'Mais')),
    more ? NAV_MORE.map(item) : null, h('div', { class: 'nav-gap' }), NAV_FOOT.map(item),
    h('button', { class: 'nav-item', title: 'Recolher ou expandir a barra lateral', onclick: toggleSidebar }, icon('sidebar'), h('span', { class: 'nav-label' }, s['ui.sidebarCollapsed'] ? 'Expandir' : 'Recolher')));
}

async function toggleFocus() {
  await setSetting('ui.focusMode', !state.settings['ui.focusMode']);
}
function showHelp() {
  if (document.querySelector('#layer .modal')) return;
  modal({ title: 'Atalhos', body: h('dl', { class: 'keys' }, SHORTCUTS.map(([k, t]) => h('div', h('dt', k.split(' + ').flatMap((x, i) => (i ? [' + ', h('kbd', x)] : [h('kbd', x)]))), h('dd', t)))) });
}

async function toggleSidebar() {
  const app = document.getElementById('app');
  const narrow = window.innerWidth <= 1180;
  if (narrow) { app.classList.toggle('expanded'); return; }
  state.settings = await call('settings:set', { key: 'ui.sidebarCollapsed', value: !state.settings['ui.sidebarCollapsed'] });
  applyLook(); renderNav(); mascot && mascot.relayout();
}

function renderProjectSwitch() {
  const p = activeProject();
  document.getElementById('projectName').textContent = p ? p.name : 'Nenhum projeto';
  document.getElementById('projectSwitch').title = p ? p.path : 'Adicione um projeto';
}

function openProjectMenu() {
  const anchor = document.getElementById('projectSwitch');
  const when = (p) => (p.last_conversation_at ? `Última conversa ${fmt.rel(p.last_conversation_at)}` : 'Nenhuma conversa ainda');
  menu(anchor, [...state.projects.map((p) => ({ label: p.name, sub: p.general ? 'Sem projeto: peça qualquer coisa' : p.exists ? when(p) : 'A pasta não foi encontrada', checked: p.id === state.activeProjectId, onClick: () => setActive(p.id) })),
    state.projects.length ? { sep: true } : { header: 'Nenhum projeto ainda' },
    ...(remote ? [] : [{ label: 'Adicionar projeto…', icon: 'plus', onClick: addProject }]), { label: 'Ver todos os projetos', icon: 'folder', onClick: () => go('projetos') }], { width: 340 });
}

export async function setActive(id) {
  await call('projects:setActive', { projectId: id });
  state.activeProjectId = id;
  await refreshProjects();
  renderProjectSwitch();
  emit('active-project', id);
}

export async function addProject() {
  const p = await call('projects:add');
  if (!p) return null;
  await refreshProjects();
  await setActive(p.id);
  toast(`Projeto "${p.name}" adicionado e ativo`);
  return p;
}

function renderStatus() {
  const bar = document.getElementById('statusbar');
  const cli = state.cli; const items = [];
  if (!cli) items.push(h('span', { class: 'sb-item' }, h('span', { class: 'spinner', style: { width: '10px', height: '10px' } }), 'Procurando o Claude…'));
  else {
    const logged = cli.found && cli.auth && cli.auth.loggedIn;
    const plan = logged && cli.auth.plan ? ` · plano ${cli.auth.plan[0].toUpperCase()}${cli.auth.plan.slice(1)}` : '';
    items.push(h('button', { class: 'sb-item', title: cli.found ? `Claude Code ${cli.version || ''}\n${cli.path || ''}` : 'Clique para resolver', onclick: () => go('config', { s: 'claude' }) }, h('span', { class: `dot ${logged ? 'ok' : 'err'}` }),
      !cli.found ? 'Claude não encontrado' : logged ? `Claude conectado${plan}` : 'Claude sem login'));
  }
  const runs = state.activeRuns;
  if (runs.length) {
    const r = runs[0]; const ph = PHASE[r.phase] || PHASE.pensando;
    items.push(h('button', { class: 'sb-item', title: 'Abrir a conversa', onclick: () => go('chat', { c: r.conversationId }) }, h('span', { class: 'dot live' }), `${ph.label}${r.detail && r.phase !== 'pensando' ? ': ' + r.detail.replace(/^\S+\s/, '') : ''}`.slice(0, 80), runs.length > 1 ? ` · mais ${runs.length - 1}` : ''));
  }
  const w = windowSummary(state.window);
  items.push(h('button', { class: 'sb-item', onclick: () => go('consumo'), title: `Hoje: ${fmt.tokens(state.todayTokens)} tokens neste computador` }, h('span', { class: `dot ${w.level === 'none' ? '' : w.level}` }),
    w.status ? `Limite de 5 h: ${w.pct != null ? fmt.pct(w.pct) : w.status}${w.resetsAt ? ` · volta às ${fmt.time(w.resetsAt)}` : ''}${w.week ? ` · semana: ${fmt.pct(w.week.pct)}` : ''}` : 'Limite: sem leitura recente'));
  items.push(h('span', { class: 'sp' }));
  const u = state.update;
  if (u && ['available', 'downloading', 'downloaded'].includes(u.status)) {
    const label = u.status === 'downloaded' ? 'Reiniciar para atualizar' : u.status === 'downloading' ? `Baixando ${u.progress || 0}%` : 'Atualização disponível';
    items.push(h('button', { class: 'sb-item sb-update', title: 'Abrir Configurações › Atualizações', onclick: () => go('config', { s: 'atualizacoes' }) }, icon('download', 'i-sm'), label));
  }
  if (state.settings['claude.blockPaidApi']) items.push(h('span', { class: 'sb-item', title: 'Só a sua assinatura é usada. O CLAUDIO bloqueia qualquer cobrança por chave de API.' }, icon('shield', 'i-sm'), 'Sem cobrança extra'));
  mount(bar, items);
}

function renderGaugeMini() {
  const el = document.getElementById('gaugeMini');
  const w = windowSummary(state.window);
  mount(el, h('div', { class: 'gm-top' }, h('span', 'Limite de 5 h'), h('b', w.pct != null ? fmt.pct(w.pct) : w.status || 'sem leitura')), gauge(w.pct, w.level),
    h('div', { class: 'gm-sub' }, [w.resetsAt ? `Volta às ${fmt.time(w.resetsAt)}` : '', w.week ? `Semana ${fmt.pct(w.week.pct)}` : ''].filter(Boolean).join(' · ')));
  el.setAttribute('role', 'button'); el.tabIndex = 0; el.title = 'Ver consumo';
}

function renderTitlebarRun() {
  const el = document.getElementById('titlebarRun');
  const runs = state.activeRuns;
  if (!runs.length || state.route.view === 'chat') { el.hidden = true; return; }
  const r = runs[0];
  const ph = r.waiting ? PHASE.aguardando : PHASE[r.phase] || PHASE.pensando;
  el.hidden = false;
  mount(el, h('span', { class: 'spinner' }), h('span', { class: 'ellipsis' }, `${ph.label}${r.scheduled ? ' (agendado)' : ''}`));
  el.onclick = () => go('chat', { c: r.conversationId });
}

async function refreshStatus() {
  const s = await call('app:status', null, { quiet: true }).catch(() => null);
  if (!s) return;
  state.window = s.window; state.todayTokens = s.todayTokens; state.unread = s.unread; state.cli = s.cli;
  state.activeRuns = mergeRuns(s.activeRuns);
  renderStatus(); renderGaugeMini(); renderNav(); renderTitlebarRun();
  emit('status', s);
}

function mergeRuns(list) {
  return list.map((r) => { const prev = state.activeRuns.find((x) => x.runId === r.runId); return { ...r, waiting: prev ? prev.waiting : false }; });
}

async function route() {
  const r = parseHash();
  if (!VIEWS[r.view]) { go('overview'); return; }
  const same = current && current.id === r.view;
  state.route = r;
  call('app:rememberRoute', { hash: location.hash }, { quiet: true }).catch(() => {});
  renderNav(); renderTitlebarRun();
  document.getElementById('app').classList.toggle('solo', r.view === 'bemvindo');
  if (same && current.update) { current.update(r.params); return; }
  if (current && current.cleanup) current.cleanup();
  const main = document.getElementById('main');
  const mod = await import(VIEWS[r.view]);
  const holder = h('div', { class: 'view' });
  mount(main, holder);
  const res = await mod.default(holder, r.params) || {};
  current = { id: r.view, cleanup: res.cleanup, update: res.update };
  if (!holder.contains(document.activeElement)) main.focus({ preventScroll: true }); // a tela pode já ter posto o cursor no campo certo
}

function onMainEvent({ topic, payload }) {
  if (topic === 'run') {
    const ev = payload;
    if (ev.type === 'usage-updated' || ev.type === 'usage-window') { refreshStatus(); emit('usage', ev); return; }
    if (ev.type === 'start') state.activeRuns = [...state.activeRuns.filter((r) => r.runId !== ev.runId), { runId: ev.runId, conversationId: ev.conversationId, projectId: ev.projectId, phase: 'iniciando', detail: '', startedAt: new Date().toISOString(), scheduled: ev.scheduled }];
    else if (ev.type === 'phase') state.activeRuns = state.activeRuns.map((r) => (r.runId === ev.runId ? { ...r, phase: ev.phase, detail: ev.detail } : r));
    else if (ev.type === 'done') state.activeRuns = state.activeRuns.filter((r) => r.runId !== ev.runId);
    if (['start', 'phase', 'done'].includes(ev.type)) { renderStatus(); renderTitlebarRun(); }
    if (ev.type === 'start' || ev.type === 'done') { renderNav(); refreshProjects().catch(() => {}); }
    emit('run', ev);
    if (mascot) mascot.onRun(ev);
    return;
  }
  if (topic === 'notification') {
    state.unread += payload.id ? 1 : 0; renderNav();
    // Quem está com a conversa aberta já vê o resultado: aviso por cima seria repetição.
    const seeing = payload.link && payload.link.conversationId && payload.link.conversationId === state.openConversation;
    if (!seeing && (payload.level === 'error' || payload.level === 'warn' || payload.kind !== 'consumo')) toast(payload.title, payload.level === 'error' ? 'err' : payload.level === 'warn' ? 'warn' : 'ok', 4200);
    if (mascot && payload.kind === 'limite') mascot.react('worried');
    emit('notification', payload);
    return;
  }
  // Voltou a conexão do celular: o que aconteceu nesse meio-tempo é buscado de novo.
  if (topic === 'resync') { refreshStatus().then(refreshProjects).catch(() => {}).then(() => emit('resync')); return; }
  if (topic === 'phone') { emit('phone'); return; }
  if (topic === 'navigate') {
    const p = payload || {};
    if (p.view === 'chat') { if (p.newConversation) newChat(); else go('chat', { c: p.conversationId }); }
    else if (p.view) go(p.view, { ...(p.params || {}), ...(p.scheduleRunId ? { run: p.scheduleRunId } : {}) });
    return;
  }
  if (topic === 'pet') { if (mascot) mascot.onPet(payload); return; }
  if (topic === 'settings') { state.settings = payload; emit('settings', payload); return; }
  if (topic === 'projects') { // a ilha trocou o projeto ou mudou o perfil dele
    const changed = payload.activeProjectId !== state.activeProjectId;
    state.activeProjectId = payload.activeProjectId;
    refreshProjects().then(() => { if (changed) emit('active-project', state.activeProjectId); }).catch(() => {});
    return;
  }
  if (topic === 'cli') { state.cli = payload; renderStatus(); emit('cli', payload); return; }
  if (topic === 'update') { state.update = payload; renderStatus(); emit('update', payload); if (payload.status === 'downloaded') toast('Atualização baixada. Reinicie para aplicar.', 'ok', 5000); return; }
  if (topic === 'schedules-updated') { emit('schedules', null); return; }
}

function keys(e) {
  if (e.key === 'F1') { e.preventDefault(); showHelp(); return; }
  if (!e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const n = !e.shiftKey && NAV_ALL.find((x) => x.key === e.key);
  const act = n ? () => go(n.id) : e.shiftKey ? { f: toggleFocus }[k]
    : { n: newChat, k: openPalette, l: focusComposer, ',': () => go('config'), '/': showHelp }[k];
  if (act) { e.preventDefault(); act(); }
}
export function newChat() { if (state.route.view === 'chat' && !remote) emit('new-chat'); else go('chat', { novo: '1' }); }
function focusComposer() { if (state.route.view === 'chat') emit('focus-composer'); else go('chat'); }

async function boot() {
  const b = await call('app:bootstrap');
  Object.assign(state, { settings: b.settings, projects: b.projects, activeProjectId: b.activeProjectId, cli: b.cli && b.cli.checkedAt ? b.cli : null,
    ecoProfileId: b.ecoProfileId, unread: b.unread, activeRuns: b.activeRuns.map((r) => ({ ...r, waiting: false })), window: b.window, todayTokens: b.todayTokens, lists: b.lists, version: b.version, update: b.update });
  applyLook();
  renderProjectSwitch(); renderStatus(); renderGaugeMini(); renderNav();
  document.getElementById('projectSwitch').addEventListener('click', openProjectMenu);
  document.getElementById('searchBtn').addEventListener('click', openPalette);
  document.getElementById('focusBtn').addEventListener('click', toggleFocus);
  document.getElementById('helpBtn').addEventListener('click', showHelp);
  const gm = document.getElementById('gaugeMini');
  gm.addEventListener('click', () => go('consumo'));
  gm.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go('consumo'); } });
  window.claudio.on(onMainEvent);
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', keys);
  on('settings', () => { applyLook(); renderNav(); renderStatus(); mascot && mascot.configure(state.settings); });
  on('projects', renderProjectSwitch);
  if (!remote) mascot = new Mascot(document.getElementById('bench'), state.settings);
  window.addEventListener('resize', () => mascot && mascot.relayout());
  setInterval(refreshStatus, 60000);
  if (!location.hash && remote) location.hash = '#/overview';
  if (!location.hash) {
    const last = state.settings['update.lastRoute'];
    location.hash = !state.projects.some((p) => !p.general) && !state.settings['ui.onboarded'] ? '#/bemvindo' : last && /^#\/[\w-]+/.test(last) && !last.startsWith('#/bemvindo') ? last : '#/overview';
  }
  await route();
}

window.addEventListener('unhandledrejection', (e) => console.error('Erro não tratado:', e.reason && e.reason.stack ? e.reason.stack : e.reason));
window.addEventListener('error', (e) => console.error('Erro:', e.error && e.error.stack ? e.error.stack : e.message));

boot().catch((e) => {
  const main = document.getElementById('main');
  if (remote) mount(main, empty({ center: true, title: 'Não deu para abrir', text: e.message, action: btn('Tentar de novo', { kind: 'primary', icon: 'refresh', onClick: () => location.reload() }) }));
  else main.textContent = 'Falha ao iniciar a interface: ' + e.message;
});

export { refreshStatus };
