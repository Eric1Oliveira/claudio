import { h, icon, btn, fmt, mount, field, input, textarea, select, toggle, confirmDialog, toast, modal, empty, eyebrow } from '../ui.js';
import { state, remote, call, go, on, setSetting } from '../store.js';
import { renderMarkdown } from '../markdown.js';

const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const ACTIONS = { claude: 'Mensagem ao Claude', relatorio_dia: 'Relatório local do dia (sem IA)', relatorio_semana: 'Resumo local da semana (sem IA)' };
const STATUS = { sucesso: ['ok', 'concluída'], erro: ['err', 'erro'], perdida: ['warn', 'perdida'], executando: ['brass', 'executando'], cancelada: ['', 'cancelada'], bloqueada: ['warn', 'precisa de autorização'], atrasada: ['warn', 'atrasada'] };

function describe(s) {
  const at = `às ${s.time}`;
  switch (s.recurrence) {
    case 'once': return `Uma vez, ${s.date ? s.date.split('-').reverse().join('/') : '—'} ${at}`;
    case 'daily': return `Todo dia ${at}`;
    case 'weekdays': return `Dias úteis ${at}`;
    case 'weekly': return `${s.days.map((d) => WD[d]).join(', ')} ${at}`;
    case 'monthly': return `Todo dia ${s.days[0] || 1} do mês ${at}`;
    case 'interval': return `A cada ${s.interval_min} min`;
    default: return s.recurrence;
  }
}

export default async function scheduler(root, params) {
  const head = h('header', { class: 'view-head' });
  const body = h('div', { class: 'view-body' });
  root.append(head, body);
  const offs = [];

  mount(head, h('div', h('h1', { class: 'view-title' }, 'Agendador'), h('p', { class: 'view-sub' }, 'Mensagens e relatórios em horário marcado, rodando neste computador. Nada é executado em segredo: horários perdidos ficam registrados e avisados.')),
    h('div', { class: 'view-actions' }, btn('Novo agendamento', { kind: 'primary', icon: 'plus', onClick: () => edit() })));

  async function render() {
    const [list, runs] = await Promise.all([call('schedules:list'), call('schedules:runs', {})]);
    const s = state.settings;
    mount(body,
      h('div', { class: 'note info', style: { marginBottom: '18px' } }, icon('info'), h('div', { class: 'grow' },
        'Os agendamentos rodam com o CLAUDIO aberto ou minimizado na bandeja. ', s['general.closeToTray'] ? 'Fechar a janela mantém o app na bandeja. ' : h('b', 'Fechar a janela encerra o app (ajuste em Configurações). '),
        s['general.startWithWindows'] ? 'Ele inicia junto com o Windows.' : 'Ative "Iniciar com o Windows" para não perder horários depois de reiniciar o PC.'),
      !remote && !s['general.startWithWindows'] ? btn('Iniciar com o Windows', { size: 'sm', onClick: async () => { await setSetting('general.startWithWindows', true); toast('O CLAUDIO vai iniciar com o Windows, na bandeja'); render(); } }) : null),

      h('section', { class: 'section' }, eyebrow('Agendamentos'),
        list.length ? h('table', { class: 'table sched-table' },
          h('thead', h('tr', h('th', 'Ativo'), h('th', 'Agendamento'), h('th', 'Projeto'), h('th', 'Próxima'), h('th', 'Última'), h('th', ''))),
          h('tbody', list.map((x) => {
            const st = STATUS[x.last_status];
            return h('tr', { class: !x.enabled ? 'off' : null },
              h('td', toggle(!!x.enabled, async (v) => { await call('schedules:toggle', { scheduleId: x.id, enabled: v }); render(); }, { 'aria-label': `Ativar ${x.name}` })),
              h('td', h('b', x.name), h('div', { class: 'small muted' }, `${describe(x)} · ${ACTIONS[x.action]}`), x.allow_edits ? h('span', { class: 'badge warn' }, 'pode editar arquivos') : null),
              h('td', { class: 'small' }, x.project_name || (x.action === 'claude' ? '—' : 'todos')),
              h('td', { class: 'small num' }, x.enabled && x.next_run_at ? [fmt.dt(x.next_run_at), h('div', { class: 'muted' }, fmt.rel(x.next_run_at))] : h('span', { class: 'muted' }, x.recurrence === 'once' && x.last_run_at ? 'já executado' : 'pausado')),
              h('td', st ? h('span', { class: `badge ${st[0]}` }, st[1]) : h('span', { class: 'muted small' }, '—')),
              h('td', { class: 'r nowrap' },
                btn('', { size: 'sm', kind: 'ghost', icon: 'play', title: 'Executar agora', onClick: async () => { await call('schedules:runNow', { scheduleId: x.id }); toast(`"${x.name}" iniciado`); render(); } }),
                btn('', { size: 'sm', kind: 'ghost', icon: 'pencil', title: 'Editar', onClick: () => edit(x) }),
                btn('', { size: 'sm', kind: 'ghost', icon: 'trash', title: 'Excluir', onClick: async () => { if (await confirmDialog({ title: `Excluir "${x.name}"?`, message: 'O histórico de execuções deste agendamento também será apagado.', confirmLabel: 'Excluir', danger: true })) { await call('schedules:remove', { scheduleId: x.id }); render(); } } })));
          })))
          : empty({ title: 'Nada agendado', text: 'Ex.: todo dia às 08:00 pedir ao Claude uma análise das pendências do projeto, ou um relatório local de consumo no fim do dia.', action: btn('Criar agendamento', { kind: 'primary', icon: 'plus', onClick: () => edit() }) })),

      h('section', { class: 'section' }, eyebrow('Execuções'),
        runs.length ? h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Planejada'), h('th', 'Agendamento'), h('th', 'Situação'), h('th', 'Detalhe'), h('th', ''))),
          h('tbody', runs.map((r) => {
            const st = STATUS[r.status] || ['', r.status];
            return h('tr', h('td', { class: 'small num nowrap' }, fmt.dt(r.planned_at || r.started_at)), h('td', r.name), h('td', h('span', { class: `badge ${st[0]}` }, st[1])),
              h('td', { class: 'small ellipsis', style: { maxWidth: '420px' } }, (r.detail || '').replace(/[#*]/g, '').slice(0, 160)),
              h('td', { class: 'r nowrap' }, r.conversation_id ? btn('Abrir conversa', { size: 'sm', kind: 'ghost', onClick: () => go('chat', { c: r.conversation_id }) })
                : r.detail && r.status === 'sucesso' ? btn('Ver relatório', { size: 'sm', kind: 'ghost', onClick: () => showReport(r) }) : null));
          })))
          : h('p', { class: 'muted' }, 'Nenhuma execução ainda.')));
    if (params.run) { const r = runs.find((x) => x.id === Number(params.run)); if (r) showReport(r); params.run = null; }
  }

  function showReport(r) { modal({ title: r.name, wide: true, body: renderMarkdown(r.detail || '') }); }

  function edit(x) {
    const d = x ? { ...x, days: [...x.days] } : { name: '', action: 'claude', project_id: state.activeProjectId, prompt: '', recurrence: 'daily', time: '08:00', days: [1], date: new Date().toLocaleDateString('sv-SE'), interval_min: 60, model: 'auto', allow_edits: 0, catch_up: 'avisar', enabled: 1 };
    const dyn = h('div', { class: 'stack' });
    const drawDyn = () => {
      const parts = [];
      if (d.action === 'claude') {
        parts.push(field('Projeto', select(state.projects.map((p) => ({ value: p.id, label: p.name })), d.project_id, (v) => { d.project_id = Number(v); })));
        parts.push(field('Mensagem para o Claude', textarea(d.prompt, { rows: 4, placeholder: 'Ex.: Liste as pendências do projeto e sugira a próxima tarefa, sem alterar nada.', onInput: (v) => { d.prompt = v; } })));
      }
      const rec = [];
      if (d.recurrence === 'once') rec.push(field('Data', input(d.date, { type: 'date', onInput: (v) => { d.date = v; } })));
      if (d.recurrence === 'weekly') rec.push(h('div', { class: 'field' }, h('span', { class: 'label' }, 'Dias'), h('div', { class: 'row-wrap' }, WD.map((w, i) => h('label', { class: 'chip day' }, h('input', { type: 'checkbox', checked: d.days.includes(i), onchange: (e) => { d.days = e.target.checked ? [...new Set([...d.days, i])] : d.days.filter((n) => n !== i); } }), w)))));
      if (d.recurrence === 'monthly') rec.push(field('Dia do mês', input(d.days[0] || 1, { type: 'number', attrs: { min: 1, max: 28 }, onInput: (v) => { d.days = [Number(v)]; } }), 'De 1 a 28.'));
      if (d.recurrence === 'interval') rec.push(field('Intervalo (minutos)', input(d.interval_min, { type: 'number', attrs: { min: 5, step: 5 }, onInput: (v) => { d.interval_min = Number(v); } }), 'Mínimo de 5 minutos.'));
      if (d.recurrence !== 'interval') rec.push(field('Horário', input(d.time, { type: 'time', onInput: (v) => { d.time = v; } })));
      parts.push(h('div', { class: 'grid-2' }, field('Repetição', select([{ value: 'once', label: 'Uma vez' }, { value: 'daily', label: 'Todo dia' }, { value: 'weekdays', label: 'Dias úteis' }, { value: 'weekly', label: 'Dias da semana' }, { value: 'monthly', label: 'Mensal' }, { value: 'interval', label: 'A cada N minutos' }], d.recurrence, (v) => { d.recurrence = v; if (v === 'interval') d.time = d.time || '08:00'; drawDyn(); })), ...rec));
      if (d.action === 'claude') {
        parts.push(h('div', { class: 'grid-2' },
          field('Modelo', select([{ value: 'auto', label: 'Automático (econômico)' }, ...state.lists.models.map((m) => ({ value: m.alias, label: m.label }))], d.model, (v) => { d.model = v; })),
          field('Se o horário for perdido', select([{ value: 'avisar', label: 'Só avisar (recomendado)' }, { value: 'executar', label: 'Executar ao abrir o CLAUDIO' }], d.catch_up, (v) => { d.catch_up = v; }))));
        const editToggle = toggle(!!d.allow_edits, async (v) => {
          if (v && !(await confirmDialog({ title: 'Permitir que o agendamento edite arquivos?', message: 'O Claude poderá criar e alterar arquivos dentro da pasta do projeto sem perguntar, no horário marcado. Comandos de terminal continuam proibidos em agendamentos, então ele não consegue apagar arquivos nem publicar nada.', confirmLabel: 'Permitir edições' }))) { editToggle.checked = false; return; }
          d.allow_edits = v ? 1 : 0;
        });
        parts.push(h('label', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', 'Permitir edições de arquivos'), h('div', { class: 'hint' }, 'Desligado, o agendamento só lê e analisa o projeto. Terminal nunca é liberado em agendamentos.')), editToggle));
      } else {
        parts.push(h('p', { class: 'hint' }, 'Montado localmente a partir das métricas do CLAUDIO. Não usa o Claude nem consome tokens. O resultado fica no histórico de execuções e gera uma notificação.'));
      }
      mount(dyn, parts);
    };
    drawDyn();
    modal({ title: x ? `Editar "${x.name}"` : 'Novo agendamento', body: h('div', { class: 'stack' },
      h('div', { class: 'grid-2' }, field('Nome', input(d.name, { placeholder: 'Ex.: Análise diária de pendências', onInput: (v) => { d.name = v; } })),
        field('Tipo', select(Object.entries(ACTIONS).map(([k, v]) => ({ value: k, label: v })), d.action, (v) => { d.action = v; drawDyn(); }))), dyn),
    actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: 'Salvar agendamento', kind: 'primary', onClick: async () => {
      try { await call('schedules:save', { data: d }); toast('Agendamento salvo'); render(); } catch { return false; }
      return true;
    } }] });
  }

  await render();
  offs.push(on('schedules', () => render()));
  return { cleanup: () => offs.forEach((f) => f()), update: (p) => { if (p.run) { params.run = p.run; render(); } } };
}
