import { h, icon, btn, fmt, mount, field, input, select, toggle, checkRow, seg, confirmDialog, toast, eyebrow, src } from '../ui.js';
import { state, remote, call, setSetting, emit, on, go } from '../store.js';

const SECTIONS = [
  ['geral', 'Geral', 'gear'], ['aparencia', 'Aparência', 'sidebar'], ['ilha', 'Ilha no topo', 'island'], ['celular', 'Celular', 'phone'], ['claude', 'Claude Code', 'terminal'], ['economia', 'Economia', 'leaf'],
  ['notificacoes', 'Avisos', 'bell'], ['mascote', 'Robô', 'bot'], ['backup', 'Backup e dados', 'archive'],
  ['atualizacoes', 'Atualizações', 'refresh'], ['sobre', 'Sobre', 'info'],
];

const UPDATE_STATUS = {
  idle: 'Pronto para verificar', checking: 'Procurando atualizações…', available: 'Atualização disponível',
  'not-available': 'Você está na versão mais recente', downloading: 'Baixando atualização…', downloaded: 'Baixada — pronta para instalar',
  error: 'Não foi possível verificar', 'not-configured': 'Repositório de atualizações não configurado',
};

export default async function settings(root, params) {
  // Do celular, só o que faz sentido de longe; o resto pede alguém na frente do PC.
  const sections = remote ? ['celular', 'aparencia', 'economia', 'notificacoes'].map((id) => SECTIONS.find((s) => s[0] === id)) : SECTIONS;
  let section = params.s || sections[0][0]; let leave = null;
  const head = h('header', { class: 'view-head' }, h('div', h('h1', { class: 'view-title' }, 'Configurações'), h('p', { class: 'view-sub' }, remote ? 'Valem para o CLAUDIO do PC também.' : 'Tudo fica salvo neste computador.')));
  const navEl = h('nav', { class: 'set-nav' });
  const content = h('div', { class: 'set-content' });
  root.append(head, h('div', { class: 'view-body flush set' }, navEl, content));

  const S = () => state.settings;
  const set = async (k, v) => { await setSetting(k, v); };
  const num = (k, { min, max, step = 1, suffix }) => {
    const el = input(S()[k], { type: 'number', attrs: { min, max, step }, onChange: async (v) => { const n = Math.min(max, Math.max(min, Number(v) || min)); el.value = n; await set(k, n); toast('Salvo'); } });
    return suffix ? h('div', { class: 'row' }, el, h('span', { class: 'muted small nowrap' }, suffix)) : el;
  };

  function renderNav() {
    mount(navEl, sections.map(([id, label, ic]) => h('button', { class: 'set-nav-item', 'aria-current': section === id ? 'page' : null, onclick: () => { section = id; history.replaceState(null, '', `#/config?s=${id}`); render(); } }, icon(ic), label)));
  }

  async function render() {
    renderNav();
    const s = S();
    if (leave) { leave(); leave = null; }
    let node;
    if (section === 'geral') {
      node = [eyebrow('Inicialização'), h('div', { class: 'panel set-panel' },
        checkRow('Iniciar com o Windows', 'Abre o CLAUDIO ao entrar no Windows, para os agendamentos não perderem horário. Só funciona na versão instalada.', s['general.startWithWindows'], (v) => set('general.startWithWindows', v)),
        checkRow('Iniciar minimizado na bandeja', 'Quando abrir junto com o Windows, fica só na bandeja até você chamar.', s['general.startHidden'], (v) => set('general.startHidden', v)),
        checkRow('Fechar a janela mantém o CLAUDIO na bandeja', 'Os agendamentos continuam rodando. Para sair de vez, use "Sair" no ícone da bandeja.', s['general.closeToTray'], (v) => set('general.closeToTray', v)))];
    } else if (section === 'aparencia') {
      node = [eyebrow('Tema'), h('div', { class: 'panel set-panel' },
        h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Tema'), h('div', { class: 'hint' }, 'Grafite é o padrão, pensado para longas sessões.')),
          seg([{ value: 'grafite', label: 'Grafite (escuro)' }, { value: 'claro', label: 'Claro' }], s['ui.theme'], (v) => set('ui.theme', v))),
        checkRow('Reduzir animações', 'Desliga transições e o movimento do robô. O Windows também pode pedir isso nas opções de acessibilidade.', s['ui.reduceMotion'], (v) => set('ui.reduceMotion', v)),
        remote ? null : checkRow('Modo foco', 'Esconde a barra lateral e a lista de conversas. Só você e o Claude. Atalho: Ctrl+Shift+F.', s['ui.focusMode'], (v) => set('ui.focusMode', v)),
        remote ? null : checkRow('Barra lateral recolhida', 'Mostra só os ícones. Em janelas estreitas ela recolhe sozinha.', s['ui.sidebarCollapsed'], (v) => set('ui.sidebarCollapsed', v)))];
    } else if (section === 'ilha') {
      node = [eyebrow('Ilha'), h('div', { class: 'panel set-panel' },
        checkRow('Mostrar a ilha no topo da tela', 'Uma barrinha sempre visível, mesmo com o CLAUDIO fechado na bandeja. Mostra o que o Claude está fazendo e quanto resta do limite.', s['island.enabled'], (v) => set('island.enabled', v)),
        checkRow('Abrir ao passar o mouse', 'Desligado, ela só abre com um clique.', s['island.hover'], (v) => set('island.hover', v)),
        h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Posição'), h('div', { class: 'hint' }, 'Arraste a ilha para onde quiser. Soltando perto do centro do topo, ela encaixa de volta.')), btn('Voltar para o centro', { size: 'sm', icon: 'refresh', onClick: async () => { await call('island:center'); toast('A ilha voltou para o centro'); } })))];
    } else if (section === 'celular') {
      const page = await import(remote ? '../remote/settings.js' : './phone.js');
      ({ node, leave } = page.default());
    } else if (section === 'claude') {
      const cli = state.cli || {};
      const auth = cli.auth || {};
      const dirs = s['claude.globalDirs'] || [];
      node = [eyebrow('Instalação e login'),
        h('div', { class: 'panel set-panel' },
          h('dl', { class: 'kv', style: { padding: '12px 0' } },
            h('dt', 'Executável'), h('dd', { class: 'mono small selectable' }, cli.found ? cli.path : h('span', { class: 'badge err' }, 'não encontrado')),
            h('dt', 'Versão'), h('dd', { class: 'num' }, cli.version || '—'),
            h('dt', 'Login'), h('dd', auth.loggedIn ? [`${auth.method === 'claude.ai' ? 'Conta Claude (assinatura)' : auth.method} · plano ${auth.plan || '—'} · ${auth.account || ''} `, src('oficial')] : h('span', { class: 'badge err' }, 'sem login — rode "claude" num terminal para entrar')),
            h('dt', 'Verificado'), h('dd', cli.checkedAt ? fmt.rel(cli.checkedAt) : '—')),
          cli.error ? h('div', { class: 'note warn' }, icon('alert'), h('div', cli.error)) : null,
          h('div', { class: 'row', style: { padding: '4px 0 12px' } },
            btn('Verificar de novo', { icon: 'refresh', onClick: async () => { state.cli = await call('claude:check'); emit('cli', state.cli); render(); } }),
            btn('Localizar executável…', { kind: 'ghost', onClick: async () => { const r = await call('claude:pickExecutable'); if (r) { state.cli = r; render(); } } }),
            s['claude.path'] ? btn('Usar detecção automática', { kind: 'ghost', onClick: async () => { await set('claude.path', ''); state.cli = await call('claude:check'); render(); } }) : null)),
        eyebrow('Cobrança'),
        h('div', { class: 'panel set-panel' },
          checkRow('Bloquear API paga', 'Remove ANTHROPIC_API_KEY e variáveis de provedores pagos do ambiente do Claude Code e interrompe qualquer execução em que o Claude Code informe cobrança por chave de API. Mantém tudo dentro da assinatura.', s['claude.blockPaidApi'], async (v) => {
            if (!v && !(await confirmDialog({ title: 'Desligar o bloqueio de API paga?', message: 'Se existir uma chave de API no seu sistema, o Claude Code pode passar a cobrar por token fora da assinatura.', confirmLabel: 'Desligar', danger: true }))) { render(); return; }
            set('claude.blockPaidApi', v);
          }),
          cli.paidEnv && cli.paidEnv.length ? h('div', { class: 'note warn', style: { marginBottom: '12px' } }, icon('alert'), h('div', `Encontrado no seu sistema: ${cli.paidEnv.join(', ')}. ${s['claude.blockPaidApi'] ? 'O CLAUDIO remove essas variáveis ao chamar o Claude Code.' : 'Com o bloqueio desligado, elas podem gerar cobrança.'}`)) : null),
        eyebrow('Sessões'),
        h('div', { class: 'panel set-panel' },
          h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Idioma das respostas'), h('div', { class: 'hint' }, 'Instrução curta enviada no início de cada conversa.')),
            select([{ value: 'pt-BR', label: 'Português (Brasil)' }, { value: 'en', label: 'English' }, { value: 'es', label: 'Español' }, { value: 'auto', label: 'Sem instrução (o Claude decide)' }], s['claude.responseLanguage'], (v) => set('claude.responseLanguage', v), { style: { width: '240px' } })),
          checkRow('Ler o uso oficial da conta', 'Mostra o mesmo percentual do painel de uso do Claude (sessão de 5 h e semana). O CLAUDIO usa o login que o Claude Code já guarda neste PC só para essa consulta: nada é gravado e nada vai para outro lugar além da Anthropic.', s['usage.accountOfficial'], (v) => set('usage.accountOfficial', v)),
          checkRow('Respostas enxutas e autônomas', 'O Claude faz até o fim sem pedir confirmação, confere antes de dar por pronto e responde em poucas linhas. Vale para conversas novas. Ligado ou não, ele pergunta antes de construir algo novo, com opções para clicar.', s['claude.leanReplies'], (v) => set('claude.leanReplies', v)),
          checkRow('Texto ao vivo', 'Mostra a resposta enquanto é escrita. Não muda o consumo.', s['claude.partialMessages'], (v) => set('claude.partialMessages', v)),
          checkRow('Carregar conectores MCP', 'Desligado, as conversas do CLAUDIO não carregam servidores MCP nem os conectores do claude.ai. Eles conectam no meio de cada resposta e fazem o cache da conversa ser regravado. Ligue só se precisar de uma ferramenta MCP aqui.', s['claude.loadMcp'], (v) => set('claude.loadMcp', v)),
          checkRow('Memória automática do Claude Code', 'Desligada, o Claude Code não carrega o índice de memórias da pasta (3 a 6 mil tokens por chamada, medido). A memória do projeto continua chegando pelo cérebro do CLAUDIO.', s['claude.autoMemory'], (v) => set('claude.autoMemory', v)),
          checkRow('Mover dados da máquina para fora do system prompt', 'Opção oficial --exclude-dynamic-system-prompt-sections. Com ela, conversas novas releem do cache o início que outras conversas já gravaram, inclusive em outros projetos.', s['claude.excludeDynamicSections'], (v) => set('claude.excludeDynamicSections', v))),
        eyebrow('Diretórios autorizados em todos os projetos'),
        h('div', { class: 'panel set-panel' },
          h('p', { class: 'hint' }, 'Além da pasta de cada projeto. Prefira autorizar por projeto, em Projetos › Ajustes.'),
          dirs.length ? dirs.map((d) => h('div', { class: 'pj-dir' }, icon('lock'), h('span', { class: 'grow mono small' }, d), btn('Remover', { size: 'sm', kind: 'ghost', onClick: async () => { state.settings = await call('claude:removeGlobalDir', { dir: d }); render(); } }))) : h('p', { class: 'muted small' }, 'Nenhum.'),
          h('div', { style: { padding: '10px 0 14px' } }, btn('Autorizar diretório', { size: 'sm', icon: 'plus', onClick: async () => { state.settings = await call('claude:addGlobalDir'); render(); } })))];
    } else if (section === 'economia') {
      const toolOpts = Object.entries(state.lists.tools).map(([k, v]) => ({ value: k, label: v.label }));
      node = [eyebrow('Contexto'),
        h('div', { class: 'panel set-panel' },
          h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Orçamento do cérebro por pedido'), h('div', { class: 'hint' }, 'Máximo de tokens de notas do cérebro por conversa nova. Nas continuações, só vão notas novas, até metade disso.')), num('economy.contextBudget', { min: 200, max: 8000, step: 100, suffix: 'tokens' })),
          checkRow('Aprendizado automático', 'Pede ao Claude que marque, em uma linha no fim da resposta, fatos duradouros do projeto. Viram notas "sugeridas", fora do contexto até você aprovar. Custa poucos tokens por resposta.', s['economy.autoLearn'], (v) => set('economy.autoLearn', v)),
          checkRow('Conversa fria vira sessão nova com resumo', 'Depois de 1 hora parada, o cache da conversa expira e retomá-la regravaria tudo. Acima de 40 mil tokens, o Claude começa uma sessão nova levando um resumo local (sem custo) dos pedidos, da última resposta e dos arquivos tocados.', s['economy.freshWhenCold'], (v) => set('economy.freshWhenCold', v)),
          checkRow('Permitir subagentes', 'Subagentes abrem contextos paralelos e multiplicam o consumo. Desligado, o CLAUDIO os bloqueia por regra de permissão nas tarefas com todas as ferramentas.', s['economy.allowSubagents'], (v) => set('economy.allowSubagents', v)),
          checkRow('Atalhos sem IA', 'Quando o pedido é abrir pasta, ver git status, últimos commits ou estrutura, o chat oferece fazer localmente, com 0 tokens.', s['economy.localShortcuts'], (v) => set('economy.localShortcuts', v)),
          h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Avisar conversa longa'), h('div', { class: 'hint' }, 'Quando cada chamada da conversa passar deste tamanho, o chat sugere continuar em nova conversa com resumo.')), num('economy.warnContextTokens', { min: 20000, max: 900000, step: 10000, suffix: 'tokens' }))),
        eyebrow('Padrões das tarefas (sem perfil)'),
        h('div', { class: 'panel set-panel' }, h('div', { class: 'grid-3', style: { padding: '12px 0 14px' } },
          field('Ferramentas', select(toolOpts, s['economy.defaultTools'], (v) => set('economy.defaultTools', v))),
          field('Skills', select([{ value: 'default', label: 'Todas' }, { value: 'none', label: 'Nenhuma' }], s['economy.defaultSkillMode'], (v) => set('economy.defaultSkillMode', v))),
          field('Permissão', select(Object.entries(state.lists.permissions).map(([k, v]) => ({ value: k, label: v })), s['economy.defaultPermission'], (v) => set('economy.defaultPermission', v))))),
        eyebrow('Medição'),
        h('div', { class: 'panel set-panel' },
          h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Modelo de referência'), h('div', { class: 'hint' }, 'A economia do seletor é calculada contra este modelo: quanto custaria se tudo rodasse nele.')),
            select(state.lists.models.map((m) => ({ value: m.alias, label: m.label })), s['economy.baselineModel'], (v) => set('economy.baselineModel', v), { style: { width: '160px' } })),
          h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Alerta de tarefa pesada'), h('div', { class: 'hint' }, 'Notifica quando uma única tarefa passar deste total de tokens.')), num('alerts.runTokens', { min: 10000, max: 50000000, step: 10000, suffix: 'tokens' })),
          h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Alerta de consumo diário'), h('div', { class: 'hint' }, 'Notifica uma vez por dia quando o equivalente em API do dia passar deste valor. Use 0 para desligar.')), num('alerts.dailyCost', { min: 0, max: 10000, step: 1, suffix: 'US$ equiv.' })))];
    } else if (section === 'notificacoes') {
      const kinds = state.lists.notifyKinds; const prefs = s['notify.kinds'];
      node = [eyebrow('O que avisar'), h('div', { class: 'panel set-panel' },
        h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Tipo'), h('th', 'No CLAUDIO'), h('th', 'Windows e celular'))),
          h('tbody', Object.entries(kinds).map(([k, label]) => h('tr', h('td', label),
            h('td', toggle(prefs[k] && prefs[k].app, (v) => set('notify.kinds', { ...S()['notify.kinds'], [k]: { ...S()['notify.kinds'][k], app: v } }), { 'aria-label': `${label} no CLAUDIO` })),
            h('td', toggle(prefs[k] && prefs[k].os, (v) => set('notify.kinds', { ...S()['notify.kinds'], [k]: { ...S()['notify.kinds'][k], os: v } }), { 'aria-label': `${label} no Windows e no celular` })))))),
        h('p', { class: 'hint' }, 'O aviso do Windows só aparece quando a janela do CLAUDIO não está em foco. No celular, só quando você não está usando o PC.'),
        h('div', { style: { paddingBottom: '14px' } }, btn('Enviar notificação de teste', { size: 'sm', onClick: () => call('notif:test') })))];
    } else if (section === 'mascote') {
      const b = s['mascot.behaviors'];
      const setB = (k, v) => set('mascot.behaviors', { ...S()['mascot.behaviors'], [k]: v });
      node = [eyebrow('Robô'), h('div', { class: 'panel set-panel' },
        checkRow('Mostrar o robô', 'Reage ao que o Claude está fazendo, marca foco e guarda lembretes. Leve: pausa quando a janela está escondida.', s['mascot.enabled'], (v) => set('mascot.enabled', v)),
        h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Tamanho')), seg([{ value: 's', label: 'Pequeno' }, { value: 'm', label: 'Médio' }, { value: 'l', label: 'Grande' }], s['mascot.size'], (v) => set('mascot.size', v))),
        h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Onde ele fica'), h('div', { class: 'hint' }, 'Na barra lateral ele nunca cobre controles. No rodapé, desvia de botões e campos.')),
          select([{ value: 'sidebar', label: 'Bancada da barra lateral' }, { value: 'rodape', label: 'Rodapé da janela' }, { value: 'canto', label: 'Canto inferior direito' }], s['mascot.position'], (v) => set('mascot.position', v), { style: { width: '230px' } })),
        checkRow('Comemorar as datas do Brasil', 'Roupa, enfeites e festa no Natal, Carnaval, São João, feriados e outras datas. As móveis são calculadas todo ano.', s['mascot.festive'], (v) => set('mascot.festive', v)),
        checkRow('Aparecer na ilha', 'Quando você está em outro programa, ele desce num balanço para avisar que terminou, perguntar ou dar um oi.', s['mascot.island'], (v) => set('mascot.island', v)),
        checkRow('Sons', 'Bipes curtos ao terminar, perguntar e lembrar.', s['mascot.sounds'], (v) => set('mascot.sounds', v)),
        checkRow('Silenciar falas', 'Sem balões de texto; ele só se mexe.', s['mascot.muted'], (v) => set('mascot.muted', v)),
        h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Nome, roupas, jogos e datas'), h('div', { class: 'hint' }, 'Ficam na página dele.')), btn('Abrir página', { size: 'sm', onClick: () => go('robo') }))),
      eyebrow('Comportamentos'), h('div', { class: 'panel set-panel' },
        checkRow('Andar pela bancada', null, b.andar, (v) => setB('andar', v)),
        checkRow('Trabalhar na bancada', 'Usar ferramentas, varrer.', b.ferramentas, (v) => setB('ferramentas', v)),
        checkRow('Sentar e cochilar', null, b.descansar, (v) => setB('descansar', v)),
        checkRow('Fazer coisas por conta própria', 'Tomar café, ler, tocar violão, bater bola, dar um oi na ilha.', b.aleatorio, (v) => setB('aleatorio', v)),
        checkRow('Reagir ao Claude', 'Trabalha durante as tarefas, comemora ao concluir, se preocupa com erros e chama você quando precisa de autorização.', b.reagir, (v) => setB('reagir', v)))];
    } else if (section === 'backup') {
      const list = await call('backup:list');
      node = [eyebrow('Backups automáticos'), h('div', { class: 'panel set-panel' },
        checkRow('Backup diário do banco', 'Cópia consistente do SQLite uma vez por dia (e antes de restaurar ou importar).', s['backup.auto'], (v) => set('backup.auto', v)),
        h('div', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Quantos manter')), num('backup.keep', { min: 3, max: 60, suffix: 'cópias' })),
        h('div', { class: 'row', style: { padding: '12px 0' } }, btn('Fazer backup agora', { icon: 'archive', onClick: async () => { await call('backup:now'); toast('Backup feito'); render(); } }), btn('Abrir pasta', { kind: 'ghost', icon: 'folder', onClick: () => call('backup:openFolder') }))),
      list.length ? h('table', { class: 'table', style: { marginTop: '10px' } }, h('thead', h('tr', h('th', 'Arquivo'), h('th', 'Data'), h('th', { class: 'r' }, 'Tamanho'), h('th', ''))),
        h('tbody', list.map((b) => h('tr', h('td', { class: 'mono small' }, b.name), h('td', { class: 'small' }, fmt.dt(b.mtime)), h('td', { class: 'r num small' }, `${Math.round(b.size / 1024)} KB`),
          h('td', { class: 'r' }, btn('Restaurar', { size: 'sm', kind: 'ghost', onClick: async () => {
            if (!(await confirmDialog({ title: 'Restaurar este backup?', message: `Os dados atuais serão substituídos pelos de ${fmt.dt(b.mtime)}. Antes, o CLAUDIO faz um backup do estado atual. O app reinicia em seguida.`, confirmLabel: 'Restaurar e reiniciar', danger: true }))) return;
            await call('backup:restore', { name: b.name });
          } }))))))
        : null,
      eyebrow('Exportar e importar'), h('div', { class: 'panel set-panel' },
        h('p', { class: 'hint' }, 'Exporta projetos, cérebro, conversas, perfis, agendamentos e configurações em um arquivo JSON. Não inclui senhas nem credenciais (o CLAUDIO não guarda nenhuma).'),
        h('div', { class: 'row', style: { paddingBottom: '14px' } },
          btn('Exportar dados', { icon: 'download', onClick: async () => { const r = await call('data:export'); if (r) toast('Dados exportados'); } }),
          btn('Importar dados…', { icon: 'upload', onClick: async () => {
            if (!(await confirmDialog({ title: 'Importar dados?', message: 'A importação substitui os dados atuais pelos do arquivo. Um backup é feito antes e o app reinicia ao terminar.', confirmLabel: 'Escolher arquivo', danger: true }))) return;
            const r = await call('data:import'); if (r) toast('Importado. Reiniciando…');
          } })))];
    } else if (section === 'atualizacoes') {
      const u = state.update || (state.update = await call('update:status'));
      const showNotes = u.notes && (u.status === 'available' || u.status === 'downloaded');
      const buttons = [];
      if (u.supported) {
        buttons.push(btn('Procurar atualização', { icon: 'refresh', onClick: async () => { state.update = await call('update:check'); render(); } }));
        if (u.status === 'available') buttons.push(btn('Baixar atualização', { icon: 'download', onClick: async () => { state.update = await call('update:download'); render(); } }));
        if (u.status === 'downloaded') buttons.push(btn('Reiniciar e atualizar', { icon: 'refresh', onClick: async () => {
          if (!(await confirmDialog({ title: 'Reiniciar para atualizar?', message: 'O CLAUDIO fecha, aplica a atualização e abre de novo exatamente onde você parou.', confirmLabel: 'Reiniciar e atualizar' }))) return;
          await call('update:install', { route: location.hash });
        } }));
      }
      node = [eyebrow('Atualizações do CLAUDIO'),
        h('div', { class: 'panel set-panel' },
          h('dl', { class: 'kv', style: { padding: '12px 0' } },
            h('dt', 'Versão instalada'), h('dd', { class: 'num' }, state.version.app),
            h('dt', 'Situação'), h('dd', UPDATE_STATUS[u.status] || '—'),
            u.version && u.status !== 'not-available' ? h('dt', 'Versão disponível') : null, u.version && u.status !== 'not-available' ? h('dd', { class: 'num' }, u.version) : null,
            u.checkedAt ? h('dt', 'Verificado') : null, u.checkedAt ? h('dd', fmt.rel(u.checkedAt)) : null,
            u.access ? h('dt', 'Acesso') : null, u.access ? h('dd', u.access === 'gh' ? 'Login do GitHub deste PC' : 'Token salvo nas configurações') : null),
          !u.supported ? h('div', { class: 'note' }, icon('info'), h('div', 'As atualizações automáticas só funcionam na versão instalada do CLAUDIO. No modo desenvolvedor (npm start) elas ficam desligadas.')) : null,
          u.error ? h('div', { class: 'note warn' }, icon('alert'), h('div', u.error)) : null,
          u.status === 'downloading' ? h('div', { style: { height: '8px', background: 'rgba(127,127,127,.2)', borderRadius: '6px', overflow: 'hidden', margin: '6px 0 14px' } },
            h('div', { style: { height: '100%', width: `${u.progress || 0}%`, background: '#f0a33c', transition: 'width .2s' } })) : null,
          showNotes ? h('div', { class: 'note', style: { marginBottom: '12px' } }, h('div', h('b', 'Novidades desta versão'), h('pre', { class: 'small', style: { whiteSpace: 'pre-wrap', margin: '6px 0 0', fontFamily: 'inherit' } }, u.notes))) : null,
          buttons.length ? h('div', { class: 'row', style: { padding: '4px 0 14px' } }, ...buttons) : null),
        eyebrow('Preferências'),
        h('div', { class: 'panel set-panel' },
          checkRow('Procurar atualizações automaticamente', 'Verifica ao abrir e a cada poucas horas. Nunca baixa sozinho: o download e a instalação só acontecem quando você clica.', s['update.autoCheck'], (v) => set('update.autoCheck', v))),
        eyebrow('Repositório (avançado)'),
        h('div', { class: 'panel set-panel' },
          h('p', { class: 'hint' }, 'As atualizações vêm dos Releases deste repositório no GitHub. Preencha se o CLAUDIO ainda não estiver apontado para o seu repositório.'),
          h('div', { style: { padding: '4px 0 12px' }, class: 'grid-2' },
            field('Dono (owner)', input(s['update.repoOwner'], { onChange: async (val) => { await set('update.repoOwner', val.trim()); toast('Salvo'); } , attrs: { placeholder: 'ex.: Eric1Oliveira' } })),
            field('Repositório', input(s['update.repoName'], { onChange: async (val) => { await set('update.repoName', val.trim()); toast('Salvo'); }, attrs: { placeholder: 'ex.: claudio' } }))),
          h('div', { style: { padding: '0 0 6px' } },
            field('Token do GitHub (só para repositório privado)', input(s['update.repoToken'], { type: 'password', onChange: async (val) => { await set('update.repoToken', val.trim()); toast('Salvo'); }, attrs: { placeholder: 'ghp_… (deixe vazio se o repositório for público)', autocomplete: 'off', spellcheck: 'false' } }))),
          h('p', { class: 'hint' }, 'Repositório privado: com o campo vazio, o CLAUDIO usa o login do GitHub CLI deste PC (gh), só na memória. Preencha um token só se o gh não estiver instalado ou logado; ele fica salvo só neste computador. Gere em github.com › Settings › Developer settings › Tokens, com leitura do repositório.'))];
    } else {
      const v = state.version;
      node = [eyebrow('CLAUDIO'), h('div', { class: 'panel set-panel' }, h('dl', { class: 'kv', style: { padding: '12px 0' } },
        h('dt', 'Versão'), h('dd', { class: 'num' }, v.app),
        h('dt', 'Electron / Chromium'), h('dd', { class: 'num' }, `${v.electron} / ${v.chrome}`),
        h('dt', 'Node.js'), h('dd', { class: 'num' }, v.node),
        h('dt', 'SQLite'), h('dd', { class: 'num' }, `${v.sqlite} (esquema ${v.schema})`),
        h('dt', 'Claude Code'), h('dd', { class: 'num' }, (state.cli && state.cli.version) || '—'),
        h('dt', 'Dados'), h('dd', { class: 'mono small selectable' }, v.dataDir, ' ', btn('Abrir', { size: 'sm', kind: 'ghost', onClick: () => call('app:openDataDir') })),
        h('dt', 'Fontes'), h('dd', { class: 'small' }, 'Geist e Geist Mono (Vercel) e Instrument Sans, licença SIL OFL 1.1, empacotadas no app.'))),
      h('p', { class: 'hint' }, 'O CLAUDIO usa o Claude Code instalado e o seu login. Não envia dados para terceiros e não chama a API paga. Com o acesso pelo celular ligado, os avisos passam cifrados pelo serviço do navegador.')];
    }
    mount(content, h('div', { class: 'set-inner' }, node));
  }

  const offUpdate = on('update', (u) => { state.update = u; if (section === 'atualizacoes') render(); });
  // Ilha ligada ou escondida por fora (bandeja ou a própria ilha): o interruptor acompanha.
  let shownIsland = S()['island.enabled'];
  const offSettings = on('settings', (s) => { const changed = s['island.enabled'] !== shownIsland; shownIsland = s['island.enabled']; if (changed && section === 'ilha') render(); });

  await render();
  return { update: (p) => { if (p.s) { section = p.s; render(); } }, cleanup: () => { offUpdate(); offSettings(); if (leave) leave(); } };
}
