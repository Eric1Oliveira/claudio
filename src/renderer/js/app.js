// Inicialização, navegação, barra de status e eventos vindos do processo principal.
import { h, icon, mount, fmt, menu, toast } from './ui.js';
import { state, on, emit, call, go, parseHash, activeProject, refreshProjects } from './store.js';
import { windowSummary, gauge, PHASE } from './widgets.js';
import { Mascot } from './mascot.js';

const NAV = [
  { group: 'Trabalho' },
  { id: 'overview', label: 'Visão geral', icon: 'gauge', key: '1' },
  { id: 'chat', label: 'Chat', icon: 'chat', key: '2' },
  { id: 'projetos', label: 'Projetos', icon: 'folder', key: '3' },
  { id: 'cerebro', label: 'Cérebro', icon: 'brain', key: '4' },
  { group: 'Controle' },
  { id: 'skills', label: 'Skills', icon: 'puzzle', key: '5' },
  { id: 'modelos', label: 'Modelos', icon: 'cpu', key: '6' },
  { id: 'agendador', label: 'Agendador', icon: 'clock', key: '7' },
  { group: 'Medição' },
  { id: 'consumo', label: 'Consumo', icon: 'chart', key: '8' },
  { id: 'economia', label: 'Economia', icon: 'leaf', key: '9' },
  { id: 'notificacoes', label: 'Notificações', icon: 'bell' },
  { group: 'Sistema' },
  { id: 'config', label: 'Configurações', icon: 'gear' },
];
const VIEWS = {
  overview: './views/overview.js', chat: './views/chat.js', projetos: './views/projects.js', cerebro: './views/brain.js',
  skills: './views/skills.js', modelos: './views/models.js', agendador: './views/scheduler.js', consumo: './views/usage.js',
  economia: './views/economy.js', notificacoes: './views/notifications.js', config: './views/settings.js',
};

let current = null; // { id, cleanup }
let mascot = null;

function applyLook() {
  const s = state.settings;
  document.documentElement.dataset.theme = s['ui.theme'] === 'claro' ? 'claro' : 'grafite';
  document.documentElement.classList.toggle('reduce-motion', !!s['ui.reduceMotion']);
  document.getElementById('app').classList.toggle('collapsed', !!s['ui.sidebarCollapsed']);
}

function renderNav() {
  const nav = document.getElementById('nav');
  const running = state.activeRuns.length > 0;
  mount(nav, NAV.map((n) => {
    if (n.group) return h('div', { class: 'nav-group' }, n.group);
    const badge = n.id === 'notificacoes' && state.unread ? h('span', { class: 'nav-badge' }, state.unread > 99 ? '99+' : state.unread) : null;
    const live = n.id === 'chat' && running ? h('span', { class: 'nav-live', title: 'Tarefa em andamento' }) : null;
    return h('button', { class: 'nav-item', 'aria-current': state.route.view === n.id ? 'page' : null, title: n.label + (n.key ? ` (Ctrl+${n.key})` : ''), onclick: () => go(n.id) },
      icon(n.icon), h('span', { class: 'nav-label' }, n.label), badge, live);
  }), h('button', { class: 'nav-item', style: { marginTop: 'auto' }, title: 'Recolher ou expandir a barra lateral', onclick: toggleSidebar }, icon('sidebar'), h('span', { class: 'nav-label' }, state.settings['ui.sidebarCollapsed'] ? 'Expandir' : 'Recolher')));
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

async function openProjectMenu() {
  const anchor = document.getElementById('projectSwitch');
  const items = [{ header: 'Projetos' }];
  for (const p of state.projects) items.push({ label: p.name, sub: p.path, checked: p.id === state.activeProjectId, onClick: () => setActive(p.id) });
  if (!state.projects.length) items.push({ label: 'Nenhum projeto ainda', disabled: true });
  items.push({ sep: true }, { label: 'Adicionar projeto…', icon: 'plus', onClick: addProject }, { label: 'Gerenciar projetos', icon: 'folder', onClick: () => go('projetos') });
  menu(anchor, items, { width: 340 });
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
  const cli = state.cli;
  const items = [];
  if (!cli) items.push(h('span', { class: 'sb-item' }, h('span', { class: 'spinner', style: { width: '10px', height: '10px' } }), 'Verificando Claude Code…'));
  else if (!cli.found) items.push(h('button', { class: 'sb-item', onclick: () => go('config', { s: 'claude' }) }, h('span', { class: 'dot err' }), 'Claude Code não encontrado'));
  else {
    const logged = cli.auth && cli.auth.loggedIn;
    items.push(h('button', { class: 'sb-item', title: cli.path || '', onclick: () => go('config', { s: 'claude' }) }, h('span', { class: `dot ${logged ? 'ok' : 'err'}` }),
      `Claude Code ${cli.version || ''}`, logged && cli.auth.plan ? ` · ${cli.auth.plan[0].toUpperCase()}${cli.auth.plan.slice(1)}` : '', logged ? '' : ' · sem login'));
  }
  const runs = state.activeRuns;
  if (runs.length) {
    const r = runs[0];
    const ph = r.waiting ? PHASE.aguardando : PHASE[r.phase] || PHASE.pensando;
    items.push(h('button', { class: 'sb-item', onclick: () => go('chat', { c: r.conversationId }) }, h('span', { class: 'dot live' }), `${ph.label}${r.detail && r.phase !== 'pensando' ? ': ' + r.detail.replace(/^\S+\s/, '') : ''}`.slice(0, 80), runs.length > 1 ? ` · +${runs.length - 1}` : ''));
  } else items.push(h('span', { class: 'sb-item' }, h('span', { class: 'dot' }), 'Ocioso'));
  const w = windowSummary(state.window);
  items.push(h('button', { class: 'sb-item', onclick: () => go('consumo'), title: 'Informado pela sua conta do Claude' },
    h('span', { class: `dot ${w.level === 'none' ? '' : w.level}` }), w.status ? `${w.type}: ${w.pct != null ? fmt.pct(w.pct) : w.status}${w.resetsAt ? ' · reinicia ' + fmt.time(w.resetsAt) : ''}${w.week ? ` · semana ${fmt.pct(w.week.pct)}` : ''}` : `${w.type}: sem dado recente`));
  items.push(h('button', { class: 'sb-item', onclick: () => go('consumo'), title: 'Somado dos registros locais do Claude Code' }, `Hoje: ${fmt.tokens(state.todayTokens)} tokens`));
  items.push(h('span', { class: 'sp' }));
  const u = state.update;
  if (u && ['available', 'downloading', 'downloaded'].includes(u.status)) {
    const label = u.status === 'downloaded' ? 'Reiniciar para atualizar' : u.status === 'downloading' ? `Baixando ${u.progress || 0}%` : 'Atualização disponível';
    items.push(h('button', { class: 'sb-item', style: { color: '#f0a33c', fontWeight: '600' }, title: 'Abrir Configurações › Atualizações', onclick: () => go('config', { s: 'atualizacoes' }) }, icon('download', 'i-sm'), label));
  }
  if (state.settings['claude.blockPaidApi']) items.push(h('span', { class: 'sb-item', title: 'O CLAUDIO remove chaves de API do ambiente e interrompe execuções que tentem cobrar fora da assinatura.' }, icon('shield', 'i-sm'), 'API paga bloqueada'));
  mount(bar, items);
}

function renderGaugeMini() {
  const el = document.getElementById('gaugeMini');
  const w = windowSummary(state.window);
  const right = w.pct != null ? fmt.pct(w.pct) : w.status || 'sem dado';
  mount(el, h('div', { class: 'gm-top' }, h('span', w.type), h('b', right)), gauge(w.pct, w.level),
    h('div', { class: 'gm-sub' }, w.resetsAt ? `Reinicia ${fmt.time(w.resetsAt)}` : '', w.week ? `${w.resetsAt ? ' · ' : ''}Semana ${fmt.pct(w.week.pct)}` : w.resetsAt ? '' : `${fmt.tokens(w.observed ? w.observed.tokens : 0)} tok na janela`));
  el.setAttribute('role', 'button'); el.tabIndex = 0; el.title = 'Abrir Consumo';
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
  if (same && current.update) { current.update(r.params); return; }
  if (current && current.cleanup) current.cleanup();
  const main = document.getElementById('main');
  const mod = await import(VIEWS[r.view]);
  const holder = h('div', { class: 'view' });
  mount(main, holder);
  const res = await mod.default(holder, r.params) || {};
  current = { id: r.view, cleanup: res.cleanup, update: res.update };
  main.focus({ preventScroll: true });
}

function onMainEvent({ topic, payload }) {
  if (topic === 'run') {
    const ev = payload;
    if (ev.type === 'usage-updated' || ev.type === 'usage-window') { refreshStatus(); emit('usage', ev); return; }
    if (ev.type === 'start') state.activeRuns = [...state.activeRuns.filter((r) => r.runId !== ev.runId), { runId: ev.runId, conversationId: ev.conversationId, projectId: ev.projectId, phase: 'iniciando', detail: '', startedAt: new Date().toISOString(), scheduled: ev.scheduled }];
    else if (ev.type === 'phase') state.activeRuns = state.activeRuns.map((r) => (r.runId === ev.runId ? { ...r, phase: ev.phase, detail: ev.detail } : r));
    else if (ev.type === 'done') state.activeRuns = state.activeRuns.filter((r) => r.runId !== ev.runId);
    if (['start', 'phase', 'done'].includes(ev.type)) { renderStatus(); renderNav(); renderTitlebarRun(); }
    emit('run', ev);
    if (mascot) mascot.onRun(ev);
    return;
  }
  if (topic === 'notification') {
    state.unread += payload.id ? 1 : 0; renderNav();
    const viewingChat = state.route.view === 'chat';
    if (payload.level === 'error' || payload.level === 'warn' || (!viewingChat && payload.kind !== 'consumo')) toast(payload.title, payload.level === 'error' ? 'err' : payload.level === 'warn' ? 'warn' : 'ok', 4200);
    if (mascot && payload.kind === 'limite') mascot.react('worried');
    emit('notification', payload);
    return;
  }
  if (topic === 'navigate') {
    const p = payload || {};
    if (p.view === 'chat') go('chat', { c: p.conversationId, novo: p.newConversation ? '1' : null });
    else if (p.view) go(p.view, p.scheduleRunId ? { run: p.scheduleRunId } : {});
    return;
  }
  if (topic === 'cli') { state.cli = payload; renderStatus(); emit('cli', payload); return; }
  if (topic === 'update') { state.update = payload; renderStatus(); emit('update', payload); if (payload.status === 'downloaded') toast('Atualização baixada. Reinicie para aplicar.', 'ok', 5000); return; }
  if (topic === 'schedules-updated') { emit('schedules', null); return; }
}

function keys(e) {
  if (!e.ctrlKey || e.altKey) return;
  const n = NAV.find((x) => x.key === e.key);
  if (n) { e.preventDefault(); go(n.id); return; }
  if (e.key.toLowerCase() === 'n' && !e.shiftKey) { e.preventDefault(); go('chat', { novo: '1' }); return; }
  if (e.key.toLowerCase() === 'k') { e.preventDefault(); openProjectMenu(); return; }
  if (e.key === ',') { e.preventDefault(); go('config'); }
}

async function boot() {
  const b = await call('app:bootstrap');
  Object.assign(state, { settings: b.settings, projects: b.projects, activeProjectId: b.activeProjectId, cli: b.cli && b.cli.checkedAt ? b.cli : null,
    unread: b.unread, activeRuns: b.activeRuns.map((r) => ({ ...r, waiting: false })), window: b.window, todayTokens: b.todayTokens, lists: b.lists, version: b.version, update: b.update });
  applyLook();
  renderProjectSwitch(); renderStatus(); renderGaugeMini(); renderNav();
  document.getElementById('projectSwitch').addEventListener('click', openProjectMenu);
  const gm = document.getElementById('gaugeMini');
  gm.addEventListener('click', () => go('consumo'));
  gm.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go('consumo'); } });
  window.claudio.on(onMainEvent);
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', keys);
  on('settings', () => { applyLook(); renderStatus(); mascot && mascot.configure(state.settings); });
  on('projects', renderProjectSwitch);
  mascot = new Mascot(document.getElementById('bench'), state.settings);
  window.addEventListener('resize', () => mascot && mascot.relayout());
  setInterval(refreshStatus, 60000);
  if (!location.hash) {
    const last = state.settings['update.lastRoute'];
    location.hash = last && /^#\/[\w-]+/.test(last) ? last : (state.projects.length ? '#/overview' : '#/projetos');
  }
  await route();
}

window.addEventListener('unhandledrejection', (e) => console.error('Erro não tratado:', e.reason && e.reason.stack ? e.reason.stack : e.reason));
window.addEventListener('error', (e) => console.error('Erro:', e.error && e.error.stack ? e.error.stack : e.message));

boot().catch((e) => { document.getElementById('main').textContent = 'Falha ao iniciar a interface: ' + e.message; });

export { refreshStatus };
