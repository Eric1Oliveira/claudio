import { h, icon, btn, fmt, mount, field, input, textarea, select, toggle, confirmDialog, toast, empty, eyebrow, debounce } from '../ui.js';
import { state, remote, call, go, on, activeProject } from '../store.js';
import { renderMarkdown } from '../markdown.js';
import { addProject } from '../app.js';

const STATUS = [{ value: 'ativa', label: 'Ativa (pode ir ao contexto)' }, { value: 'sugerida', label: 'Sugerida (aguarda aprovação)' }, { value: 'arquivada', label: 'Arquivada (fora do contexto)' }];
const SOURCE = { manual: 'manual', auto: 'automática', claude: 'do Claude' };

export default async function brain(root, params) {
  let project = activeProject();
  let filter = { category: null, status: null, special: null, q: '' };
  let notes = []; let all = []; let current = params.n ? Number(params.n) : null; let preview = false;
  const head = h('header', { class: 'view-head' });
  const catsEl = h('nav', { class: 'br-cats', 'aria-label': 'Categorias' });
  const listEl = h('div', { class: 'br-list' });
  const editorEl = h('div', { class: 'br-editor' });
  const search = input('', { placeholder: 'Buscar no cérebro (sem acento também)', onInput: debounce((v) => { filter.q = v; load(); }, 220), cls: 'br-search' });
  const body = h('div', { class: 'view-body flush br' }, catsEl, h('div', { class: 'br-mid' }, search, listEl), editorEl);
  root.append(head, body);
  const offs = [];
  const cats = state.lists.categories;
  const catLabel = Object.fromEntries(cats.map((c) => [c.key, c.label]));

  function renderHead() {
    mount(head, h('div', h('h1', { class: 'view-title' }, 'Cérebro'), h('p', { class: 'view-sub' }, project ? `Memória de ${project.name}. Só as notas relacionadas a cada pedido vão para o Claude, dentro de um orçamento de ~${fmt.int(state.settings['economy.contextBudget'])} tokens.` : 'Memória persistente por projeto.')),
      project ? h('div', { class: 'view-actions' },
        remote ? null : btn('Exportar .md', { icon: 'download', title: 'Exporta as notas em Markdown (compatível com Obsidian)', onClick: async () => { const r = await call('brain:export', { projectId: project.id }); if (r) toast(`${r.count} nota(s) exportadas em ${r.dir}`); } }),
        btn('Nova nota', { kind: 'primary', icon: 'plus', onClick: () => newNote() })) : null);
  }

  async function load() {
    if (!project) { notes = []; all = []; renderAll(); return; }
    all = await call('brain:list', { projectId: project.id });
    notes = filter.q ? await call('brain:list', { projectId: project.id, q: filter.q }) : all;
    if (filter.special === 'stale') notes = notes.filter((n) => n.stale);
    else if (filter.status) notes = notes.filter((n) => n.status === filter.status);
    else if (filter.category) notes = notes.filter((n) => n.category === filter.category && n.status !== 'arquivada');
    else notes = notes.filter((n) => n.status !== 'arquivada');
    renderAll();
  }

  function renderAll() { renderHead(); renderCats(); renderList(); renderEditor(); }

  function renderCats() {
    if (!project) { mount(catsEl); return; }
    const count = (fn) => all.filter(fn).length;
    const item = (label, active, n, onClick, warn) => h('button', { class: 'br-cat', 'aria-current': active ? 'true' : null, onclick: onClick }, h('span', { class: 'grow ellipsis' }, label), n ? h('span', { class: ['num', warn ? 'badge warn' : 'muted'] }, n) : null);
    const isAll = !filter.category && !filter.status && !filter.special;
    mount(catsEl,
      item('Todas as notas', isAll, count((n) => n.status !== 'arquivada'), () => setFilter({})),
      h('div', { class: 'br-sep' }),
      cats.map((c) => item(c.label, filter.category === c.key, count((n) => n.category === c.key && n.status !== 'arquivada'), () => setFilter({ category: c.key }))),
      h('div', { class: 'br-sep' }),
      item('Sugeridas pelo Claude', filter.status === 'sugerida', count((n) => n.status === 'sugerida'), () => setFilter({ status: 'sugerida' }), true),
      item('Possivelmente desatualizadas', filter.special === 'stale', count((n) => n.stale), () => setFilter({ special: 'stale' }), true),
      item('Arquivadas', filter.status === 'arquivada', count((n) => n.status === 'arquivada'), () => setFilter({ status: 'arquivada' })),
      h('div', { class: 'br-sep' }),
      h('button', { class: 'br-cat', 'aria-current': current === 'mapa' ? 'true' : null, onclick: () => { current = 'mapa'; renderList(); renderEditor(); } }, icon('folder', 'i-sm'), h('span', { class: 'grow' }, 'Mapa do projeto')));
  }

  function setFilter(f) { filter = { category: null, status: null, special: null, q: filter.q, ...f }; load(); }

  function renderList() {
    if (!project) { mount(listEl, empty({ title: 'Nenhum projeto ativo', text: 'Cada projeto tem seu próprio cérebro.', action: remote ? null : btn('Adicionar projeto', { kind: 'primary', onClick: addProject }) })); return; }
    mount(listEl, notes.length ? notes.map((n) => h('button', { class: 'br-note', 'aria-selected': String(n.id === current), onclick: () => { current = n.id; preview = false; renderList(); renderEditor(); } },
      h('div', { class: 'row' }, n.pinned ? icon('pin', 'i-sm') : null, h('b', { class: 'grow ellipsis' }, n.title)),
      h('div', { class: 'br-note-sum ellipsis' }, n.content.replace(/\s+/g, ' ').slice(0, 120) || '—'),
      h('div', { class: 'row small' }, h('span', { class: 'badge' }, catLabel[n.category] || n.category),
        n.status === 'sugerida' ? h('span', { class: 'badge brass' }, 'sugerida') : null, n.stale ? h('span', { class: 'badge warn', title: n.stale }, 'revisar') : null,
        h('span', { class: 'sp' }), h('span', { class: 'muted num' }, fmt.rel(n.updated_at)))))
      : h('p', { class: 'hint', style: { padding: '14px' } }, filter.q ? 'Nada encontrado para essa busca.' : 'Nenhuma nota aqui. Use "Nova nota" ou deixe o Claude sugerir aprendizados ao final das tarefas.'));
  }

  // No celular, as notas e a nota aberta são telas separadas.
  const back = () => (remote ? btn('Todas as notas', { kind: 'ghost', size: 'sm', icon: 'chevron-left', onClick: () => { current = null; renderList(); renderEditor(); } }) : null);
  async function renderEditor() {
    root.classList.toggle('open', current != null);
    if (!project) { mount(editorEl); return; }
    if (current === 'mapa' || current == null) return renderMap();
    const n = all.find((x) => x.id === current) || (current ? await call('brain:get', { memoryId: current }).catch(() => null) : null);
    if (!n) { current = null; root.classList.remove('open'); return renderMap(); }
    const draft = { title: n.title, category: n.category, tags: n.tags, content: n.content, pinned: !!n.pinned, status: n.status };
    const content = textarea(n.content, { rows: 14, onInput: (v) => { draft.content = v; } });
    const previewBox = h('div', { class: 'br-preview' });
    const showPreview = () => { mount(previewBox, renderMarkdown(linkify(draft.content), { onLink: (u) => call('app:openExternal', { url: u }) })); previewBox.querySelectorAll('code[data-wiki]').forEach(() => {}); };
    const contentWrap = h('div', { class: 'br-content' }, preview ? previewBox : content);
    if (preview) showPreview();
    const [versions, backlinks, similar] = await Promise.all([call('brain:versions', { memoryId: n.id }), call('brain:backlinks', { projectId: project.id, title: n.title }), call('brain:similar', { memoryId: n.id })]);

    const save = async () => {
      const r = await call('brain:update', { memoryId: n.id, patch: draft });
      toast('Nota salva'); current = r.id; await load();
    };
    mount(editorEl, h('div', { class: 'br-editor-inner' }, back(),
      h('div', { class: 'row' }, h('span', { class: 'badge' }, SOURCE[n.source] || n.source), h('span', { class: 'muted small' }, `versão ${n.version} · atualizada ${fmt.rel(n.updated_at)} · usada ${n.uses}× no contexto`), h('span', { class: 'sp' }),
        btn(preview ? 'Editar' : 'Visualizar', { size: 'sm', kind: 'ghost', icon: preview ? 'pencil' : 'file', onClick: () => { preview = !preview; renderEditor(); } })),
      n.stale ? h('div', { class: 'note warn' }, icon('alert'), h('div', n.stale)) : null,
      similar ? h('div', { class: 'note warn' }, icon('copy'), h('div', { class: 'grow' }, `Parecida com "${similar.title}" (${Math.round(similar.similarity * 100)}% em comum). Duplicatas gastam contexto à toa.`),
        btn('Abrir a outra', { size: 'sm', kind: 'ghost', onClick: () => { current = similar.id; renderList(); renderEditor(); } }),
        btn('Mesclar nela', { size: 'sm', onClick: async () => { await call('brain:merge', { keepId: similar.id, dropId: n.id }); current = similar.id; toast('Notas mescladas'); load(); } })) : null,
      n.status === 'sugerida' ? h('div', { class: 'note info' }, icon('info'), h('div', { class: 'grow' }, 'Sugerida pelo Claude. Fica fora do contexto até você aprovar.'), btn('Aprovar', { size: 'sm', kind: 'primary', onClick: async () => { await call('brain:update', { memoryId: n.id, patch: { status: 'ativa' } }); toast('Nota aprovada'); load(); } })) : null,
      field('Título', input(n.title, { onInput: (v) => { draft.title = v; } })),
      h('div', { class: 'grid-3' },
        field('Categoria', select(cats.map((c) => ({ value: c.key, label: c.label })), n.category, (v) => { draft.category = v; })),
        field('Situação', select(STATUS, n.status, (v) => { draft.status = v; })),
        field('Etiquetas', input(n.tags, { placeholder: 'separe por vírgula', onInput: (v) => { draft.tags = v; } }))),
      h('label', { class: 'row small' }, toggle(!!n.pinned, (v) => { draft.pinned = v; }), 'Fixar: vai em todo pedido deste projeto (dentro do orçamento)'),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Conteúdo'), contentWrap, h('span', { class: 'hint' }, 'Markdown. Ligue notas com [[Título da outra nota]].')),
      h('div', { class: 'row' }, btn('Salvar', { kind: 'primary', onClick: save }), h('span', { class: 'sp' }),
        btn('Apagar', { kind: 'danger', icon: 'trash', onClick: async () => {
          if (!(await confirmDialog({ title: 'Apagar esta nota?', message: 'A nota e o histórico de versões dela serão removidos. Para tirar do contexto sem apagar, use "Arquivada".', confirmLabel: 'Apagar', danger: true }))) return;
          await call('brain:remove', { memoryId: n.id }); current = null; toast('Nota apagada'); load();
        } })),
      backlinks.filter((b) => b.id !== n.id).length ? h('section', { class: 'section' }, eyebrow('Citada em'), h('div', { class: 'row-wrap' }, backlinks.filter((b) => b.id !== n.id).map((b) => h('button', { class: 'chip', onclick: () => { current = b.id; renderList(); renderEditor(); } }, icon('link'), b.title)))) : null,
      h('section', { class: 'section' }, eyebrow('Versões anteriores'),
        versions.length ? h('div', { class: 'br-versions' }, versions.map((v) => h('div', { class: 'br-version' },
          h('span', { class: 'num' }, `v${v.version}`), h('span', { class: 'grow ellipsis' }, `${v.title} — ${v.reason}`), h('span', { class: 'muted small num' }, fmt.dt(v.changed_at)),
          btn('Restaurar', { size: 'sm', kind: 'ghost', onClick: async () => { await call('brain:restore', { versionId: v.id }); toast(`Versão ${v.version} restaurada`); load(); } }))))
          : h('p', { class: 'muted small' }, 'Nenhuma alteração ainda.'))));
  }

  function linkify(text) { return String(text).replace(/\[\[([^\]]+)\]\]/g, (_, t) => `**↗ ${t}**`); }

  async function renderMap() {
    const p = project;
    const byCat = cats.map((c) => ({ ...c, n: all.filter((x) => x.category === c.key && x.status === 'ativa').length }));
    mount(editorEl, h('div', { class: 'br-editor-inner' }, back(),
      h('h2', { class: 'br-map-title' }, 'Mapa do projeto'),
      h('p', { class: 'hint' }, 'O que o Claude recebe em toda conversa nova deste projeto: regras de diretório, esta estrutura (lida localmente) e as notas relevantes ao pedido. Notas de objetivo, regras e preferências têm prioridade. O que já foi enviado na conversa não se repete.'),
      h('section', { class: 'section' }, eyebrow('Notas ativas por categoria'),
        h('div', { class: 'br-catgrid' }, byCat.map((c) => h('button', { class: 'br-catcell', onclick: () => setFilter({ category: c.key }) }, h('span', { class: 'num br-catn' }, c.n), h('span', { class: 'small' }, c.label))))),
      h('section', { class: 'section' }, eyebrow('Estrutura conhecida', btn('Reler', { size: 'sm', kind: 'ghost', icon: 'refresh', onClick: async () => { await call('projects:refresh', { projectId: p.id }); const { refreshProjects } = await import('../store.js'); await refreshProjects(); project = activeProject(); renderMap(); toast('Estrutura atualizada'); } })),
        h('p', { class: 'hint', style: { marginTop: 0 } }, `Tecnologias: ${p.stack || 'não detectadas'} · lida ${p.structure_at ? fmt.rel(p.structure_at) : '—'}`),
        h('pre', { class: 'structure mono selectable' }, p.structure || '(vazia)')),
      h('div', { class: 'row' }, btn('Nova nota de objetivo', { onClick: () => newNote('objetivo') }), btn('Nova regra', { onClick: () => newNote('regras') }), btn('Nova decisão', { onClick: () => newNote('decisoes') }))));
  }

  async function newNote(category) {
    const cat = category || filter.category || 'decisoes';
    const r = await call('brain:create', { projectId: project.id, data: { category: cat, title: `Nova nota (${catLabel[cat]})`, content: '' }, force: true });
    current = r.memory.id; preview = false;
    await load();
    const t = editorEl.querySelector('input'); if (t) { t.focus(); t.select(); }
  }

  renderHead();
  await load();
  offs.push(on('active-project', async () => { project = activeProject(); current = null; await load(); }));
  return { cleanup: () => offs.forEach((f) => f()), update: (p) => { if (p.n) { current = Number(p.n); renderEditor(); } } };
}
