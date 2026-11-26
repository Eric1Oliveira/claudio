import { h, icon, btn, fmt, mount, confirmDialog, empty } from '../ui.js';
import { state, call, go, on } from '../store.js';

export default async function notifications(root) {
  let kind = null;
  const head = h('header', { class: 'view-head' });
  const body = h('div', { class: 'view-body' });
  root.append(head, body);
  const offs = [];
  const kinds = state.lists.notifyKinds;

  mount(head, h('div', h('h1', { class: 'view-title' }, 'Notificações'), h('p', { class: 'view-sub' }, 'Tarefas, erros, limites, consumo, agendamentos, atualizações e conexão. Escolha em Configurações o que aparece aqui e o que vira aviso do Windows.')),
    h('div', { class: 'view-actions' },
      btn('Marcar todas como lidas', { icon: 'check', onClick: async () => { state.unread = await call('notif:markRead', {}); render(); } }),
      btn('Limpar', { kind: 'ghost', icon: 'trash', onClick: async () => { if (await confirmDialog({ title: 'Apagar todas as notificações?', message: 'Não dá para desfazer.', confirmLabel: 'Apagar', danger: true })) { await call('notif:clear'); state.unread = 0; render(); } } }),
      btn('Configurar', { kind: 'ghost', icon: 'gear', onClick: () => go('config', { s: 'notificacoes' }) })));

  async function render() {
    const list = await call('notif:list');
    const shown = list.filter((n) => !kind || n.kind === kind);
    const filters = h('div', { class: 'row-wrap', style: { marginBottom: '16px' } },
      h('button', { class: ['chip', !kind && 'accent'], onclick: () => { kind = null; render(); } }, 'Todas', h('b', list.length)),
      Object.entries(kinds).map(([k, label]) => { const n = list.filter((x) => x.kind === k).length; return n ? h('button', { class: ['chip', kind === k && 'accent'], onclick: () => { kind = k; render(); } }, label, h('b', n)) : null; }));
    mount(body, filters, shown.length ? h('div', { class: 'notif-list' }, shown.map((n) => h('div', { class: ['notif', !n.read && 'unread'] },
      h('span', { class: `dot ${n.level === 'error' ? 'err' : n.level === 'warn' ? 'warn' : n.level === 'success' ? 'ok' : ''}` }),
      h('div', { class: 'grow' }, h('div', { class: 'row' }, h('b', n.title), h('span', { class: 'badge' }, kinds[n.kind] || n.kind)), n.body ? h('div', { class: 'notif-body selectable' }, n.body) : null),
      h('span', { class: 'muted small num nowrap', title: fmt.dt(n.created_at) }, fmt.rel(n.created_at)),
      n.link ? btn('Abrir', { size: 'sm', onClick: async () => { await call('notif:markRead', { notificationId: n.id }); open(n.link); } }) : null,
      !n.read ? btn('', { size: 'sm', kind: 'ghost', icon: 'check', title: 'Marcar como lida', onClick: async () => { state.unread = await call('notif:markRead', { notificationId: n.id }); render(); } }) : null,
      btn('', { size: 'sm', kind: 'ghost', icon: 'x', title: 'Apagar', onClick: async () => { state.unread = await call('notif:remove', { notificationId: n.id }); render(); } }))))
      : empty({ title: 'Nenhuma notificação', text: kind ? 'Nada deste tipo.' : 'Quando algo acontecer, aparece aqui.' }));
  }

  function open(link) {
    if (link.view === 'chat') go('chat', { c: link.conversationId });
    else go(link.view, link.scheduleRunId ? { run: link.scheduleRunId } : {});
  }

  await render();
  offs.push(on('notification', () => render()));
  return { cleanup: () => offs.forEach((f) => f()) };
}
