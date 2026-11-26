import { h, icon, btn, fmt, mount, menu, modal, confirmDialog, promptDialog, toast, debounce, empty, input, src } from '../ui.js';
import { state, call, go, on, activeProject } from '../store.js';
import { renderMarkdown } from '../markdown.js';
import { PHASE, modelLabel, EFFORT_LABEL } from '../widgets.js';
import { addProject } from '../app.js';

const TOOL_ICON = { lendo: 'file', editando: 'pencil', executando: 'terminal', pesquisando: 'search', skill: 'puzzle', subagente: 'layers', planejando: 'check', ferramenta: 'bolt' };
const SKILL_MODE = { inherit: 'Do projeto', default: 'Todas', none: 'Nenhuma', selected: 'Selecionadas' };
const openLink = (url) => call('app:openExternal', { url });
const stripTags = (t) => String(t).replace(/<\/?claudio-[a-z]+[^>]*>/g, '');

export default async function chat(root, params) {
  const offs = [];
  let project = activeProject();
  let convId = params.c ? Number(params.c) : null;
  let conv = null; let messages = []; let convs = []; let showArchived = false; let filter = '';
  let pendingNew = false;
  const live = new Map(); // runId -> { steps, text, phase, detail, startedAt }
  let opts = freshOpts();
  let preview = null; let brainPreview = null;

  function freshOpts() { return { model: 'auto', effort: 'auto', skillMode: 'inherit', skills: null, toolsProfile: null, permissionMode: null, profileId: null }; }

  // ---------- estrutura ----------
  const listEl = h('div', { class: 'chat-convs' });
  const searchEl = input('', { placeholder: 'Buscar conversa', onInput: (v) => { filter = v.toLowerCase(); renderList(); }, cls: 'chat-search' });
  const aside = h('aside', { class: 'chat-aside' },
    h('div', { class: 'chat-aside-head' }, h('span', { class: 'eyebrow plain' }, 'Conversas'), h('span', { class: 'sp' }),
      btn('', { icon: 'archive', kind: 'ghost', size: 'sm', title: 'Mostrar arquivadas', onClick: () => { showArchived = !showArchived; loadList(); } }),
      btn('Nova', { icon: 'plus', size: 'sm', onClick: () => newConversation() })),
    searchEl, listEl);
  const headEl = h('header', { class: 'chat-head' });
  const threadEl = h('div', { class: 'thread', role: 'log', 'aria-live': 'polite' });
  const localEl = h('div', { class: 'local-hints' });
  const ta = h('textarea', { class: 'composer-input', rows: 1, placeholder: 'Peça algo ao Claude neste projeto…  (Enter envia · Shift+Enter quebra linha)', 'aria-label': 'Mensagem' });
  const sendBtn = btn('Enviar', { kind: 'primary', icon: 'send', onClick: () => send() });
  const stopBtn = btn('Parar', { kind: 'danger', icon: 'stop', onClick: () => stop() });
  const chipsEl = h('div', { class: 'composer-chips' });
  const reasonEl = h('div', { class: 'composer-reason' });
  const composer = h('div', { class: 'composer' }, h('div', { class: 'composer-box' }, ta, h('div', { class: 'composer-actions' }, stopBtn, sendBtn)), h('div', { class: 'composer-bar' }, chipsEl, reasonEl));
  const mainEl = h('section', { class: 'chat-main' }, headEl, threadEl, h('div', { class: 'composer-wrap' }, localEl, composer));
  const body = h('div', { class: 'view-body flush chat' }, aside, mainEl);
  root.append(body);

  ta.addEventListener('input', () => { autosize(); schedulePreview(); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  function autosize() { ta.style.height = 'auto'; ta.style.height = Math.min(220, ta.scrollHeight) + 'px'; }

  // ---------- dados ----------
  async function loadList() {
    if (!project) { convs = []; renderList(); return; }
    convs = await call('conv:list', { projectId: project.id, archived: showArchived });
    renderList();
  }

  async function openConversation(id) {
    convId = id; live.clear();
    if (!id) { conv = null; messages = []; renderAll(); return; }
    try {
      [conv, messages] = await Promise.all([call('conv:get', { conversationId: id }), call('conv:messages', { conversationId: id })]);
    } catch { conv = null; messages = []; convId = null; }
    if (conv && project && conv.project_id !== project.id) {
      const other = state.projects.find((p) => p.id === conv.project_id);
      if (other) { const { setActive } = await import('../app.js'); await setActive(other.id); project = other; await loadList(); }
    }
    for (const r of state.activeRuns) if (r.conversationId === convId) live.set(r.runId, { steps: [], text: '', phase: r.phase, detail: r.detail, startedAt: r.startedAt });
    renderAll();
    scrollBottom(true);
  }

  function newConversation() {
    convId = null; conv = null; messages = []; live.clear(); opts = freshOpts();
    if (location.hash.includes('c=')) history.replaceState(null, '', '#/chat');
    renderAll(); ta.focus(); schedulePreview();
  }

  // ---------- render ----------
  function renderAll() { renderList(); renderHead(); renderThread(); renderComposer(); }

  function renderList() {
    if (!project) { mount(listEl); return; }
    const items = convs.filter((c) => !filter || c.title.toLowerCase().includes(filter));
    const runningIds = new Set(state.activeRuns.map((r) => r.conversationId));
    mount(listEl, items.length ? items.map((c) => h('button', { class: 'conv-item', 'aria-selected': String(c.id === convId), onclick: () => { go('chat', { c: c.id }); } },
      h('div', { class: 'conv-title ellipsis' }, c.kind === 'agendada' ? icon('clock', 'i-sm') : null, c.title),
      h('div', { class: 'conv-meta' },
        runningIds.has(c.id) ? h('span', { class: 'dot live' }) : c.last_status === 'waiting_permission' ? h('span', { class: 'badge warn' }, 'aguardando') : c.last_status === 'error' ? h('span', { class: 'badge err' }, 'erro') : null,
        h('span', { class: 'num' }, fmt.rel(c.updated_at)), c.msgs ? h('span', `· ${c.msgs} msg`) : null)))
      : h('p', { class: 'hint', style: { padding: '8px 10px' } }, showArchived ? 'Nenhuma conversa arquivada.' : filter ? 'Nada encontrado.' : 'Nenhuma conversa ainda.'));
  }

  function cacheInfo() {
    if (!conv || !conv.claude_session_id) return null;
    const ttl = conv.cache_ttl_min || 5;
    const left = ttl - (Date.now() - Date.parse(conv.updated_at)) / 60000;
    return left > 0 ? { warm: true, text: `Cache quente por ~${Math.ceil(left)} min`, tip: 'Continuar agora relê o contexto do cache, que custa 10% do normal.' }
      : { warm: false, text: 'Cache frio', tip: 'A próxima mensagem recria o contexto da conversa inteira. Para conversas longas, prefira continuar em nova conversa com resumo.' };
  }

  function renderHead() {
    if (!project) { mount(headEl); return; }
    if (!conv) { mount(headEl, h('div', { class: 'chat-title' }, h('h1', 'Nova conversa'), h('span', { class: 'muted small' }, project.name))); return; }
    const c = cacheInfo();
    const ctxTok = conv.last_context_tokens || 0;
    const warnCtx = ctxTok > (state.settings['economy.warnContextTokens'] || 120000);
    mount(headEl,
      h('div', { class: 'chat-title' }, h('h1', { class: 'ellipsis', title: 'Clique para renomear', onclick: rename }, conv.title),
        h('div', { class: 'row small muted' },
          conv.last_model ? h('span', { class: 'chip' }, icon('cpu'), modelLabel(conv.last_model)) : null,
          c ? h('span', { class: ['chip', c.warm && 'accent'], title: c.tip }, icon('bolt'), c.text) : h('span', { class: 'chip' }, 'Sessão nova'),
          ctxTok ? h('span', { class: ['chip', warnCtx && 'accent'], title: 'Tokens que cada nova chamada envia nesta conversa (medido na última resposta).' }, icon('layers'), `${fmt.tokens(ctxTok)} por chamada`) : null)),
      h('div', { class: 'row' },
        btn('Continuar em nova conversa', { kind: warnCtx ? '' : 'ghost', size: 'sm', icon: 'refresh', title: 'Abre uma conversa nova levando um resumo local (sem custo) desta', onClick: continueFresh }),
        btn('', { kind: 'ghost', size: 'sm', icon: 'more', title: 'Mais ações', onClick: (e) => menu(e.currentTarget, [
          { label: 'Renomear', icon: 'pencil', onClick: rename },
          { label: conv.archived ? 'Desarquivar' : 'Arquivar', icon: 'archive', onClick: archive },
          { sep: true },
          { label: 'Apagar conversa', icon: 'trash', onClick: remove },
        ], { align: 'right' }) })));
  }

  function renderThread() {
    if (!project) {
      mount(threadEl, empty({ center: true, title: 'Nenhum projeto ativo', text: 'O chat trabalha sempre dentro da pasta de um projeto.', action: btn('Adicionar projeto', { kind: 'primary', icon: 'plus', onClick: addProject }) }));
      return;
    }
    const nodes = messages.map(renderMessage);
    for (const [runId, l] of live) nodes.push(renderLive(runId, l));
    if (!messages.length && !live.size) nodes.push(renderStarter());
    mount(threadEl, h('div', { class: 'thread-inner' }, nodes));
  }

  function renderStarter() {
    const starters = [
      ['Explique a arquitetura deste projeto em poucos parágrafos.', 'Pergunta simples: vai para o modelo econômico.'],
      ['Revise as alterações ainda não commitadas e aponte problemas.', 'Leitura e análise.'],
      ['Quais funcionalidades estão pendentes segundo o cérebro do projeto?', 'Usa a memória local do projeto.'],
    ];
    return h('div', { class: 'starter' },
      h('div', { class: 'eyebrow plain' }, project.name),
      h('h2', 'O que vamos fazer?'),
      h('p', { class: 'muted' }, 'O CLAUDIO escolhe o modelo, entrega ao Claude só as notas do cérebro que importam para o pedido e mantém o trabalho dentro da pasta do projeto.'),
      h('div', { class: 'starter-list' }, starters.map(([t, d]) => h('button', { class: 'starter-item', onclick: () => { ta.value = t; autosize(); schedulePreview(); ta.focus(); } }, h('span', t), h('small', d)))));
  }

  function renderMessage(m) {
    const meta = m.meta || {};
    if (m.role === 'user') {
      const r = meta.route;
      return h('article', { class: 'msg user' },
        h('div', { class: 'msg-head' }, h('b', 'Você'), h('span', { class: 'muted num' }, fmt.time(m.created_at))),
        h('div', { class: 'msg-text selectable' }, m.content),
        r ? h('div', { class: 'msg-route' }, icon('cpu', 'i-sm'), h('span', { class: 'ellipsis', title: r.reason }, r.reason),
          meta.context && meta.context.notes && meta.context.notes.length ? h('span', { class: 'chip', title: meta.context.notes.map((n) => n.title).join('\n') }, icon('brain'), `${meta.context.notes.length} nota(s) · ~${fmt.int(meta.context.tokens)} tok${meta.context.reused ? ' novas' : ''}`) : null,
          meta.resumed ? h('span', { class: 'chip', title: 'Mesma sessão do Claude Code; o contexto anterior vem do cache.' }, 'continuação') : null) : null);
    }
    if (m.role === 'system') return h('div', { class: 'msg system' }, icon('shield', 'i-sm'), h('span', m.content), h('span', { class: 'muted num' }, fmt.time(m.created_at)));
    if (m.role === 'local') return h('article', { class: 'msg local' }, h('div', { class: 'msg-head' }, h('b', 'CLAUDIO'), h('span', { class: 'badge ok' }, '0 tokens'), h('span', { class: 'muted num' }, fmt.time(m.created_at))), renderMarkdown(m.content, { onLink: openLink }));
    // assistant
    const status = meta.status;
    const parts = [h('div', { class: 'msg-head' }, h('b', 'Claude'), meta.model ? h('span', { class: 'muted' }, modelLabel(meta.model)) : null, h('span', { class: 'muted num' }, fmt.time(m.created_at)))];
    if (meta.steps && meta.steps.some((s) => s.kind === 'tool')) parts.push(renderSteps(meta.steps, false));
    if (m.content) parts.push(renderMarkdown(m.content, { onLink: openLink }));
    if (meta.questions && meta.questions.length) parts.push(renderQuestions(m));
    if (status === 'waiting_permission') parts.push(renderPermission(m));
    if (status === 'error') parts.push(h('div', { class: 'note warn' }, icon('alert'), h('div', { class: 'grow' }, h('b', 'A tarefa terminou com erro. '), meta.error || ''),
      h('div', { class: 'row' }, btn('Tentar de novo', { size: 'sm', onClick: () => retry(false) }), btn('Com modelo mais forte', { size: 'sm', onClick: () => retry(true) }))));
    if (status === 'cancelled') parts.push(h('div', { class: 'note' }, icon('stop'), 'Interrompida por você.'));
    if (meta.suggested && meta.suggested.length) parts.push(renderSuggested(meta.suggested));
    if (meta.filesEdited && meta.filesEdited.length) parts.push(h('div', { class: 'msg-files' }, icon('pencil', 'i-sm'), h('span', { class: 'muted' }, 'Alterou: '), meta.filesEdited.slice(0, 8).map((f) => h('code', f)), meta.filesEdited.length > 8 ? ` +${meta.filesEdited.length - 8}` : ''));
    if (meta.usage) {
      const u = meta.usage;
      parts.push(h('div', { class: 'msg-meta num' },
        h('span', { title: 'Entrada + cache criado + cache lido' }, `${fmt.tokens(u.input + u.cacheCreate + u.cacheRead)} entrada`),
        h('span', `${fmt.tokens(u.output)} saída`),
        u.cacheRead ? h('span', { title: 'Lido do cache (10% do custo)' }, `${fmt.tokens(u.cacheRead)} do cache`) : null,
        meta.durationMs ? h('span', fmt.dur(meta.durationMs)) : null,
        meta.costUsd != null ? h('span', { title: 'Valor que o próprio Claude Code calcula como equivalente em API. A assinatura não cobra por token.' }, `${fmt.usd(meta.costUsd)} equiv.`) : null,
        meta.waste ? h('button', { class: 'linkish', onclick: () => go('economia') }, `${meta.waste} desperdício(s)`) : null));
    }
    return h('article', { class: ['msg', 'assistant', status === 'error' && 'is-error'] }, parts);
  }

  function renderSteps(steps, open) {
    const tools = steps.filter((s) => s.kind === 'tool');
    const count = (ph) => tools.filter((t) => t.phase === ph).length;
    const summary = [count('lendo') && `${count('lendo')} leitura(s)`, count('editando') && `${count('editando')} edição(ões)`, count('executando') && `${count('executando')} comando(s)`, count('skill') && `${count('skill')} skill(s)`]
      .filter(Boolean).join(' · ') || `${tools.length} etapa(s)`;
    const failed = tools.filter((t) => t.ok === false).length;
    const det = h('details', { class: 'steps', open: open || null },
      h('summary', icon('chevron-right', 'i-sm caret'), h('span', `${tools.length} etapa(s): ${summary}`), failed ? h('span', { class: 'badge warn' }, `${failed} recusada(s)/falha(s)`) : null),
      h('ol', { class: 'steps-list' }, tools.map((t) => h('li', { class: ['step', t.ok === false && 'fail', t.ok == null && 'pending'] },
        icon(TOOL_ICON[t.phase] || 'bolt', 'i-sm'), h('span', { class: 'step-label' }, t.label), t.target ? h('code', { class: 'ellipsis', title: t.target }, t.target) : null,
        t.ok == null ? h('span', { class: 'spinner' }) : t.ok === false ? icon('x', 'i-sm') : null))));
    return det;
  }

  function renderLive(runId, l) {
    const ph = PHASE[l.phase] || PHASE.pensando;
    const tools = l.steps.filter((s) => s.kind === 'tool');
    const elapsed = h('span', { class: 'num muted', dataset: { since: l.startedAt } }, fmt.dur(Date.now() - Date.parse(l.startedAt)));
    return h('article', { class: 'msg assistant live', dataset: { run: runId } },
      h('div', { class: 'msg-head' }, h('b', 'Claude'), h('span', { class: `phase tone-${ph.tone}` }, h('span', { class: 'phase-led' }),
        h('span', { class: 'phase-detail ellipsis' }, l.detail && !['pensando', 'escrevendo', 'finalizando'].includes(l.phase) ? l.detail : ph.label)), elapsed),
      h('ol', { class: 'phase-track', 'aria-label': 'Etapas' }, ['pensando', 'lendo', 'editando', 'executando', 'finalizando'].map((p) => h('li', { class: [l.seen && l.seen.has(p) && 'seen', l.phase === p && 'now'] }, PHASE[p].label))),
      tools.length ? renderSteps(l.steps, true) : null,
      l.steps.filter((s) => s.kind === 'text').length ? renderMarkdown(stripTags(l.steps.filter((s) => s.kind === 'text').map((s) => s.text).join('\n\n')), { onLink: openLink }) : null,
      l.text ? h('div', { class: 'live-text selectable' }, stripTags(l.text), h('span', { class: 'caret-blink' })) : null);
  }

  // Perguntas de alinhamento: a recomendada já vem marcada; um clique responde e o Claude segue construindo.
  function renderQuestions(m) {
    const qs = m.meta.questions;
    const open = messages.length && messages[messages.length - 1].id === m.id;
    const picks = qs.map((q) => Math.max(0, q.options.findIndex((o) => o.recommended)));
    const box = h('div', { class: ['ask', !open && 'done'] });
    const answer = (decide) => {
      const lines = decide ? ['Decida você o que ficar em aberto e construa.']
        : ['Respostas:', ...qs.map((q, i) => `- ${q.title} ${q.options[picks[i]].label}`)];
      const extra = ta.value.trim();
      ta.value = lines.join('\n') + (extra ? `\n\n${extra}` : '');
      send();
    };
    const draw = () => mount(box,
      h('div', { class: 'ask-head' }, icon('chat'), h('b', 'Antes de construir'), h('span', { class: 'muted small' }, open ? 'Escolha e o Claude segue sem perguntar mais.' : 'Respondida.')),
      qs.map((q, qi) => h('div', { class: 'ask-q', role: 'radiogroup', 'aria-label': q.title }, h('div', { class: 'ask-title' }, q.title),
        h('div', { class: 'ask-opts' }, q.options.map((o, oi) => h('button', { class: ['ask-opt', picks[qi] === oi && 'on'], role: 'radio', 'aria-checked': String(picks[qi] === oi), disabled: !open || null,
          onclick: () => { picks[qi] = oi; draw(); } }, h('span', o.label), o.recommended ? h('small', 'recomendado') : null))))),
      open ? h('div', { class: 'row-wrap' }, btn('Responder e construir', { kind: 'primary', icon: 'play', onClick: () => answer(false) }),
        btn('Decida você', { kind: 'ghost', onClick: () => answer(true) }), h('span', { class: 'hint' }, 'O que você escrever na caixa de mensagem vai junto.')) : null);
    draw();
    return box;
  }

  function renderPermission(m) {
    const denials = (m.meta.denials || []).filter((d) => d.rule);
    const blockedSkills = (m.meta.denials || []).filter((d) => !d.rule);
    const checks = denials.map((d) => ({ d, el: h('input', { type: 'checkbox', checked: true }) }));
    const box = h('div', { class: 'perm' },
      h('div', { class: 'perm-head' }, icon('lock'), h('b', 'Aguardando autorização'), h('span', { class: 'muted small' }, 'O Claude tentou usar ferramentas que precisam da sua permissão.')),
      denials.length ? h('div', { class: 'perm-list' }, checks.map(({ d, el }) => h('label', { class: 'perm-item' }, el, h('span', { class: 'badge' }, d.tool), h('code', { class: 'ellipsis', title: d.target }, d.target || d.rule)))) : null,
      blockedSkills.length ? h('p', { class: 'hint' }, `Skill bloqueada pela seleção desta tarefa: ${blockedSkills.map((b) => b.target).join(', ')}. Para liberar, escolha as skills no seletor abaixo e peça de novo.`) : null,
      denials.length ? h('div', { class: 'row-wrap' },
        btn('Permitir e continuar', { kind: 'primary', icon: 'play', onClick: () => authorize(checks, false) }),
        btn('Permitir sempre neste projeto', { onClick: () => authorize(checks, true) }),
        h('span', { class: 'hint' }, 'Edições e comandos ficam restritos à pasta do projeto e aos diretórios autorizados.')) : null);
    return box;
  }

  function renderSuggested(list) {
    return h('div', { class: 'suggested' }, h('div', { class: 'row small' }, icon('brain', 'i-sm'), h('b', 'Aprendizados sugeridos para o cérebro'), h('span', { class: 'muted' }, 'ficam fora do contexto até você aprovar')),
      list.map((s) => {
        const row = h('div', { class: 'sugg-item' }, h('span', { class: 'grow' }, s.title),
          btn('Aprovar', { size: 'sm', onClick: async () => { await call('brain:update', { memoryId: s.id, patch: { status: 'ativa' } }); row.replaceChildren(h('span', { class: 'muted small' }, `Aprovada: ${s.title}`)); } }),
          btn('Descartar', { size: 'sm', kind: 'ghost', onClick: async () => { await call('brain:remove', { memoryId: s.id }); row.remove(); } }));
        return row;
      }));
  }

  // ---------- composer ----------
  const schedulePreview = debounce(runPreview, 320);
  async function runPreview() {
    if (!project) return;
    const prompt = ta.value.trim();
    try {
      [preview, brainPreview] = await Promise.all([
        call('run:preview', { projectId: project.id, prompt: prompt || 'conversa', options: opts, conversationId: convId }, { quiet: true }),
        prompt ? call('brain:preview', { projectId: project.id, prompt, conversationId: convId }, { quiet: true }) : null,
      ]);
    } catch { return; }
    renderComposer();
  }

  function renderComposer() {
    const running = convId && [...state.activeRuns].some((r) => r.conversationId === convId);
    stopBtn.hidden = !running; sendBtn.hidden = !!running;
    ta.disabled = !project;
    if (!project || !preview) { mount(chipsEl); mount(reasonEl); mount(localEl); return; }
    const p = preview;
    const lists = state.lists;
    const modelChip = h('button', { class: ['chip', opts.model === 'auto' && 'accent'], onclick: (e) => modelMenu(e.currentTarget) }, icon('cpu'),
      opts.model === 'auto' ? ['Auto: ', h('b', modelLabel(p.route.model))] : h('b', modelLabel(opts.model)), ` · ${EFFORT_LABEL[p.route.effort] || p.route.effort}`, icon('chevron-down'));
    const skillChip = h('button', { class: 'chip', onclick: (e) => skillsMenu(e.currentTarget), title: p.selected && p.selected.length ? p.selected.join(', ') : '' }, icon('puzzle'),
      'Skills: ', h('b', p.skillMode === 'none' ? 'nenhuma' : p.skillMode === 'selected' ? `${p.selected.length} selecionada(s)` : 'todas'), icon('chevron-down'));
    const toolChip = h('button', { class: 'chip', onclick: (e) => simpleMenu(e.currentTarget, 'toolsProfile', Object.entries(lists.tools).map(([k, v]) => ({ value: k, label: v.label, sub: v.tools ? (v.tools.length ? v.tools.join(', ') : 'Sem ferramentas: o menor contexto possível') : 'Inclui terminal (com autorização)' }))) }, icon('terminal'), h('b', (lists.tools[p.toolsProfile] || {}).label || p.toolsProfile), icon('chevron-down'));
    const permChip = h('button', { class: 'chip', onclick: (e) => simpleMenu(e.currentTarget, 'permissionMode', [
      { value: 'bypassPermissions', label: 'Autônomo', sub: 'Faz tudo sem perguntar; só para no que não tem volta (force push, reset --hard, apagar tudo)' },
      { value: 'default', label: 'Pedir autorização', sub: 'Edições e comandos param e esperam você liberar' },
      { value: 'acceptEdits', label: 'Aceitar edições', sub: 'Edita arquivos do projeto sem perguntar; comandos ainda pedem' },
      { value: 'plan', label: 'Somente planejar', sub: 'Não altera nada; devolve um plano' }]) }, icon('lock'), h('b', lists.permissions[p.permissionMode] || p.permissionMode), icon('chevron-down'));
    const notes = brainPreview ? brainPreview.notes : [];
    const ctxChip = h('button', { class: 'chip', onclick: () => contextModal(), title: 'Notas do cérebro que vão junto com este pedido' }, icon('brain'), notes.length ? [h('b', `${notes.length} nota(s)`), ` · ~${fmt.int(brainPreview.tokens)} tok`] : 'Sem notas extras');
    const profiles = state.profilesCache || [];
    const profChip = h('button', { class: 'chip', onclick: (e) => profileMenu(e.currentTarget), title: 'Perfil de trabalho' }, icon('layers'), h('b', p.profile ? p.profile.name : 'Sem perfil'), icon('chevron-down'));
    mount(chipsEl, modelChip, skillChip, toolChip, permChip, ctxChip, profiles ? profChip : null);
    mount(reasonEl, h('span', { class: 'ellipsis', title: p.route.reason }, p.route.reason));
    const c = cacheInfo();
    const manualSwitch = c && c.warm && ((opts.model !== 'auto' && conv.last_model && !conv.last_model.includes(opts.model)) || opts.toolsProfile || (opts.skillMode && opts.skillMode !== 'inherit'));
    mount(localEl,
      manualSwitch ? h('span', { class: 'badge warn', title: 'O cache é por modelo e por conjunto de ferramentas.' }, icon('alert', 'i-sm'), ` Trocar modelo, ferramentas ou skills agora recria ~${fmt.tokens(conv.last_context_tokens)} tokens de contexto`) : null,
      (p.local || []).length ? [h('span', { class: 'muted small' }, icon('bolt', 'i-sm'), ' Dá para fazer sem IA:'), p.local.map((a) => btn(a.label, { size: 'sm', onClick: () => localAction(a.id) }))] : null);
  }

  function modelMenu(anchor) {
    const items = [{ header: 'Modelo' }, { label: 'Automático', sub: 'O mais econômico que dá conta (recomendado)', checked: opts.model === 'auto', onClick: () => setOpt('model', 'auto') }];
    for (const m of state.lists.models) items.push({ label: m.label, sub: m.note, checked: opts.model === m.alias, onClick: () => setOpt('model', m.alias) });
    items.push({ sep: true }, { header: 'Esforço' }, { label: 'Automático', checked: opts.effort === 'auto', onClick: () => setOpt('effort', 'auto') });
    for (const e of state.lists.efforts) items.push({ label: EFFORT_LABEL[e], checked: opts.effort === e, onClick: () => setOpt('effort', e) });
    menu(anchor, items, { width: 320 });
  }

  function simpleMenu(anchor, key, options) {
    menu(anchor, [{ label: 'Padrão do projeto/perfil', checked: opts[key] == null, onClick: () => setOpt(key, null) }, { sep: true },
      ...options.map((o) => ({ label: o.label, sub: o.sub, checked: opts[key] === o.value, onClick: () => setOpt(key, o.value) }))], { width: 330 });
  }

  async function profileMenu(anchor) {
    const profiles = await call('profiles:list');
    menu(anchor, [{ label: 'Perfil do projeto', checked: opts.profileId == null, onClick: () => setOpt('profileId', null) }, { sep: true },
      ...profiles.map((pr) => ({ label: pr.name, sub: pr.description, checked: opts.profileId === pr.id, onClick: () => setOpt('profileId', pr.id) }))], { width: 340 });
  }

  function skillsMenu(anchor) {
    menu(anchor, [
      { label: 'Do projeto ou perfil', checked: opts.skillMode === 'inherit', onClick: () => { opts.skills = null; setOpt('skillMode', 'inherit'); } },
      { label: 'Nenhuma', sub: 'Menor contexto: a lista de skills não entra na sessão', checked: opts.skillMode === 'none', onClick: () => setOpt('skillMode', 'none') },
      { label: 'Todas', sub: 'Padrão do Claude Code (as desativadas no CLAUDIO continuam bloqueadas)', checked: opts.skillMode === 'default', onClick: () => setOpt('skillMode', 'default') },
      { label: 'Escolher para esta tarefa…', sub: 'Só as marcadas podem ser carregadas', checked: opts.skillMode === 'selected', onClick: pickSkills },
    ], { width: 340 });
  }

  async function pickSkills() {
    const [{ skills }, packs] = await Promise.all([call('skills:list'), call('packs:list')]);
    const chosen = new Set(opts.skills || preview.selected || []);
    const boxes = h('div', { class: 'pick-list' });
    const draw = () => mount(boxes, skills.filter((s) => s.enabled).map((s) => h('label', { class: 'pick-item' },
      h('input', { type: 'checkbox', checked: chosen.has(s.invoke), onchange: (e) => { if (e.target.checked) chosen.add(s.invoke); else chosen.delete(s.invoke); } }),
      h('span', { class: 'grow' }, h('b', s.invoke), h('small', { class: 'ellipsis' }, s.description || '—')), h('span', { class: 'muted tiny num' }, `~${fmt.int(s.body_tokens)} tok`))));
    draw();
    const packRow = h('div', { class: 'row-wrap' }, h('span', { class: 'muted small' }, 'Pacotes:'), packs.map((pk) => btn(pk.name, { size: 'sm', onClick: () => { pk.available.forEach((n) => chosen.add(n)); draw(); } })), btn('Limpar', { size: 'sm', kind: 'ghost', onClick: () => { chosen.clear(); draw(); } }));
    modal({ title: 'Skills desta tarefa', wide: true, body: h('div', { class: 'stack' }, h('p', { class: 'hint' }, 'As marcadas ficam liberadas; as demais são bloqueadas nesta tarefa e não carregam conteúdo no contexto.'), packRow, boxes),
      actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: 'Usar estas skills', kind: 'primary', onClick: () => { opts.skills = [...chosen]; setOpt('skillMode', chosen.size ? 'selected' : 'none'); } }] });
  }

  function contextModal() {
    const notes = brainPreview ? brainPreview.notes : [];
    modal({ title: 'Contexto que vai junto', body: h('div', { class: 'stack' },
      h('p', { class: 'hint' }, brainPreview && brainPreview.reused ? 'Esta conversa já tem contexto. Só vão notas novas, relacionadas ao pedido; as já enviadas não se repetem.' : 'Além da estrutura do projeto (lida localmente) e das regras de diretório, vão estas notas, escolhidas pela relação com o pedido e dentro do orçamento definido em Configurações › Economia.'),
      notes.length ? h('div', { class: 'ctx-list' }, notes.map((n) => h('div', { class: 'ctx-item' }, h('span', { class: 'badge' }, n.category), h('span', { class: 'grow' }, n.title), h('span', { class: 'muted small' }, n.why))))
        : h('p', { class: 'muted' }, 'Nenhuma nota extra para este pedido.'),
      btn('Abrir o cérebro do projeto', { kind: 'ghost', icon: 'brain', onClick: () => go('cerebro') })) });
  }

  function setOpt(k, v) { opts[k] = v; runPreview(); }

  // ---------- ações ----------
  async function send() {
    const prompt = ta.value.trim();
    if (!prompt || !project) return;
    if (convId && state.activeRuns.some((r) => r.conversationId === convId)) return;
    sendBtn.disabled = true;
    pendingNew = !convId;
    try {
      const r = await call('run:start', { projectId: project.id, conversationId: convId, prompt, options: opts });
      ta.value = ''; autosize();
      // A escolha manual vale para esta mensagem; depois o automático assume e mantém o modelo enquanto
      // o cache quente compensar, sem prender a conversa inteira no mais caro.
      opts = { ...opts, model: 'auto', effort: 'auto' };
      if (r.conversationId) {
        convId = r.conversationId;
        if (!location.hash.includes(`c=${convId}`)) history.replaceState(null, '', `#/chat?c=${convId}`);
        if (!conv) conv = await call('conv:get', { conversationId: convId });
        loadList(); renderHead();
      }
    } catch { /* erro já exibido */ }
    finally { sendBtn.disabled = false; pendingNew = false; renderComposer(); }
  }

  async function stop() {
    const r = state.activeRuns.find((x) => x.conversationId === convId);
    if (r) await call('run:cancel', { runId: r.runId });
  }

  async function retry(stronger) {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    try { await call('run:start', { projectId: project.id, conversationId: convId, prompt: lastUser.content, options: { ...opts, escalate: !!stronger } }); } catch { /* exibido */ }
  }

  async function authorize(checks, always) {
    const rules = checks.filter((c) => c.el.checked).map((c) => c.d.rule);
    if (!rules.length) { toast('Marque ao menos uma permissão', 'warn'); return; }
    if (always) {
      const ok = await confirmDialog({ title: 'Permitir sempre neste projeto?', message: 'Estas regras passam a valer para todas as próximas tarefas deste projeto. Você pode removê-las em Projetos › Permissões.', confirmLabel: 'Permitir sempre', details: h('div', { class: 'ctx-list' }, rules.map((r) => h('code', r))) });
      if (!ok) return;
    }
    try { await call('run:authorize', { conversationId: convId, rules, always }); } catch { /* exibido */ }
  }

  async function localAction(id) {
    try {
      const r = await call('local:action', { projectId: project.id, conversationId: convId, action: id });
      if (r.message) { messages.push({ ...r.message, meta: r.message.meta || {} }); renderThread(); scrollBottom(true); }
      else toast(r.title);
      ta.value = ''; autosize(); runPreview();
    } catch { /* exibido */ }
  }

  async function rename() {
    const t = await promptDialog({ title: 'Renomear conversa', label: 'Título', value: conv.title });
    if (t == null) return;
    conv = await call('conv:rename', { conversationId: convId, title: t });
    renderHead(); loadList();
  }
  async function archive() { await call('conv:archive', { conversationId: convId, archived: !conv.archived }); toast(conv.archived ? 'Conversa desarquivada' : 'Conversa arquivada'); newConversation(); loadList(); }
  async function remove() {
    if (!(await confirmDialog({ title: 'Apagar esta conversa?', message: 'As mensagens somem do CLAUDIO. As métricas de consumo continuam. Não dá para desfazer.', confirmLabel: 'Apagar', danger: true }))) return;
    await call('conv:remove', { conversationId: convId }); newConversation(); loadList();
  }
  async function continueFresh() {
    const c = await call('conv:continueFresh', { conversationId: convId });
    go('chat', { c: c.id }); loadList();
    toast('Nova conversa aberta com o resumo da anterior');
  }

  // ---------- eventos ao vivo ----------
  function scrollBottom(force) {
    const nearBottom = threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 140;
    if (force || nearBottom) requestAnimationFrame(() => requestAnimationFrame(() => { threadEl.scrollTop = threadEl.scrollHeight; }));
  }

  const redrawLive = (runId) => {
    const el = threadEl.querySelector(`[data-run="${runId}"]`);
    const l = live.get(runId);
    if (!l) return;
    const fresh = renderLive(runId, l);
    if (el) el.replaceWith(fresh); else renderThread();
    scrollBottom();
  };
  const throttled = new Map();
  function redrawSoon(runId) {
    if (throttled.has(runId)) return;
    throttled.set(runId, setTimeout(() => { throttled.delete(runId); redrawLive(runId); }, 60));
  }

  offs.push(on('run', (ev) => {
    if (ev.projectId && project && ev.projectId === project.id && ['start', 'done'].includes(ev.type)) loadList();
    const mine = ev.conversationId === convId || (pendingNew && ev.type === 'start' && project && ev.projectId === project.id && !ev.scheduled);
    if (!mine) return;
    if (ev.type === 'start') {
      if (!convId) convId = ev.conversationId;
      conv = ev.conversation || conv;
      if (ev.userMessage && !messages.some((m) => m.id === ev.userMessage.id)) messages.push(ev.userMessage);
      live.set(ev.runId, { steps: [], text: '', phase: 'iniciando', detail: '', startedAt: new Date().toISOString(), seen: new Set(['pensando']) });
      renderThread(); renderHead(); renderComposer(); scrollBottom(true);
      return;
    }
    const l = live.get(ev.runId);
    if (ev.type === 'done') {
      live.delete(ev.runId);
      if (ev.message && !messages.some((m) => m.id === ev.message.id)) messages.push(ev.message);
      conv = ev.conversation || conv;
      renderThread(); renderHead(); renderComposer(); scrollBottom();
      runPreview();
      return;
    }
    if (!l) return;
    if (ev.type === 'phase') { l.phase = ev.phase; l.detail = ev.detail; (l.seen = l.seen || new Set()).add(ev.phase); }
    else if (ev.type === 'delta') l.text += ev.text;
    else if (ev.type === 'text') { l.steps.push({ kind: 'text', text: ev.text }); l.text = ''; }
    else if (ev.type === 'tool') { l.steps.push({ kind: 'tool', id: ev.id, phase: ev.phase, label: ev.label, target: ev.target, ok: null }); l.text = ''; }
    else if (ev.type === 'tool_result') { const s = l.steps.find((x) => x.id === ev.id); if (s) s.ok = ev.ok; }
    redrawSoon(ev.runId);
  }));
  offs.push(on('active-project', async () => { project = activeProject(); newConversation(); await loadList(); runPreview(); }));
  const tick = setInterval(() => { for (const el of threadEl.querySelectorAll('[data-since]')) el.textContent = fmt.dur(Date.now() - Date.parse(el.dataset.since)); }, 1000);
  offs.push(() => clearInterval(tick));

  // ---------- início ----------
  state.profilesCache = await call('profiles:list').catch(() => []);
  await loadList();
  if (params.novo) newConversation(); else await openConversation(convId);
  runPreview();
  ta.focus();

  return {
    cleanup: () => offs.forEach((f) => f()),
    update: async (p) => {
      if (p.novo) { newConversation(); return; }
      const id = p.c ? Number(p.c) : null;
      if (id !== convId) { await openConversation(id); loadList(); runPreview(); }
    },
  };
}
