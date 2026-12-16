import { h, icon, btn, fmt, mount, field, input, textarea, select, confirmDialog, toast, empty, eyebrow, modal } from '../ui.js';
import { state, remote, call, go, on, refreshProjects } from '../store.js';
import { addProject, setActive } from '../app.js';
import { EFFORT_LABEL, convStatus } from '../widgets.js';

export default async function projects(root, params) {
  let selected = params.p ? Number(params.p) : state.activeProjectId;
  let open = !!params.p; // no celular, a lista e o projeto são telas separadas
  let tab = params.aba === 'ajustes' ? 'ajustes' : 'conversas';
  const head = h('header', { class: 'view-head' });
  const listEl = h('div', { class: 'pj-list' });
  const detailEl = h('div', { class: 'pj-detail' });
  const body = h('div', { class: 'view-body flush pj' }, listEl, detailEl);
  root.append(head, body);
  const offs = [];
  let profiles = [];

  mount(head, h('div', h('h1', { class: 'view-title' }, 'Projetos'), h('p', { class: 'view-sub' }, 'Volte a qualquer conversa ou comece outra. O cérebro do projeto vale para todas.')),
    remote ? null : h('div', { class: 'view-actions' }, btn('Adicionar projeto', { kind: 'primary', icon: 'plus', onClick: async () => { const p = await addProject(); if (p) { selected = p.id; render(); } } })));

  function renderList() {
    mount(listEl, state.projects.length ? state.projects.map((p) => h('button', { class: 'pj-item', 'aria-selected': String(p.id === selected), onclick: () => { if (remote) { go('projetos', { p: p.id }); return; } selected = p.id; history.replaceState(null, '', `#/projetos?p=${p.id}`); render(); } },
      h('div', { class: 'row' }, h('b', { class: 'grow ellipsis' }, p.name), p.id === state.activeProjectId ? h('span', { class: 'badge brass' }, 'aberto') : null, !p.exists ? h('span', { class: 'badge err' }, 'pasta sumiu') : null),
      h('div', { class: 'muted small ellipsis', title: p.path }, p.last_conversation_at ? `${fmt.rel(p.last_conversation_at)} · ${p.last_conversation_title}` : 'Nenhuma conversa ainda')))
      : h('div', { style: { padding: '16px' } }, empty({ title: 'Nenhum projeto', text: remote ? 'Adicione a pasta do projeto no CLAUDIO do PC.' : 'Adicione a pasta principal de um projeto para começar.', action: remote ? null : btn('Adicionar projeto', { kind: 'primary', icon: 'plus', onClick: addProject }) })));
  }

  const newIn = async (p) => { if (p.id !== state.activeProjectId) await setActive(p.id); go('chat', { novo: '1' }); };
  function top(p) {
    return [h('div', { class: 'pj-top' }, remote ? btn('', { kind: 'ghost', icon: 'chevron-left', title: 'Voltar para os projetos', onClick: () => go('projetos') }) : null, h('div', { class: 'grow' }, h('h2', { class: 'pj-name' }, p.name), h('div', { class: 'mono small muted selectable' }, p.path)),
      p.id !== state.activeProjectId ? btn('Abrir este projeto', { icon: 'check', onClick: async () => { await setActive(p.id); } }) : h('span', { class: 'badge brass' }, 'Projeto aberto'),
      btn('Nova conversa', { kind: 'primary', icon: 'plus', onClick: () => newIn(p) })),
    !p.exists ? h('div', { class: 'note warn' }, icon('alert'), h('div', { class: 'grow' }, 'A pasta deste projeto não foi encontrada. Ela pode ter mudado de lugar.'), remote ? null : btn('Escolher a pasta de novo', { size: 'sm', onClick: async () => { const r = await call('projects:changePath', { projectId: p.id }); if (r) { await refreshProjects(); render(); } } })) : null,
    h('div', { class: 'tabs', role: 'tablist' }, [['conversas', 'Conversas'], ['ajustes', 'Ajustes']].map(([id, label]) => h('button', { class: 'tab', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; render(); } }, label)))];
  }

  async function renderConversations(p) {
    const convs = await call('conv:list', { projectId: p.id });
    if (p.id !== selected || tab !== 'conversas') return;
    const active = new Set(state.activeRuns.map((r) => r.conversationId));
    mount(detailEl, h('div', { class: 'pj-detail-inner' }, top(p),
      convs.length ? h('div', { class: 'pj-convs' }, convs.map((c, i) => h('button', { class: ['pj-conv', i === 0 && 'first'], onclick: () => go('chat', { c: c.id }) },
        icon(c.kind === 'agendada' ? 'clock' : 'chat'),
        h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, c.title), h('span', { class: 'row muted small' }, fmt.dt(c.updated_at), ` · ${fmt.n(c.msgs, 'mensagem', 'mensagens')}`)),
        convStatus(c, { running: active.has(c.id) }),
        h('span', { class: ['btn', i === 0 && 'btn-primary', i > 0 && 'btn-sm'], title: 'Continuar esta conversa' }, icon('play'), i === 0 ? 'Continuar esta conversa' : 'Continuar'))))
        : empty({ title: 'Nenhuma conversa ainda', text: 'Peça a primeira coisa ao Claude neste projeto.', action: btn('Nova conversa', { kind: 'primary', icon: 'plus', onClick: () => newIn(p) }) })));
  }

  async function renderDetail() {
    const p = state.projects.find((x) => x.id === selected);
    if (!p) { mount(detailEl, state.projects.length ? h('p', { class: 'muted', style: { padding: '28px' } }, 'Escolha um projeto na lista.') : null); return; }
    if (tab === 'conversas') { await renderConversations(p); return; }
    const stats = await call('projects:stats', { projectId: p.id });
    const draft = { name: p.name, description: p.description, notes: p.notes };
    const save = async () => {
      await call('projects:update', { projectId: p.id, patch: draft });
      await refreshProjects(); toast('Projeto salvo'); render();
    };
    const modelOpts = [{ value: 'auto', label: 'Automático (seletor)' }, ...state.lists.models.map((m) => ({ value: m.alias, label: m.label }))];
    const effortOpts = [{ value: 'auto', label: 'Automático' }, ...state.lists.efforts.map((e) => ({ value: e, label: EFFORT_LABEL[e] }))];
    const update = async (patch) => { await call('projects:update', { projectId: p.id, patch }); await refreshProjects(); render(); };

    const rules = h('div', { class: 'rules' }, p.model_rules.map((r, i) => h('div', { class: 'rule' },
      h('code', r.pattern), icon('chevron-right', 'i-sm'), h('span', `${r.model}${r.effort && r.effort !== 'auto' ? ' · ' + EFFORT_LABEL[r.effort] : ''}`), h('span', { class: 'sp' }),
      btn('', { kind: 'ghost', size: 'sm', icon: 'x', title: 'Remover regra', onClick: () => update({ model_rules: p.model_rules.filter((_, k) => k !== i) }) }))));
    const rPattern = input('', { placeholder: 'palavra ou expressão, ex.: css|layout' });
    const rModel = select(state.lists.models.map((m) => ({ value: m.alias, label: m.label })), 'haiku');
    const rEffort = select(effortOpts, 'auto');

    const toolIn = input('', { placeholder: 'ex.: Bash(npm test)  ou  Edit' });

    mount(detailEl, h('div', { class: 'pj-detail-inner' }, top(p),

      h('section', { class: 'section' }, eyebrow('Informações'),
        h('div', { class: 'stack' },
          field('Nome', input(p.name, { onInput: (v) => { draft.name = v; } })),
          field('Descrição curta', textarea(p.description, { rows: 2, onInput: (v) => { draft.description = v; } }), 'Vai junto no contexto de toda tarefa deste projeto (até 600 caracteres). Seja direto.'),
          field('Anotações do projeto', textarea(p.notes, { rows: 4, onInput: (v) => { draft.notes = v; } }), 'Só para você: não são enviadas ao Claude. Para contexto, use o Cérebro.'),
          h('div', btn('Salvar alterações', { kind: 'primary', onClick: save })))),

      h('section', { class: 'section' }, eyebrow('Pastas'),
        h('div', { class: 'pj-dir' }, icon('folder'), h('div', { class: 'grow' }, h('b', 'Principal'), h('div', { class: 'mono small selectable' }, p.path)),
          remote ? null : btn('Explorer', { size: 'sm', icon: 'external', onClick: () => call('local:action', { projectId: p.id, action: 'open-folder' }) }),
          remote ? null : btn('VS Code', { size: 'sm', icon: 'code', onClick: () => call('local:action', { projectId: p.id, action: 'open-vscode' }) }),
          remote ? null : btn('Trocar pasta', { size: 'sm', onClick: async () => { const r = await call('projects:changePath', { projectId: p.id }); if (r) { await refreshProjects(); render(); } } })),
        p.extra_dirs.map((d) => h('div', { class: 'pj-dir' }, icon('lock'), h('div', { class: 'grow' }, h('b', 'Autorizado'), h('div', { class: 'mono small' }, d)),
          btn('Remover', { size: 'sm', kind: 'ghost', onClick: async () => { await call('projects:removeDir', { projectId: p.id, dir: d }); await refreshProjects(); render(); } }))),
        remote ? null : h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Autorizar outra pasta', { size: 'sm', icon: 'plus', onClick: async () => { const r = await call('projects:addDir', { projectId: p.id }); if (r) { await refreshProjects(); render(); } } }),
          h('span', { class: 'hint' }, 'O Claude só entra em outras pastas se você autorizar, uma a uma.'))),

      h('section', { class: 'section' }, eyebrow('Padrões das tarefas'),
        h('div', { class: 'grid-2' },
          field('Perfil de trabalho', select([{ value: '', label: 'Nenhum' }, ...profiles.map((x) => ({ value: x.id, label: x.name }))], p.profile_id || '', (v) => update({ profile_id: v || null })), 'Define skills, ferramentas e permissão de partida.'),
          field('Skills', select([{ value: 'inherit', label: 'Do perfil / padrão geral' }, { value: 'none', label: 'Nenhuma (contexto mínimo)' }, { value: 'default', label: 'Todas' }, { value: 'selected', label: `Selecionadas (${p.skills.length})` }], p.skill_mode, (v) => v === 'selected' ? chooseSkills(p) : update({ skill_mode: v }))),
          field('Modelo padrão', select(modelOpts, p.default_model, (v) => update({ default_model: v })), 'Automático usa o seletor econômico.'),
          field('Esforço padrão', select(effortOpts, p.default_effort, (v) => update({ default_effort: v })))),
        p.skill_mode === 'selected' ? h('div', { class: 'row-wrap', style: { marginTop: '10px' } }, p.skills.map((s) => h('span', { class: 'chip' }, s)), btn('Alterar', { size: 'sm', kind: 'ghost', onClick: () => chooseSkills(p) })) : null),

      h('section', { class: 'section' }, eyebrow('Regras de modelo do projeto'),
        h('p', { class: 'hint', style: { marginTop: 0 } }, 'Quando o pedido contém o padrão, este modelo é usado no lugar do automático. A primeira regra que combinar vale.'),
        rules,
        h('div', { class: 'rule-add' }, rPattern, rModel, rEffort, btn('Adicionar', { size: 'sm', icon: 'plus', onClick: () => {
          if (!rPattern.value.trim()) { toast('Informe o padrão', 'warn'); return; }
          update({ model_rules: [...p.model_rules, { pattern: rPattern.value.trim(), model: rModel.value, effort: rEffort.value }] });
        } }))),

      h('section', { class: 'section' }, eyebrow('Permissões permanentes'),
        h('p', { class: 'hint', style: { marginTop: 0 } }, 'Ferramentas que o Claude pode usar neste projeto sem pedir. Aparecem aqui quando você escolhe "Permitir sempre" no chat.'),
        p.allowed_tools.length ? h('div', { class: 'row-wrap' }, p.allowed_tools.map((t) => h('span', { class: 'chip x' }, h('code', t), h('button', { title: 'Remover', 'aria-label': `Remover ${t}`, onclick: async () => { await call('projects:removeTool', { projectId: p.id, rule: t }); await refreshProjects(); render(); } }, icon('x', 'i-sm')))))
          : h('p', { class: 'muted small' }, 'Nenhuma. Tudo que altera arquivos ou roda comandos pede autorização.'),
        h('div', { class: 'rule-add' }, toolIn, btn('Adicionar', { size: 'sm', icon: 'plus', onClick: async () => { if (!toolIn.value.trim()) return; await call('projects:addTool', { projectId: p.id, rule: toolIn.value }); await refreshProjects(); render(); } }))),

      h('section', { class: 'section' }, eyebrow('Estrutura conhecida', btn('Reler agora', { size: 'sm', kind: 'ghost', icon: 'refresh', onClick: async () => { await call('projects:refresh', { projectId: p.id }); await refreshProjects(); render(); toast('Estrutura atualizada'); } })),
        h('p', { class: 'hint', style: { marginTop: 0 } }, `Lida localmente ${p.structure_at ? fmt.rel(p.structure_at) : '—'}, sem tokens. Vai no início de cada conversa para o Claude não sair procurando arquivo. Tecnologias: ${p.stack || 'não detectadas'}.`),
        h('pre', { class: 'structure mono selectable' }, p.structure || '(vazia)')),

      h('section', { class: 'section' }, eyebrow('Histórico'),
        h('dl', { class: 'kv' }, h('dt', 'Tarefas pelo CLAUDIO'), h('dd', { class: 'num' }, fmt.int(stats.runs)),
          h('dt', 'Concluídas / com erro'), h('dd', { class: 'num' }, `${fmt.int(stats.ok || 0)} / ${fmt.int(stats.errors || 0)}`),
          h('dt', 'Tokens'), h('dd', { class: 'num' }, fmt.tokens(stats.tokens)),
          h('dt', 'Equivalente em API'), h('dd', { class: 'num' }, fmt.usd(stats.cost)),
          h('dt', 'Última tarefa'), h('dd', stats.last ? fmt.dt(stats.last) : '—'))),

      p.general ? null : h('section', { class: 'section danger-zone' }, eyebrow('Remover'),
        h('div', { class: 'row' }, h('p', { class: 'hint grow', style: { margin: 0 } }, 'Tira o projeto do CLAUDIO junto com o cérebro, as conversas e os agendamentos dele. A pasta e os arquivos no disco não são tocados.'),
          btn('Remover projeto', { kind: 'danger', icon: 'trash', onClick: async () => {
            if (!(await confirmDialog({ title: `Remover "${p.name}"?`, message: 'O cérebro, as conversas e os agendamentos deste projeto serão apagados do CLAUDIO. Os arquivos no disco continuam intactos. Um backup automático é feito todo dia em Configurações › Backup.', confirmLabel: 'Remover', danger: true }))) return;
            await call('projects:remove', { projectId: p.id }); await refreshProjects();
            const { state: st } = await import('../store.js'); selected = st.activeProjectId; render(); toast('Projeto removido');
          } })))));
  }

  async function chooseSkills(p) {
    const [{ skills }, packs] = await Promise.all([call('skills:list'), call('packs:list')]);
    const chosen = new Set(p.skills);
    const boxes = h('div', { class: 'pick-list' });
    const draw = () => mount(boxes, skills.filter((s) => s.enabled).map((s) => h('label', { class: 'pick-item' },
      h('input', { type: 'checkbox', checked: chosen.has(s.invoke), onchange: (e) => { if (e.target.checked) chosen.add(s.invoke); else chosen.delete(s.invoke); } }),
      h('span', { class: 'grow' }, h('b', s.invoke), h('small', { class: 'ellipsis' }, s.description || '—')))));
    draw();
    modal({ title: `Skills de ${p.name}`, wide: true, body: h('div', { class: 'stack' },
      h('div', { class: 'row-wrap' }, h('span', { class: 'muted small' }, 'Adicionar pacote:'), packs.map((pk) => btn(pk.name, { size: 'sm', onClick: () => { pk.available.forEach((n) => chosen.add(n)); draw(); } }))), boxes),
    actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: 'Salvar', kind: 'primary', onClick: async () => { await call('projects:update', { projectId: p.id, patch: { skills: [...chosen], skill_mode: chosen.size ? 'selected' : 'none' } }); await refreshProjects(); render(); } }] });
  }

  async function render() { root.classList.toggle('open', open); renderList(); await renderDetail(); }

  profiles = await call('profiles:list');
  await refreshProjects();
  if (!state.projects.some((p) => p.id === selected)) selected = state.activeProjectId;
  await render();
  offs.push(on('active-project', (id) => { selected = id; render(); }));
  // Enquanto a pessoa edita os ajustes, nada é redesenhado por baixo dela.
  offs.push(on('run', (ev) => { if (tab === 'conversas' && (ev.type === 'start' || ev.type === 'done')) render(); }));
  return { cleanup: () => offs.forEach((f) => f()), update: (prm) => { open = !!prm.p; root.classList.toggle('open', open); if (prm.p) { selected = Number(prm.p); tab = prm.aba === 'ajustes' ? 'ajustes' : 'conversas'; render(); } } };
}
