import { h, icon, btn, fmt, mount, src, empty, eyebrow } from '../ui.js';
import { state, call, go, on, activeProject } from '../store.js';
import { windowPanel, modelLabel } from '../widgets.js';
import { addProject } from '../app.js';

export default async function overview(root) {
  const head = h('header', { class: 'view-head' });
  const body = h('div', { class: 'view-body' });
  root.append(head, body);
  const offs = [];

  async function render() {
    const p = activeProject();
    mount(head,
      h('div', h('h1', { class: 'view-title' }, 'Visão geral'), h('p', { class: 'view-sub' }, p ? `${p.name} · ${p.path}` : 'Nenhum projeto ativo')),
      h('div', { class: 'view-actions' },
        p ? btn('Abrir pasta', { icon: 'folder', onClick: () => call('local:action', { projectId: p.id, action: 'open-folder' }) }) : null,
        p ? btn('VS Code', { icon: 'code', onClick: () => call('local:action', { projectId: p.id, action: 'open-vscode' }) }) : null,
        btn('Nova conversa', { kind: 'primary', icon: 'plus', onClick: () => go('chat', { novo: '1' }) })));

    if (!state.projects.length) {
      mount(body, h('div', { class: 'ov-first' },
        h('div', { class: 'eyebrow plain' }, 'Primeiro passo'),
        h('h2', { class: 'ov-first-title' }, 'Cadastre a pasta de um projeto'),
        h('p', { class: 'view-sub' }, 'O CLAUDIO trabalha sempre dentro da pasta do projeto ativo. Ele lê a estrutura localmente, sem gastar tokens, e entrega ao Claude só o necessário para cada pedido.'),
        h('div', { class: 'row', style: { marginTop: '18px' } }, btn('Adicionar projeto', { kind: 'primary', icon: 'plus', onClick: addProject }), btn('Ver configurações do Claude Code', { kind: 'ghost', onClick: () => go('config', { s: 'claude' }) }))));
      return;
    }

    const [ov, eco, convs, scheds, notifs, stats] = await Promise.all([
      call('usage:overview', { days: 7 }), call('economy:summary', { days: 30 }),
      p ? call('conv:list', { projectId: p.id }) : [], call('schedules:list'), call('notif:list'), p ? call('projects:stats', { projectId: p.id }) : null,
    ]);
    const c = ov.compare;
    const s = eco.summary;
    const cli = state.cli;

    const today = h('section', { class: 'panel ov-today' },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Hoje'), src('observado')),
      h('div', { class: 'readout' }, h('span', { class: 'readout-num' }, fmt.tokens(c.today.tokens)), h('span', { class: 'readout-unit' }, 'tokens')),
      h('dl', { class: 'kv' },
        h('dt', 'Ontem'), h('dd', { class: 'num' }, `${fmt.tokens(c.yesterday.tokens)} `, h('span', { class: 'muted' }, `(${fmt.delta(c.today.tokens, c.yesterday.tokens)})`)),
        h('dt', 'Chamadas ao modelo'), h('dd', { class: 'num' }, fmt.int(c.today.calls)),
        h('dt', 'Equivalente em API'), h('dd', { class: 'num' }, fmt.usd(c.today.cost), ' ', src('estimado'))),
      h('p', { class: 'hint' }, 'Inclui todo uso do Claude Code neste PC (terminal, VS Code e CLAUDIO). O equivalente em API é só referência: a assinatura não cobra por token.'));

    const economy = h('section', { class: 'panel ov-eco', role: 'button', tabIndex: 0, onclick: () => go('economia') },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Economia · 30 dias'), src('estimado')),
      s.enough
        ? [h('div', { class: 'readout' }, h('span', { class: 'readout-num' }, fmt.pct(s.percent, 1)), h('span', { class: 'readout-unit' }, 'estimado')),
          h('dl', { class: 'kv' }, h('dt', 'Evitado'), h('dd', { class: 'num' }, fmt.usd(s.savedCost)),
            h('dt', 'Maior desperdício'), h('dd', s.waste[0] ? `${s.waste[0].label} (${s.waste[0].n}×)` : 'nenhum detectado'))]
        : [h('div', { class: 'readout' }, h('span', { class: 'readout-num muted' }, '—')), h('p', { class: 'hint' }, 'Ainda sem dados suficientes. A economia aparece depois das primeiras tarefas feitas pelo CLAUDIO, sempre com a base declarada.')]);

    const recent = h('section', { class: 'panel ov-recent' },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Conversas recentes'), h('span', { class: 'sp' }), btn('Ver todas', { kind: 'ghost', size: 'sm', onClick: () => go('chat') })),
      convs.length ? h('div', { class: 'ov-list' }, convs.slice(0, 6).map((cv) => h('button', { class: 'ov-row', onclick: () => go('chat', { c: cv.id }) },
        icon(cv.kind === 'agendada' ? 'clock' : 'chat'), h('span', { class: 'grow ellipsis' }, cv.title),
        cv.last_status === 'waiting_permission' ? h('span', { class: 'badge warn' }, 'aguardando') : cv.last_status === 'error' ? h('span', { class: 'badge err' }, 'erro') : null,
        h('span', { class: 'muted small num' }, fmt.rel(cv.updated_at)))))
        : empty({ title: 'Nenhuma conversa neste projeto', text: 'Comece pelo Chat. O modelo é escolhido automaticamente para gastar o mínimo.', action: btn('Abrir o Chat', { kind: 'primary', onClick: () => go('chat', { novo: '1' }) }) }));

    const proj = h('section', { class: 'panel ov-project' },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Projeto ativo'), h('span', { class: 'sp' }), btn('Editar', { kind: 'ghost', size: 'sm', icon: 'pencil', onClick: () => go('projetos', { p: p.id }) })),
      h('dl', { class: 'kv' },
        h('dt', 'Tecnologias'), h('dd', p.stack || 'não detectadas'),
        h('dt', 'Memória'), h('dd', `${p.memory_count} nota(s) no cérebro`),
        h('dt', 'Diretórios'), h('dd', `principal${p.extra_dirs.length ? ` + ${p.extra_dirs.length} autorizado(s)` : ' apenas'}`),
        h('dt', 'Tarefas'), h('dd', { class: stats && stats.runs ? 'num' : null }, stats && stats.runs ? `${stats.runs} · ${fmt.tokens(stats.tokens)} tokens` : 'nenhuma ainda'),
        h('dt', 'Estrutura lida'), h('dd', p.structure_at ? fmt.rel(p.structure_at) : '—')));

    const lastInit = cli && cli.found;
    const claude = h('section', { class: 'panel ov-claude' },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Claude Code'), h('span', { class: 'sp' }), btn('Configurar', { kind: 'ghost', size: 'sm', onClick: () => go('config', { s: 'claude' }) })),
      !cli ? h('p', { class: 'hint' }, 'Verificando…')
        : !cli.found ? h('div', { class: 'note warn' }, icon('alert'), h('div', cli.error || 'Não encontrado.'))
          : h('dl', { class: 'kv' },
            h('dt', 'Versão'), h('dd', { class: 'num' }, cli.version || '—'),
            h('dt', 'Login'), h('dd', cli.auth && cli.auth.loggedIn ? `${cli.auth.method === 'claude.ai' ? 'Conta Claude' : cli.auth.method} · plano ${cli.auth.plan || '—'}` : h('span', { class: 'badge err' }, 'sem login')),
            h('dt', 'Cobrança'), h('dd', state.settings['claude.blockPaidApi'] ? [icon('shield', 'i-sm'), ' só a assinatura (API paga bloqueada)'] : h('span', { class: 'badge warn' }, 'bloqueio de API desligado')),
            h('dt', 'Mais usado (7 d)'), h('dd', lastInit && ov.byModel[0] ? modelLabel(ov.byModel[0].model) : '—')));

    const upcoming = scheds.filter((x) => x.enabled && x.next_run_at).slice(0, 4);
    const sched = h('section', { class: 'panel ov-sched' },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Próximos agendamentos'), h('span', { class: 'sp' }), btn('Agendador', { kind: 'ghost', size: 'sm', onClick: () => go('agendador') })),
      upcoming.length ? h('div', { class: 'ov-list' }, upcoming.map((x) => h('div', { class: 'ov-row static' }, icon('clock'), h('span', { class: 'grow ellipsis' }, x.name), h('span', { class: 'muted small num' }, fmt.dt(x.next_run_at)))))
        : h('p', { class: 'hint' }, 'Nada agendado.'));

    const notes = h('section', { class: 'panel ov-notif' },
      h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Avisos'), h('span', { class: 'sp' }), btn('Todos', { kind: 'ghost', size: 'sm', onClick: () => go('notificacoes') })),
      notifs.length ? h('div', { class: 'ov-list' }, notifs.slice(0, 5).map((n) => h('div', { class: ['ov-row static', !n.read && 'unread'] },
        h('span', { class: `dot ${n.level === 'error' ? 'err' : n.level === 'warn' ? 'warn' : n.level === 'success' ? 'ok' : ''}` }), h('span', { class: 'grow ellipsis' }, n.title), h('span', { class: 'muted small num' }, fmt.rel(n.created_at)))))
        : h('p', { class: 'hint' }, 'Sem avisos.'));

    mount(body, h('div', { class: 'ov-grid' },
      h('section', { class: 'panel ov-window', role: 'button', tabIndex: 0, onclick: () => go('consumo') }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Uso da assinatura')), windowPanel(state.window)),
      today, economy, recent, proj, claude, sched, notes));
  }

  await render();
  offs.push(on('active-project', render), on('usage', () => render()), on('cli', render));
  return { cleanup: () => offs.forEach((f) => f()) };
}
