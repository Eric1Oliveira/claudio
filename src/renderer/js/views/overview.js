// Início: voltar ao que estava fazendo em um clique, ou começar algo novo no projeto aberto.
import { h, icon, btn, fmt, mount, empty } from '../ui.js';
import { state, remote, call, go, on, activeProject } from '../store.js';
import { windowSummary, gauge, convStatus } from '../widgets.js';
import { addProject, setActive } from '../app.js';

export default async function home(root) {
  const body = h('div', { class: 'view-body' });
  root.append(body);
  const offs = [];

  // O campo vive fora do desenho da tela: atualizar os painéis não apaga o que está sendo escrito.
  const ta = h('textarea', { class: 'composer-input', rows: 1, 'aria-label': 'Novo pedido' });
  const ask = h('div', { class: 'composer home-ask' }, h('div', { class: 'composer-box' }, ta, btn('Enviar', { kind: 'primary', icon: 'send', onClick: start })));
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !remote) { e.preventDefault(); start(); } });
  function start() { const text = ta.value.trim(); if (!text) { ta.focus(); return; } state.pendingPrompt = text; go('chat', { novo: '1' }); }

  const running = () => new Set(state.activeRuns.map((r) => r.conversationId));
  const open = (id) => go('chat', { c: id });

  function problem() {
    const cli = state.cli;
    if (!cli || (cli.found && cli.auth && cli.auth.loggedIn)) return null;
    return h('div', { class: 'card err' }, icon('alert'), h('div', { class: 'grow' }, h('b', cli.found ? 'O Claude está sem login' : 'O Claude não foi encontrado neste computador'),
      h('p', cli.found ? 'Abra o Terminal, digite "claude" e entre na sua conta.' : 'Instale o Claude Code para o CLAUDIO funcionar.'), h('div', { class: 'row-wrap' }, btn('Resolver', { kind: 'primary', onClick: () => go('config', { s: 'claude' }) }))));
  }

  const ACTION = { running: 'Acompanhar', waiting_answer: 'Responder agora', waiting_permission: 'Ver pedido', error: 'Ver o que houve', cancelled: 'Retomar' };
  function resumeBlock(last) {
    if (!last) return null;
    const live = running().has(last.id); const label = ACTION[live ? 'running' : last.last_status] || 'Continuar esta conversa';
    return h('button', { class: ['home-last', !live && last.last_status === 'waiting_answer' && 'asking'], onclick: () => open(last.id) },
      h('span', { class: 'grow' }, h('small', 'Última conversa'), h('b', { class: 'ellipsis' }, last.title), h('span', { class: 'row' }, h('span', { class: 'muted small' }, fmt.rel(last.updated_at)), convStatus(last, { running: live }))),
      h('span', { class: 'btn btn-primary' }, icon('play'), label));
  }

  function projectCard(p) {
    const active = p.id === state.activeProjectId; const id = p.last_conversation_id;
    return h('div', { class: ['home-project', active && 'active'] },
      h('button', { class: 'hp-main', title: active ? 'Projeto aberto' : 'Abrir este projeto', onclick: () => (active ? go('projetos', { p: p.id }) : setActive(p.id)) },
        h('span', { class: 'row' }, icon(p.general ? 'chat' : 'folder'), h('b', { class: 'grow ellipsis' }, p.name), active ? h('span', { class: 'badge brass' }, 'aberto') : !p.exists ? h('span', { class: 'badge err' }, 'pasta sumiu') : null),
        h('span', { class: 'hp-last ellipsis' }, id ? p.last_conversation_title : p.general ? 'Peça qualquer coisa, sem projeto' : 'Nenhuma conversa ainda'),
        h('span', { class: 'row muted small' }, id ? fmt.rel(p.last_conversation_at) : p.general ? '' : p.stack || '', id ? convStatus(p, { running: running().has(id), quiet: true }) : null)),
      id ? h('button', { class: 'hp-go', title: `Continuar: ${p.last_conversation_title}`, onclick: () => open(id) }, 'Continuar', icon('chevron-right', 'i-sm'))
        : h('button', { class: 'hp-go', onclick: async () => { if (!active) await setActive(p.id); go('chat', { novo: '1' }); } }, 'Começar', icon('chevron-right', 'i-sm')));
  }

  let turn = 0;
  async function render() {
    const p = activeProject(); const mine = ++turn;
    if (!p) { mount(body, empty(remote ? { center: true, title: 'Nenhum projeto ainda', text: 'Adicione a pasta do projeto no CLAUDIO do PC. Ele aparece aqui na hora.' } : { center: true, title: 'Escolha a pasta de um projeto', text: 'O Claude trabalha sempre dentro da pasta de um projeto seu.', action: btn('Escolher pasta', { kind: 'primary', icon: 'folder', onClick: addProject }) })); return; }
    const [convs, eco, scheds] = await Promise.all([call('conv:list', { projectId: p.id }), call('economy:summary', { days: 30 }), call('schedules:list')]);
    if (mine !== turn) return;
    const chats = convs.filter((c) => c.kind !== 'agendada'); const w = windowSummary(state.window); const s = eco.summary;
    ta.placeholder = p.general ? 'Pergunte ou peça qualquer coisa: cuidar do PC, tirar uma dúvida, começar um projeto…' : remote ? 'O que você quer fazer?' : `O que você quer fazer em ${p.name}?`;
    const typing = document.activeElement === ta;
    const next = scheds.find((x) => x.enabled && x.next_run_at); const saved = s.enough && s.percent >= 0.01;

    mount(body, h('div', { class: 'home' }, problem(),
      h('section', { class: 'home-hero' }, h('div', { class: 'home-hello' }, h('h1', p.name), h('span', { class: 'sp' }),
        remote ? null : btn('Abrir pasta', { kind: 'ghost', size: 'sm', icon: 'folder', onClick: () => call('local:action', { projectId: p.id, action: 'open-folder' }) }), remote ? null : btn('VS Code', { kind: 'ghost', size: 'sm', icon: 'code', onClick: () => call('local:action', { projectId: p.id, action: 'open-vscode' }) })),
      ask, resumeBlock(chats[0])),
      chats.length > 1 ? h('section', h('div', { class: 'home-head' }, h('h2', 'Outras conversas'), h('span', { class: 'sp' }), btn('Ver todas', { kind: 'ghost', size: 'sm', onClick: () => go('projetos', { p: p.id }) })),
        h('div', { class: 'home-convs' }, chats.slice(1, 6).map((c) => h('button', { class: 'ov-row', onclick: () => open(c.id) }, icon('chat'), h('span', { class: 'grow ellipsis' }, c.title), convStatus(c, { running: running().has(c.id), quiet: true }), h('span', { class: 'muted small nowrap' }, fmt.rel(c.updated_at)))))) : null,
      h('section', h('div', { class: 'home-head' }, h('h2', 'Projetos'), h('span', { class: 'sp' }), remote ? null : btn('Adicionar', { kind: 'ghost', size: 'sm', icon: 'plus', onClick: addProject })),
        h('div', { class: 'home-projects' }, state.projects.slice(0, 6).map(projectCard)),
        state.projects.length > 6 ? h('button', { class: 'linkish quiet', onclick: () => go('projetos') }, `Ver os ${state.projects.length} projetos`) : null),
      h('section', { class: 'home-facts' },
        h('button', { class: 'fact', onclick: () => go('consumo') }, h('span', 'Limite da assinatura (5 h)'), h('b', w.pct != null ? fmt.pct(w.pct) : w.status || 'Sem leitura'), gauge(w.pct, w.level), h('small', [w.resetsAt ? `Volta às ${fmt.time(w.resetsAt)}` : '', w.week ? `Semana: ${fmt.pct(w.week.pct)}` : ''].filter(Boolean).join(' · ') || 'Aparece depois da primeira tarefa')),
        h('button', { class: 'fact', onclick: () => go('economia') }, h('span', 'Economia em 30 dias'), h('b', saved ? fmt.pct(s.percent) : 'Medindo…'), h('small', saved ? `Estimativa: ${fmt.usd(s.savedCost)} a menos em uso equivalente` : 'Aparece depois das primeiras tarefas')),
        next ? h('button', { class: 'fact', onclick: () => go('agendador') }, h('span', 'Próximo agendamento'), h('b', { class: 'ellipsis' }, next.name), h('small', fmt.dt(next.next_run_at))) : null)));
    if (typing) ta.focus();
  }

  await render();
  if (!remote) ta.focus(); // no celular o teclado cobriria a tela
  offs.push(on('active-project', render), on('usage', render), on('cli', render), on('projects', render));
  return { cleanup: () => { turn++; offs.forEach((f) => f()); } };
}
