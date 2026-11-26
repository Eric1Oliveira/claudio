import { h, icon, btn, fmt, mount, field, input, textarea, select, toggle, confirmDialog, toast, modal, empty } from '../ui.js';
import { state, call } from '../store.js';
import { EFFORT_LABEL } from '../widgets.js';

const SOURCE = { usuario: 'Usuário', projeto: 'Projeto', plugin: 'Plugin', claude: 'Claude Code' };
const MODE = { default: 'Todas', none: 'Nenhuma', selected: 'Pacote' };

export default async function skills(root, params) {
  let tab = params.t || 'instaladas';
  let data = null; let packs = []; let profiles = []; let q = '';
  const head = h('header', { class: 'view-head' });
  const tabsEl = h('div', { class: 'tabs', role: 'tablist' });
  const content = h('div');
  const body = h('div', { class: 'view-body' }, tabsEl, content);
  root.append(head, body);

  mount(head, h('div', h('h1', { class: 'view-title' }, 'Skills'), h('p', { class: 'view-sub' }, 'Escolha quais skills cada projeto e cada tarefa podem carregar. Isso vale só nas sessões abertas pelo CLAUDIO: o Claude Code no terminal continua como está.')),
    h('div', { class: 'view-actions' }, btn('Detectar de novo', { icon: 'refresh', onClick: async () => { data = await call('skills:scan'); toast(`${data.skills.length} skills encontradas`); render(); } })));

  async function load() { [data, packs, profiles] = await Promise.all([call('skills:list'), call('packs:list'), call('profiles:list')]); }

  function render() {
    mount(tabsEl, [['instaladas', 'Instaladas', data.skills.length], ['pacotes', 'Pacotes', packs.length], ['perfis', 'Perfis de trabalho', profiles.length]].map(([id, label, n]) =>
      h('button', { class: 'tab', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; render(); } }, label, h('span', { class: 'badge' }, n))));
    if (tab === 'instaladas') renderInstalled(); else if (tab === 'pacotes') renderPacks(); else renderProfiles();
  }

  function renderInstalled() {
    const list = data.skills.filter((s) => !q || (s.invoke + ' ' + s.description).toLowerCase().includes(q));
    const enabled = data.skills.filter((s) => s.enabled).length;
    const init = data.lastInit;
    const filterIn = input(q, { placeholder: 'Filtrar skills', onInput: (v) => { q = v.toLowerCase(); renderInstalledTable(); } });
    const tableBox = h('div');
    const renderInstalledTable = () => {
      const rows = data.skills.filter((s) => !q || (s.invoke + ' ' + s.description).toLowerCase().includes(q));
      mount(tableBox, rows.length ? h('table', { class: 'table skills-table' },
        h('thead', h('tr', h('th', 'Ativa'), h('th', 'Skill'), h('th', 'Origem'), h('th', { class: 'r', title: 'Descrição listada em toda sessão / conteúdo carregado quando usada' }, 'Tokens (lista / uso)'), h('th', 'Situação'))),
        h('tbody', rows.map((s) => h('tr', { class: !s.enabled ? 'off' : null },
          h('td', toggle(!!s.enabled, async (v) => { await call('skills:setEnabled', { key: s.key, enabled: v }); s.enabled = v ? 1 : 0; toast(v ? `${s.invoke} ativada` : `${s.invoke} desativada nas sessões do CLAUDIO`); }, { 'aria-label': `Ativar ${s.invoke}` })),
          h('td', h('div', { class: 'mono skill-name' }, s.invoke), h('div', { class: 'skill-desc' }, s.description || (s.source === 'claude' ? 'Skill embutida ou de plugin, informada pelo Claude Code.' : '—'))),
          h('td', h('span', { class: 'badge' }, SOURCE[s.source] || s.source)),
          h('td', { class: 'r num nowrap' }, s.listing_tokens ? `~${fmt.int(s.listing_tokens)}` : '—', h('span', { class: 'muted' }, ' / '), s.body_tokens ? `~${fmt.int(s.body_tokens)}` : '—'),
          h('td', h('div', { class: 'row-wrap' }, s.confirmed ? h('span', { class: 'badge ok', title: 'Apareceu na lista oficial da última sessão do Claude Code' }, 'confirmada') : h('span', { class: 'badge', title: 'Encontrada nos arquivos; ainda não vista numa sessão' }, 'só nos arquivos'),
            s.duplicated ? h('span', { class: 'badge warn', title: 'Existe outra skill com o mesmo nome em outra origem' }, 'nome repetido') : null))))))
        : empty({ title: 'Nenhuma skill encontrada', text: q ? 'Ajuste o filtro.' : 'Instale skills em ~/.claude/skills ou na pasta .claude/skills do projeto.' }));
    };
    renderInstalledTable();
    mount(content,
      h('div', { class: 'skills-stats' },
        h('div', h('span', { class: 'readout-num sm' }, fmt.int(enabled)), h('span', { class: 'muted' }, ` de ${data.skills.length} ativas`)),
        h('div', h('span', { class: 'readout-num sm' }, `~${fmt.int(data.listingTokens)}`), h('span', { class: 'muted' }, ' tokens de descrição por sessão nova '), h('span', { class: 'src src-estimado' }, 'estimado')),
        h('div', { class: 'muted small' }, init ? `Lista confirmada pelo Claude Code ${fmt.rel(init.at)} (${init.names.length} skills).` : 'Ainda não confirmada: a lista oficial chega na primeira tarefa feita pelo CLAUDIO.')),
      h('div', { class: 'note info', style: { margin: '14px 0' } }, icon('info'), h('div',
        h('b', 'Como a seleção economiza. '), 'Desativar uma skill impede que o conteúdo dela seja carregado (ela fica bloqueada por regra de permissão). Para tirar também a lista de descrições do contexto, use o modo "Nenhuma" no projeto, no perfil ou na própria tarefa.')),
      h('div', { class: 'row', style: { marginBottom: '10px' } }, filterIn),
      tableBox);
  }

  function renderPacks() {
    mount(content,
      h('div', { class: 'row', style: { marginBottom: '14px' } }, h('p', { class: 'hint grow', style: { margin: 0 } }, 'Pacotes agrupam skills por tipo de trabalho. Use-os em perfis, projetos ou numa tarefa específica. Só as skills instaladas entram; as que faltam aparecem riscadas.'),
        btn('Novo pacote', { kind: 'primary', icon: 'plus', onClick: () => editPack() })),
      packs.length ? h('div', { class: 'pack-grid' }, packs.map((p) => h('section', { class: 'panel pack' },
        h('div', { class: 'panel-head' }, h('h3', { class: 'panel-title' }, p.name), p.builtin ? h('span', { class: 'badge' }, 'sugerido') : null, h('span', { class: 'sp' }),
          btn('', { size: 'sm', kind: 'ghost', icon: 'pencil', title: 'Editar', onClick: () => editPack(p) }),
          btn('', { size: 'sm', kind: 'ghost', icon: 'trash', title: 'Excluir', onClick: async () => { if (await confirmDialog({ title: `Excluir o pacote "${p.name}"?`, message: 'Perfis que usam este pacote ficam sem pacote.', confirmLabel: 'Excluir', danger: true })) { packs = await call('packs:remove', { packId: p.id }); profiles = await call('profiles:list'); render(); } } })),
        h('p', { class: 'hint', style: { marginTop: 0 } }, p.description),
        h('div', { class: 'row-wrap' }, p.available.map((s) => h('span', { class: 'chip' }, s)), p.missing.map((s) => h('span', { class: 'chip missing', title: 'Não instalada' }, s))),
        h('div', { class: 'muted small', style: { marginTop: '10px' } }, `${p.available.length} instalada(s)`))))
        : empty({ title: 'Nenhum pacote', text: 'Crie o primeiro pacote.' }));
  }

  function editPack(p) {
    const draft = { id: p && p.id, name: p ? p.name : '', description: p ? p.description : '', skills: new Set(p ? p.skills : []) };
    const boxes = h('div', { class: 'pick-list' }, data.skills.map((s) => h('label', { class: 'pick-item' },
      h('input', { type: 'checkbox', checked: draft.skills.has(s.invoke), onchange: (e) => { if (e.target.checked) draft.skills.add(s.invoke); else draft.skills.delete(s.invoke); } }),
      h('span', { class: 'grow' }, h('b', s.invoke), h('small', { class: 'ellipsis' }, s.description || '—')))));
    modal({ title: p ? `Editar ${p.name}` : 'Novo pacote', wide: true, body: h('div', { class: 'stack' },
      h('div', { class: 'grid-2' }, field('Nome', input(draft.name, { onInput: (v) => { draft.name = v; } })), field('Descrição', input(draft.description, { onInput: (v) => { draft.description = v; } }))), boxes),
    actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: 'Salvar pacote', kind: 'primary', onClick: async () => {
      try { packs = await call('packs:save', { data: { ...draft, skills: [...draft.skills] } }); render(); toast('Pacote salvo'); } catch { return false; }
      return true;
    } }] });
  }

  function renderProfiles() {
    const packName = (id) => (packs.find((p) => p.id === id) || {}).name || '—';
    mount(content,
      h('div', { class: 'row', style: { marginBottom: '14px' } }, h('p', { class: 'hint grow', style: { margin: 0 } }, 'Um perfil junta skills, modelo, esforço, ferramentas e permissão. Aplique no projeto (Projetos › Padrões) ou escolha no chat.'),
        btn('Novo perfil', { kind: 'primary', icon: 'plus', onClick: () => editProfile() })),
      h('table', { class: 'table' },
        h('thead', h('tr', h('th', 'Perfil'), h('th', 'Skills'), h('th', 'Modelo'), h('th', 'Ferramentas'), h('th', 'Permissão'), h('th', ''))),
        h('tbody', profiles.map((p) => h('tr',
          h('td', h('b', p.name), h('div', { class: 'skill-desc' }, p.description)),
          h('td', p.skill_mode === 'selected' ? `Pacote ${packName(p.pack_id)}` : MODE[p.skill_mode] || p.skill_mode),
          h('td', `${p.model === 'auto' ? 'Automático' : p.model} · ${EFFORT_LABEL[p.effort] || p.effort}`),
          h('td', (state.lists.tools[p.tools_profile] || {}).label || p.tools_profile),
          h('td', state.lists.permissions[p.permission_mode] || p.permission_mode),
          h('td', { class: 'r nowrap' }, btn('', { size: 'sm', kind: 'ghost', icon: 'pencil', title: 'Editar', onClick: () => editProfile(p) }),
            btn('', { size: 'sm', kind: 'ghost', icon: 'trash', title: 'Excluir', onClick: async () => { if (await confirmDialog({ title: `Excluir o perfil "${p.name}"?`, message: 'Projetos que usam este perfil voltam ao padrão geral.', confirmLabel: 'Excluir', danger: true })) { profiles = await call('profiles:remove', { profileId: p.id }); render(); } } })))))));
  }

  function editProfile(p) {
    const d = { id: p && p.id, name: p ? p.name : '', description: p ? p.description : '', skill_mode: p ? p.skill_mode : 'none', pack_id: p ? p.pack_id : null,
      model: p ? p.model : 'auto', effort: p ? p.effort : 'auto', tools_profile: p ? p.tools_profile : 'edicao', permission_mode: p ? p.permission_mode : 'default' };
    const packSel = select([{ value: '', label: '—' }, ...packs.map((x) => ({ value: x.id, label: x.name }))], d.pack_id || '', (v) => { d.pack_id = v ? Number(v) : null; });
    modal({ title: p ? `Editar ${p.name}` : 'Novo perfil', body: h('div', { class: 'stack' },
      field('Nome', input(d.name, { onInput: (v) => { d.name = v; } })),
      field('Descrição', textarea(d.description, { rows: 2, onInput: (v) => { d.description = v; } })),
      h('div', { class: 'grid-2' },
        field('Skills', select([{ value: 'none', label: 'Nenhuma (contexto mínimo)' }, { value: 'selected', label: 'Só as do pacote' }, { value: 'default', label: 'Todas' }], d.skill_mode, (v) => { d.skill_mode = v; })),
        field('Pacote', packSel),
        field('Modelo', select([{ value: 'auto', label: 'Automático' }, ...state.lists.models.map((m) => ({ value: m.alias, label: m.label }))], d.model, (v) => { d.model = v; })),
        field('Esforço', select([{ value: 'auto', label: 'Automático' }, ...state.lists.efforts.map((e) => ({ value: e, label: EFFORT_LABEL[e] }))], d.effort, (v) => { d.effort = v; })),
        field('Ferramentas', select(Object.entries(state.lists.tools).map(([k, v]) => ({ value: k, label: v.label })), d.tools_profile, (v) => { d.tools_profile = v; })),
        field('Permissão', select(Object.entries(state.lists.permissions).map(([k, v]) => ({ value: k, label: v })), d.permission_mode, (v) => { d.permission_mode = v; })))),
    actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: 'Salvar perfil', kind: 'primary', onClick: async () => {
      if (d.skill_mode === 'selected' && !d.pack_id) { toast('Escolha o pacote do perfil', 'warn'); return false; }
      try { profiles = await call('profiles:save', { data: d }); render(); toast('Perfil salvo'); } catch { return false; }
      return true;
    } }] });
  }

  await load();
  render();
  return { update: (p) => { if (p.t) { tab = p.t; render(); } } };
}
