// Conversa com o Claude: mensagens, resposta ao vivo, perguntas clicáveis e o campo de pedido.
import { h, icon, btn, fmt, mount, menu, modal, confirmDialog, promptDialog, toast, debounce, empty, input } from '../ui.js';
import { state, remote, call, go, on, activeProject, refreshProjects } from '../store.js';
import { renderMarkdown } from '../markdown.js';
import { modelLabel, EFFORT_LABEL, convStatus } from '../widgets.js';
import { addProject, setActive } from '../app.js';
import { askPanel, pendingAsk } from '../chat/ask.js';
import { liveRun } from '../chat/live.js';
import { renderMessage, pausedCard } from '../chat/message.js';

const PAGE = 60; // mensagens montadas por vez
const drafts = new Map(); // o que estava escrito em cada conversa
const onLink = (url) => call('app:openExternal', { url });

export default async function chat(root, params) {
  const offs = [];
  let project = activeProject();
  let convId = params.c ? Number(params.c) : null;
  let conv = null; let messages = []; let convs = []; let showArchived = false; let filter = '';
  let pendingNew = false; let shown = PAGE; let opening = 0; let queue = null; let stick = true;
  const live = new Map(); // runId -> liveRun
  const nodes = new Map(); // id da mensagem -> elemento
  let ask = null; let opts = freshOpts(); let preview = null; let brainPreview = null;

  function freshOpts() { return { model: 'auto', effort: 'auto', skillMode: 'inherit', skills: null, toolsProfile: null, permissionMode: null, profileId: null }; }
  const running = () => !!convId && state.activeRuns.some((r) => r.conversationId === convId);
  // No celular, a lista e a conversa são telas separadas, e o teclado só abre quando a pessoa toca no campo.
  const pane = (open) => document.getElementById('app').classList.toggle('in-chat', remote && open);
  const focusField = () => { if (!remote) ta.focus(); };
  const economyOn = () => !!state.ecoProfileId && !!project && project.profile_id === state.ecoProfileId;

  // ---------- estrutura ----------
  const listEl = h('div', { class: 'chat-convs' });
  const searchEl = input('', { placeholder: 'Buscar conversa', onInput: (v) => { filter = v.toLowerCase(); renderList(); }, cls: 'chat-search' });
  const archBtn = btn('', { icon: 'archive', kind: 'ghost', title: 'Mostrar arquivadas', onClick: () => { showArchived = !showArchived; archBtn.classList.toggle('on', showArchived); loadList(); } });
  const aside = h('aside', { class: 'chat-aside' },
    h('div', { class: 'chat-aside-head' }, btn('Nova conversa', { icon: 'plus', onClick: () => (remote ? go('chat', { novo: '1' }) : newConversation()) }), archBtn), searchEl, listEl);
  const headEl = h('header', { class: 'chat-head' });
  const inner = h('div', { class: 'thread-inner' });
  const threadEl = h('div', { class: 'thread', role: 'log' }, inner);
  const downBtn = h('button', { class: 'to-end', hidden: true, title: 'Ir para o fim', 'aria-label': 'Ir para o fim', onclick: () => { stick = true; follow(); } }, icon('chevron-down'));
  const askEl = h('div', { class: 'ask-slot' });
  const localEl = h('div', { class: 'local-hints' });
  const ta = h('textarea', { class: 'composer-input', rows: 1, 'aria-label': 'Mensagem' });
  const sendBtn = btn('Enviar', { kind: 'primary', icon: 'send', onClick: () => send() });
  const stopBtn = btn('Pausar', { icon: 'stop', title: 'Pausar a tarefa (Esc)', onClick: () => stop() });
  const chipsEl = h('div', { class: 'composer-chips' });
  const composer = h('div', { class: 'composer' }, h('div', { class: 'composer-box' }, ta, h('div', { class: 'composer-actions' }, stopBtn, sendBtn)), chipsEl);
  const mainEl = h('section', { class: 'chat-main' }, headEl, h('div', { class: 'thread-wrap' }, threadEl, downBtn), h('div', { class: 'composer-wrap' }, askEl, localEl, composer));
  root.append(h('div', { class: 'view-body flush chat' }, aside, mainEl));

  ta.addEventListener('input', () => { autosize(); drafts.set(draftKey(), ta.value); if (ask) ask.hold(); else schedulePreview(); });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !remote) { e.preventDefault(); send(); } });
  const draftKey = () => convId || `novo:${project ? project.id : 0}`;
  function setText(v) { ta.value = v; if (v) drafts.set(draftKey(), v); else drafts.delete(draftKey()); autosize(); }
  function autosize() { ta.style.height = 'auto'; ta.style.height = Math.min(220, ta.scrollHeight) + 'px'; }

  // Acompanha o fim da conversa enquanto a pessoa não subir para ler.
  function follow() { if (stick) threadEl.scrollTop = threadEl.scrollHeight; downBtn.hidden = stick; }
  // Só subir a tela solta o fim; encolher a área (o painel de perguntas abrindo) não conta como rolagem da pessoa.
  let lastTop = 0;
  threadEl.addEventListener('scroll', () => {
    const top = threadEl.scrollTop;
    if (threadEl.scrollHeight - top - threadEl.clientHeight < 60) stick = true; else if (top < lastTop - 2) stick = false;
    lastTop = top; downBtn.hidden = stick;
  }, { passive: true });
  const grow = new ResizeObserver(follow); grow.observe(inner); grow.observe(threadEl);
  offs.push(() => grow.disconnect());

  // ---------- dados ----------
  async function loadList() {
    if (!project) { convs = []; renderList(); return; }
    convs = await call('conv:list', { projectId: project.id, archived: showArchived });
    renderList();
  }

  function clearLive() { for (const l of live.values()) l.stop(); live.clear(); }
  function reset(id) {
    opening++; queue = null; convId = id; state.openConversation = id; shown = PAGE; stick = true; opts = freshOpts(); clearLive();
    return opening;
  }

  async function openConversation(id) {
    const turn = reset(id); pane(!!id);
    if (!id) { conv = null; messages = []; renderAll(); return; }
    let snaps = [];
    try {
      // Retrato do que está rodando primeiro; o que chegar depois dele espera na fila até a tela montar.
      snaps = await call('run:snapshot', { conversationId: id });
      if (turn !== opening) return;
      queue = [];
      const [c, ms] = await Promise.all([call('conv:get', { conversationId: id }), call('conv:messages', { conversationId: id })]);
      if (turn !== opening) return;
      conv = c; messages = ms;
    } catch { if (turn !== opening) return; conv = null; messages = []; }
    if (!conv) { convId = null; state.openConversation = null; queue = null; pane(false); renderAll(); return; } // conversa apagada
    if (!project || conv.project_id !== project.id) {
      const other = state.projects.find((p) => p.id === conv.project_id);
      if (other) { project = other; await setActive(other.id); await loadList(); if (turn !== opening) return; }
    }
    for (const s of snaps) live.set(s.runId, liveRun(s, { onLink }));
    const waiting = queue; queue = null;
    renderAll();
    waiting.forEach(onRun);
  }

  function newConversation() {
    reset(null); conv = null; messages = []; pane(true);
    if (location.hash.includes('c=')) history.replaceState(null, '', '#/chat');
    renderAll(); focusField(); schedulePreview();
  }
  // A conversa aberta deixou de existir aqui: conversa nova no PC, lista no celular.
  function leaveConversation() { newConversation(); pane(false); }

  // ---------- render ----------
  function renderAll() { setText(drafts.get(draftKey()) || ''); renderList(); renderHead(); renderThread(); renderAsk(); renderComposer(); }

  function renderList() {
    if (!project) { mount(listEl); return; }
    const items = convs.filter((c) => !filter || c.title.toLowerCase().includes(filter));
    const active = new Set(state.activeRuns.map((r) => r.conversationId));
    mount(listEl, items.length ? items.map((c) => h('button', { class: 'conv-item', 'aria-selected': String(c.id === convId), title: c.title, onclick: () => go('chat', { c: c.id }) },
      h('div', { class: 'conv-title' }, c.kind === 'agendada' ? icon('clock', 'i-sm') : null, h('span', { class: 'ellipsis' }, c.title)),
      h('div', { class: 'conv-meta' }, h('span', fmt.rel(c.updated_at)), convStatus(c, { running: active.has(c.id), quiet: true }))))
      : h('p', { class: 'hint', style: { padding: '8px 10px' } }, showArchived ? 'Nenhuma conversa arquivada.' : filter ? 'Nada encontrado.' : project.general ? 'Suas conversas livres aparecem aqui.' : 'As conversas deste projeto aparecem aqui.'));
  }

  function cacheInfo() {
    if (!conv || !conv.claude_session_id) return null;
    const left = (conv.cache_ttl_min || 5) - (Date.now() - Date.parse(conv.updated_at)) / 60000;
    return { warm: left > 0, left: Math.ceil(left) };
  }

  function renderHead() {
    const back = remote ? btn('', { kind: 'ghost', icon: 'chevron-left', title: 'Voltar para as conversas', onClick: () => { if (location.hash === '#/chat') pane(false); else go('chat'); } }) : null;
    if (!project) { mount(headEl, back); return; }
    if (!conv) { mount(headEl, back, h('div', { class: 'chat-title' }, h('h1', { class: 'static' }, 'Nova conversa'), h('span', { class: 'muted small' }, project.name))); return; }
    const c = cacheInfo(); const long = (conv.last_context_tokens || 0) > (state.settings['economy.warnContextTokens'] || 120000);
    mount(headEl, back,
      h('div', { class: 'chat-title' }, h('h1', { class: 'ellipsis', title: 'Clique para renomear', onclick: rename }, conv.title),
        h('div', { class: 'chat-facts' }, h('span', project.name), conv.last_model ? h('span', modelLabel(conv.last_model)) : null,
          c && c.warm ? h('span', { class: 'good', title: `O Claude ainda tem tudo fresco por uns ${fmt.n(c.left, 'minuto', 'minutos')}. Continuar agora custa 10% do normal.` }, icon('bolt', 'i-sm'), 'Contexto pronto') : null,
          long ? h('span', { class: 'attn', title: `Cada mensagem reenvia ${fmt.tokens(conv.last_context_tokens)} tokens de conversa.` }, icon('layers', 'i-sm'), 'Conversa longa') : null)),
      h('div', { class: 'row' },
        long && !remote ? btn('Continuar em conversa nova', { size: 'sm', icon: 'refresh', title: 'Leva um resumo do que foi feito e gasta menos', onClick: continueFresh }) : null,
        btn('', { kind: 'ghost', size: 'sm', icon: 'more', title: 'Mais ações', onClick: (e) => { const anchor = e.currentTarget; menu(anchor, [
          ...(project.general ? [{ label: 'Levar para um projeto', sub: 'Continua lá com o resumo desta conversa', icon: 'folder', onClick: () => pickProject(anchor) }, { sep: true }] : []),
          { label: 'Renomear', icon: 'pencil', onClick: rename },
          { label: 'Continuar em conversa nova', sub: 'Leva um resumo desta, sem gastar', icon: 'refresh', onClick: continueFresh },
          { label: conv.archived ? 'Desarquivar' : 'Arquivar', icon: 'archive', onClick: archive },
          { sep: true },
          { label: 'Apagar conversa', icon: 'trash', onClick: remove },
        ], { align: 'right' }); } })));
  }

  const actions = { retry, resume, continueFresh, authorize, handoff };
  const lastSpoken = () => [...messages].reverse().find((m) => m.role !== 'local');
  function messageNode(m) { const el = renderMessage(m, { last: m === lastSpoken() && !live.size, actions, onLink }); nodes.set(m.id, el); return el; }

  function renderThread() {
    nodes.clear();
    if (!project) {
      mount(inner, empty(remote ? { center: true, title: 'Nenhum projeto ainda', text: 'Adicione a pasta do projeto no CLAUDIO do PC. Ele aparece aqui na hora.' } : { center: true, title: 'Escolha a pasta de um projeto', text: 'O Claude trabalha sempre dentro da pasta de um projeto seu.', action: btn('Escolher pasta', { kind: 'primary', icon: 'folder', onClick: addProject }) }));
      return;
    }
    if (!messages.length && !live.size) { mount(inner, renderStarter()); return; }
    const from = Math.max(0, messages.length - shown); const last = lastSpoken();
    // App fechado no meio da tarefa: não há resposta do Claude, mas dá para continuar.
    const paused = conv && conv.last_status === 'cancelled' && !live.size && last && last.role !== 'assistant';
    mount(inner, from ? h('button', { class: 'older', onclick: showOlder }, `Mostrar ${fmt.n(Math.min(PAGE, from), 'mensagem anterior', 'mensagens anteriores')}`) : null,
      messages.slice(from).map(messageNode), paused ? pausedCard(actions) : null, [...live.values()].map((l) => l.el));
    follow();
  }
  function showOlder() {
    const fromEnd = threadEl.scrollHeight - threadEl.scrollTop;
    stick = false; shown += PAGE; renderThread();
    threadEl.scrollTop = threadEl.scrollHeight - fromEnd;
  }
  // Entra só a mensagem nova; a anterior é refeita porque deixa de ser a última (perde os botões).
  function addMessage(m) {
    if (messages.some((x) => x.id === m.id)) return;
    const prev = lastSpoken(); messages.push(m); shown++;
    if (messages.length === 1) { renderThread(); return; }
    const old = prev && nodes.get(prev.id); if (old) old.replaceWith(messageNode(prev));
    const first = [...live.values()][0];
    inner.insertBefore(messageNode(m), first ? first.el : null);
  }

  function renderStarter() {
    if (project.general) return starter('Fale de qualquer coisa, sem projeto. Se virar um projeto, o Claude cria a pasta ou segue no projeto certo, levando o que foi combinado.', [
      ['Avalie meu PC: veja o que está deixando ele lento e se há vírus ou programas suspeitos. Mostre o que encontrou antes de remover qualquer coisa.', 'Cuidar do PC', 'Desempenho, vírus e o que abre junto com o Windows.'],
      ['Quero criar ', 'Começar um projeto', 'Ele alinha a ideia e cria a pasta do projeto.'],
      ['Quero continuar ', 'Continuar um projeto', 'Ele acha o projeto certo e segue lá.'],
      ['Organize minha pasta de Downloads por tipo de arquivo. Mostre o plano antes de mover qualquer coisa.', 'Organizar arquivos', 'Mostra o plano antes de mexer.']]);
    return starter('Escreva do seu jeito. Se algo importante ficar em aberto, o Claude pergunta antes de construir e você responde clicando.', [['Quero criar ', 'Criar algo novo', 'O Claude pergunta o que importa e depois constrói.'],
      ['Explique como este projeto funciona, em poucos parágrafos.', 'Entender o projeto', 'O que existe e como as partes se ligam.'],
      ['Revise as alterações que ainda não foram salvas no git e aponte problemas.', 'Revisar o que mudou', 'Lê as alterações e aponta o que pode dar errado.'],
      ['O que ficou pendente neste projeto, segundo o cérebro?', 'Ver o que falta', 'Usa as notas guardadas das conversas anteriores.']]);
  }
  function starter(text, items) {
    return h('div', { class: 'starter' }, h('h2', 'O que vamos fazer?'), h('p', { class: 'muted' }, text),
      h('div', { class: 'starter-list' }, items.map(([t, title, d]) => h('button', { class: 'starter-item', onclick: () => { setText(t); schedulePreview(); ta.focus(); ta.setSelectionRange(t.length, t.length); } }, h('b', title), h('small', d)))));
  }

  // ---------- perguntas ----------
  function renderAsk() {
    const p = conv && !running() && !live.size ? pendingAsk(messages) : null;
    if (p && ask && ask.id === p.id) return;
    if (ask) ask.hold();
    ask = p ? askPanel({ ...p, submit: ((id) => (answers) => sendAnswers(id, answers))(convId) }) : null;
    mount(askEl, ask ? ask.el : null); mainEl.classList.toggle('asking', !!ask);
    if (ask && !ta.value.trim()) ask.focus();
  }
  async function sendAnswers(id, answers) {
    const note = id === convId ? ta.value.trim() : '';
    stick = true;
    await call('run:answer', { conversationId: id, answers, note, options: opts });
    drafts.delete(id);
    if (note && id === convId) setText('');
  }

  // ---------- campo de pedido ----------
  const schedulePreview = debounce(runPreview, 320);
  async function runPreview() {
    if (!project) return;
    const prompt = ta.value.trim(); const turn = opening;
    try {
      const [p, b] = await Promise.all([
        call('run:preview', { projectId: project.id, prompt: prompt || 'conversa', options: opts, conversationId: convId }, { quiet: true }),
        prompt ? call('brain:preview', { projectId: project.id, prompt, conversationId: convId }, { quiet: true }) : null,
      ]);
      if (turn !== opening) return;
      preview = p; brainPreview = b;
    } catch { return; }
    renderComposer();
  }

  function renderComposer() {
    const busy = running();
    stopBtn.hidden = !busy; sendBtn.hidden = busy; ta.disabled = !project;
    ta.placeholder = busy ? remote ? 'O Claude está trabalhando…' : 'O Claude está trabalhando. Se quiser, já escreva o próximo pedido.' : ask ? 'Ou responda com suas palavras…' : conv ? 'Escreva a próxima mensagem…' : remote ? 'O que você quer fazer?' : 'O que você quer fazer?  (Enter envia)';
    if (!project || !preview || ask) { mount(chipsEl); mount(localEl); return; }
    const p = preview; const lists = state.lists;
    const changed = [opts.skillMode !== 'inherit', opts.toolsProfile, opts.profileId].filter(Boolean).length;
    mount(chipsEl,
      h('button', { class: 'chip', title: p.route.reason, onclick: (e) => modelMenu(e.currentTarget) }, icon('cpu'), opts.model === 'auto' ? ['Automático: ', h('b', modelLabel(p.route.model))] : h('b', modelLabel(opts.model)), opts.effort !== 'auto' ? ` · esforço ${EFFORT_LABEL[opts.effort]}` : null, icon('chevron-down')),
      h('button', { class: 'chip', title: 'O quanto o Claude pode fazer sem pedir', onclick: (e) => simpleMenu(e.currentTarget, 'permissionMode', [
        { value: 'bypassPermissions', label: 'Autônomo', sub: 'Faz tudo sem pedir; só para no que não tem volta (apagar tudo, reescrever o histórico do git)' },
        { value: 'default', label: 'Pedir autorização', sub: 'Edições e comandos esperam você liberar' },
        { value: 'acceptEdits', label: 'Aceitar edições', sub: 'Edita arquivos do projeto sem pedir; comandos ainda pedem' },
        { value: 'plan', label: 'Somente planejar', sub: 'Não altera nada; devolve um plano' }]) }, icon('lock'), h('b', lists.permissions[p.permissionMode] || p.permissionMode), icon('chevron-down')),
      h('button', { class: ['chip', changed && 'accent'], title: 'Economia, ferramentas, skills, perfil e notas', onclick: (e) => adjustMenu(e.currentTarget) }, icon('gear'), 'Ajustes', changed ? h('b', `(${changed})`) : null, icon('chevron-down')),
      economyOn() ? h('span', { class: 'chip eco', title: 'Menos contexto e só leitura e edição. Desligue em Ajustes.' }, icon('leaf'), 'Econômico') : null);
    const c = cacheInfo();
    const reread = c && c.warm && ((opts.model !== 'auto' && conv.last_model && !conv.last_model.includes(opts.model)) || changed);
    mount(localEl,
      reread ? h('span', { class: 'badge warn', title: `O contexto pronto vale por modelo e por conjunto de ferramentas (${fmt.tokens(conv.last_context_tokens)} tokens).` }, 'Esta troca faz o Claude reler a conversa e gasta mais desta vez') : null,
      !busy && (p.local || []).length ? [h('span', { class: 'muted small' }, 'Dá para fazer sem gastar:'), p.local.map((a) => btn(a.label, { size: 'sm', icon: 'bolt', onClick: () => localAction(a.id) }))] : null);
  }

  function adjustMenu(anchor) {
    const p = preview; const tools = state.lists.tools; const notes = brainPreview ? brainPreview.notes : [];
    menu(anchor, [
      { label: 'Modo econômico', sub: 'Menos contexto e só leitura e edição, em todo o projeto', checked: economyOn(), onClick: toggleEconomy },
      { sep: true },
      { label: 'Ferramentas', sub: (tools[p.toolsProfile] || {}).label || p.toolsProfile, icon: 'terminal', onClick: () => simpleMenu(anchor, 'toolsProfile', Object.entries(tools).map(([k, v]) => ({ value: k, label: v.label, sub: v.tools ? (v.tools.length ? v.tools.join(', ') : 'Só conversa: o menor gasto possível') : 'Inclui terminal' }))) },
      { label: 'Skills', sub: p.skillMode === 'none' ? 'Nenhuma' : p.skillMode === 'selected' ? p.selected.join(', ') : 'Todas', icon: 'puzzle', onClick: () => skillsMenu(anchor) },
      { label: 'Perfil de trabalho', sub: p.profile ? p.profile.name : 'Nenhum', icon: 'layers', onClick: () => profileMenu(anchor) },
      { label: 'Notas do cérebro', sub: notes.length ? `${fmt.n(notes.length, 'nota vai', 'notas vão')} junto com este pedido` : 'Escolhidas conforme o pedido', icon: 'brain', onClick: contextModal },
    ], { width: 340 });
  }
  async function toggleEconomy() {
    try {
      await call('projects:toggleEconomy', { projectId: project.id });
      await refreshProjects(); project = activeProject();
      toast(economyOn() ? 'Modo econômico ligado neste projeto' : 'Modo econômico desligado'); runPreview();
    } catch { /* exibido */ }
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
    if (!project || !prompt || sendBtn.disabled) return;
    if (running()) { toast('O Claude ainda está trabalhando. Espere terminar ou pause para enviar.', 'info'); return; }
    sendBtn.disabled = true; stick = true;
    try {
      if (ask) { const a = ask; a.hold(); await sendAnswers(convId, a.picks()); a.forget(); return; }
      pendingNew = !convId;
      const key = draftKey();
      const r = await call('run:start', { projectId: project.id, conversationId: convId, prompt, options: opts });
      drafts.delete(key); setText('');
      // A escolha manual vale para esta mensagem; depois o automático assume e mantém o modelo enquanto
      // o cache quente compensar, sem prender a conversa inteira no mais caro.
      opts = { ...opts, model: 'auto', effort: 'auto' };
      if (r.conversationId) {
        convId = r.conversationId; state.openConversation = convId;
        if (!location.hash.includes(`c=${convId}`)) history.replaceState(null, '', `#/chat?c=${convId}`);
        if (!conv) conv = await call('conv:get', { conversationId: convId });
        loadList(); renderHead();
      }
    } catch { /* erro já exibido; o texto continua no campo */ }
    finally { sendBtn.disabled = false; pendingNew = false; renderComposer(); }
  }

  async function stop() {
    const r = state.activeRuns.find((x) => x.conversationId === convId);
    if (r) await call('run:cancel', { runId: r.runId });
  }
  async function resume() { stick = true; try { await call('run:resume', { conversationId: convId }); } catch { /* exibido */ } }

  async function retry({ stronger = false, model = null } = {}) {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    if (lastUser.meta && lastUser.meta.answers && !stronger && !model) { resume(); return; } // já foi tudo combinado: só continuar
    stick = true;
    try { await call('run:start', { projectId: project.id, conversationId: convId, prompt: lastUser.content, options: { ...opts, ...(model ? { model } : {}), escalate: stronger } }); } catch { /* exibido */ }
  }

  async function authorize(rules, always) {
    if (!rules.length) { toast('Marque ao menos uma permissão', 'warn'); return; }
    if (always) {
      const ok = await confirmDialog({ title: 'Permitir sempre neste projeto?', message: 'Estas regras passam a valer para todas as próximas tarefas deste projeto. Você pode removê-las em Projetos › Ajustes.', confirmLabel: 'Permitir sempre', details: h('div', { class: 'ctx-list' }, rules.map((r) => h('code', r))) });
      if (!ok) return;
    }
    stick = true;
    try { await call('run:authorize', { conversationId: convId, rules, always }); } catch { /* exibido */ }
  }

  async function localAction(id) {
    try {
      const r = await call('local:action', { projectId: project.id, conversationId: convId, action: id });
      setText(''); stick = true;
      if (r.message) addMessage({ ...r.message, meta: r.message.meta || {} });
      else if (r.output) modal({ title: r.title, wide: true, body: renderMarkdown(r.plain ? r.output : '```\n' + r.output + '\n```', { onLink }) });
      else toast(r.title);
      runPreview();
    } catch { /* exibido */ }
  }

  async function rename() {
    const t = await promptDialog({ title: 'Renomear conversa', label: 'Título', value: conv.title });
    if (t == null) return;
    conv = await call('conv:rename', { conversationId: convId, title: t });
    renderHead(); loadList();
  }
  async function archive() {
    const was = conv.archived;
    await call('conv:archive', { conversationId: convId, archived: !was });
    toast(was ? 'Conversa desarquivada' : 'Conversa arquivada'); leaveConversation(); loadList();
  }
  async function remove() {
    if (!(await confirmDialog({ title: 'Apagar esta conversa?', message: 'As mensagens somem do CLAUDIO. O histórico de consumo continua. Não dá para desfazer.', confirmLabel: 'Apagar', danger: true }))) return;
    await call('conv:remove', { conversationId: convId }); leaveConversation(); loadList();
  }
  async function continueFresh() {
    const c = await call('conv:continueFresh', { conversationId: convId });
    go('chat', { c: c.id }); loadList();
    toast('Conversa nova aberta com o resumo da anterior');
  }

  // Conversa livre → projeto: o Claude já começa lá, com o resumo desta conversa.
  async function handoff(opt) {
    try {
      const r = await call('conv:handoff', { conversationId: convId, ...opt });
      if (!r) return; // escolha de pasta cancelada
      await refreshProjects();
      if (r.error) toast(`A conversa foi para ${r.name}, mas o Claude não começou: ${r.error}`, 'warn', 6000);
      else toast(r.already ? `Esta conversa já continua em ${r.name}` : r.created ? `Projeto ${r.name} criado. O Claude continua lá.` : `O Claude continua em ${r.name}`);
      go('chat', { c: r.conversationId });
    } catch { /* exibido */ }
  }
  function pickProject(anchor) {
    const list = state.projects.filter((p) => !p.general);
    menu(anchor, [{ header: list.length ? 'Continuar em qual projeto?' : 'Nenhum projeto ainda' },
      ...list.map((p) => ({ label: p.name, sub: p.path, icon: 'folder', onClick: () => handoff({ projectId: p.id }) })),
      ...(remote ? [] : [{ sep: true }, { label: 'Projeto novo…', sub: 'Escolha ou crie a pasta dele', icon: 'plus', onClick: () => handoff({ choose: true }) }])], { align: 'right', width: 360 });
  }

  // ---------- eventos ao vivo ----------
  function onRun(ev) {
    const mine = ev.conversationId != null && (ev.conversationId === convId || (pendingNew && ev.type === 'start' && project && ev.projectId === project.id && !ev.scheduled));
    if (!mine) return;
    if (queue) { queue.push(ev); return; }
    const l = live.get(ev.runId);
    if (ev.type === 'start') {
      convId = ev.conversationId; state.openConversation = convId; conv = ev.conversation || conv;
      if (!l) live.set(ev.runId, liveRun({}, { onLink }));
      if (ev.userMessage && !messages.some((m) => m.id === ev.userMessage.id)) { messages.push(ev.userMessage); shown++; }
      renderThread(); renderHead(); renderAsk(); renderComposer();
    } else if (ev.type === 'done') {
      if (l) { l.stop(); l.el.remove(); live.delete(ev.runId); }
      conv = ev.conversation || conv;
      if (ev.message) addMessage(ev.message);
      renderHead(); renderAsk(); renderComposer(); runPreview();
    } else if (l) l.push(ev);
  }
  offs.push(on('run', (ev) => { if (ev.projectId && project && ev.projectId === project.id && ['start', 'done'].includes(ev.type)) loadList(); onRun(ev); }));
  offs.push(on('active-project', async (id) => { if (project && project.id === id) return; project = activeProject(); leaveConversation(); await loadList(); runPreview(); }));
  offs.push(on('resync', async () => {
    loadList(); const id = convId; if (!id) return;
    const now = await call('conv:messages', { conversationId: id }, { quiet: true }).catch(() => null);
    const last = (list) => (list.length ? list[list.length - 1].id : 0);
    if (now && id === convId && (live.size || running() || last(now) !== last(messages))) await openConversation(id);
  }));
  offs.push(on('projects', () => { const p = activeProject(); if (p && project && p.id === project.id) project = p; }));
  let ticks = 0;
  const tick = setInterval(() => {
    for (const el of inner.querySelectorAll('[data-since]')) el.textContent = fmt.dur(Date.now() - Date.parse(el.dataset.since));
    if (++ticks % 30 === 0 && conv) renderHead(); // o "contexto pronto" vence com o tempo
  }, 1000);
  offs.push(() => clearInterval(tick));

  function keys(e) {
    if (document.querySelector('#layer .modal, #layer .menu')) return;
    if (e.key === 'Escape' && running()) { e.preventDefault(); stop(); return; }
    if (ask) ask.key(e);
  }
  document.addEventListener('keydown', keys);
  offs.push(() => document.removeEventListener('keydown', keys));
  offs.push(on('focus-composer', () => ta.focus()), on('new-chat', () => { if (convId || messages.length) newConversation(); else ta.focus(); }));
  offs.push(() => { pane(false); if (ask) ask.hold(); clearLive(); opening++; state.openConversation = null; });

  // Pedido escrito na tela inicial: chega aqui já para enviar.
  async function takePending() {
    const text = state.pendingPrompt; state.pendingPrompt = null;
    if (text) { setText(text); await send(); }
  }

  // ---------- início ----------
  await loadList();
  if (params.novo) newConversation(); else await openConversation(convId);
  runPreview();
  if (!ask) focusField();
  takePending();

  return {
    cleanup: () => offs.forEach((f) => f()),
    update: async (p) => {
      if (p.novo) { newConversation(); takePending(); return; }
      const id = p.c ? Number(p.c) : null; pane(!!id);
      if (id !== convId) { await openConversation(id); renderList(); runPreview(); if (!ask) focusField(); }
    },
  };
}
