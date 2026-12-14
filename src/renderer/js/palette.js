// Ctrl+K: trocar de projeto ou voltar a qualquer conversa digitando um pedaço do nome.
import { h, icon, btn, mount, fmt } from './ui.js';
import { state, remote, call, go } from './store.js';
import { convStatus } from './widgets.js';
import { setActive, addProject, newChat } from './app.js';

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export async function openPalette() {
  const layer = document.getElementById('layer');
  if (layer.querySelector('.palette')) return;
  let convs = []; let rows = []; let at = 0;
  const field = h('input', { class: 'palette-in', placeholder: 'Projeto ou conversa…', 'aria-label': 'Buscar projeto ou conversa' });
  const list = h('div', { class: 'palette-list', role: 'listbox' });
  const root = h('div', h('div', { class: 'backdrop', onclick: close }), h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Busca rápida' }, h('div', { class: 'palette-top' }, icon('search'), field, remote ? btn('', { kind: 'ghost', icon: 'x', title: 'Fechar', onClick: close }) : h('kbd', 'Esc')), list));
  function close() { root.remove(); document.removeEventListener('keydown', keys, true); }

  function draw() {
    const q = plain(field.value).split(/\s+/).filter(Boolean);
    const hit = (...t) => { const all = plain(t.join(' ')); return q.every((w) => all.includes(w)); };
    const running = new Set(state.activeRuns.map((r) => r.conversationId));
    const groups = [
      // O projeto aberto vai para o fim: Ctrl+K e Enter voltam ao anterior.
      ['Projetos', state.projects.filter((p) => hit(p.name)).sort((a, b) => (a.id === state.activeProjectId) - (b.id === state.activeProjectId)).slice(0, q.length ? 8 : 5).map((p) => ({ ic: 'folder', label: p.name, side: p.id === state.activeProjectId ? h('span', { class: 'badge brass' }, 'aberto') : h('span', { class: 'muted small' }, p.last_conversation_at ? fmt.rel(p.last_conversation_at) : ''), run: () => setActive(p.id) }))],
      ['Conversas', convs.filter((c) => hit(c.title, c.project_name)).slice(0, 8).map((c) => ({ ic: 'chat', label: c.title, sub: c.project_name, side: [convStatus(c, { running: running.has(c.id), quiet: true }), h('span', { class: 'muted small' }, fmt.rel(c.updated_at))], run: () => go('chat', { c: c.id }) }))],
      ['Ações', [{ ic: 'plus', label: 'Nova conversa', run: newChat }, ...(remote ? [] : [{ ic: 'folder', label: 'Adicionar projeto', run: addProject }]), { ic: 'chart', label: 'Ver limite da assinatura', run: () => go('consumo') }, { ic: 'gear', label: 'Configurações', run: () => go('config') }].filter((a) => hit(a.label))],
    ];
    rows = groups.flatMap(([, items]) => items); at = Math.min(at, Math.max(0, rows.length - 1));
    let i = 0;
    mount(list, rows.length ? groups.filter(([, items]) => items.length).map(([name, items]) => [h('div', { class: 'menu-label' }, name), items.map((r) => {
      const n = i++;
      return h('button', { class: 'palette-row', role: 'option', 'aria-selected': String(n === at), tabIndex: -1, onmousemove: () => { if (at !== n) { at = n; mark(); } }, onclick: () => pick(n) },
        icon(r.ic), h('span', { class: 'grow ellipsis' }, r.label, r.sub ? h('small', r.sub) : null), r.side || null);
    })]) : h('p', { class: 'muted', style: { padding: '14px 12px' } }, 'Nada com esse nome.'));
  }
  function mark() { [...list.querySelectorAll('.palette-row')].forEach((el, n) => { el.setAttribute('aria-selected', String(n === at)); if (n === at) el.scrollIntoView({ block: 'nearest' }); }); }
  function pick(n) { const r = rows[n]; if (!r) return; close(); r.run(); }
  function keys(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; mark(); } }
    else if (e.key === 'Enter') { e.preventDefault(); pick(at); }
  }
  field.addEventListener('input', () => { at = 0; draw(); });
  document.addEventListener('keydown', keys, true);
  layer.append(root); draw(); field.focus();
  convs = await call('conv:recent', { limit: 60 }, { quiet: true }).catch(() => []);
  if (root.isConnected) draw();
}
