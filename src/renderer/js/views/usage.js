import { h, icon, btn, fmt, mount, seg, src, eyebrow, empty, toast, confirmDialog } from '../ui.js';
import { state, call, go, on } from '../store.js';
import { windowPanel, modelLabel } from '../widgets.js';
import { dailyBars, hbars } from '../charts.js';

export default async function usage(root) {
  let days = 30;
  const head = h('header', { class: 'view-head' });
  const body = h('div', { class: 'view-body' });
  root.append(head, body);
  const offs = [];

  function renderHead() {
    mount(head, h('div', h('h1', { class: 'view-title' }, 'Consumo'), h('p', { class: 'view-sub' }, 'Uso real do Claude Code neste computador. Cada número diz de onde vem; nada é simulado.')),
      h('div', { class: 'view-actions' }, seg([{ value: 7, label: '7 dias' }, { value: 30, label: '30 dias' }, { value: 90, label: '90 dias' }], days, (v) => { days = v; render(); }),
        btn('Ler registros agora', { icon: 'refresh', onClick: async () => { const r = await call('usage:scan'); toast(r.error ? `Falha: ${r.error}` : `${fmt.int(r.files)} arquivo(s) lidos, ${fmt.int(r.added)} resposta(s) novas`, r.error ? 'err' : 'ok'); render(); } })));
  }

  async function render() {
    const ov = await call('usage:overview', { days });
    state.window = ov.window;
    const c = ov.compare;
    const legend = h('div', { class: 'legend-row' },
      h('span', src('oficial'), ' informado pelo Claude Code ou pela sua conta'), h('span', src('observado'), ' lido dos registros locais'), h('span', src('estimado'), ' cálculo com suposição declarada'), h('span', src('indisponivel'), ' o Claude Code não fornece'));

    const cmpRow = (label, cur, prev) => h('tr', h('td', label), h('td', { class: 'r num' }, fmt.tokens(cur.tokens)), h('td', { class: 'r num muted' }, fmt.tokens(prev.tokens)),
      h('td', { class: ['r num', cur.tokens > prev.tokens * 1.25 && prev.tokens ? 'up' : ''] }, fmt.delta(cur.tokens, prev.tokens)), h('td', { class: 'r num' }, fmt.int(cur.calls)), h('td', { class: 'r num' }, fmt.usd(cur.cost)));
    const compare = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Comparação entre períodos'), src('observado')),
      h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Período'), h('th', { class: 'r' }, 'Tokens'), h('th', { class: 'r' }, 'Anterior'), h('th', { class: 'r' }, 'Variação'), h('th', { class: 'r' }, 'Chamadas'), h('th', { class: 'r', title: 'Estimado' }, 'Equiv. API'))),
        h('tbody', cmpRow('Hoje × ontem', c.today, c.yesterday), cmpRow('Semana × anterior', c.week, c.lastWeek), cmpRow('30 dias × anteriores', c.month, c.lastMonth))),
      h('p', { class: 'hint' }, 'Equivalente em API é estimado com o preço que o Claude Code informou nas suas execuções (ou a tabela de referência, se ainda não houver). Serve para comparar, não é cobrança. ',
        'O Claude Code apaga registros com mais de ~30 dias; o CLAUDIO guarda o que já leu, então os períodos anteriores ficam completos a partir de agora.'));

    // série diária completa (dias sem uso = 0)
    const map = new Map(ov.daily.map((d) => [d.day, d]));
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString('sv-SE');
      const r = map.get(key) || { input: 0, output: 0, cc: 0, cr: 0, calls: 0 };
      series.push({ ...r, label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), short: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), total: r.input + r.output + r.cc + r.cr });
    }
    const chart = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Tokens por dia'), src('observado'), h('span', { class: 'sp' }),
      h('div', { class: 'chart-legend' }, h('span', h('i', { class: 'sw b3' }), 'relido do cache'), h('span', h('i', { class: 'sw b1' }), 'entrada nova'), h('span', h('i', { class: 'sw b2' }), 'saída'))),
    ov.hasData ? dailyBars(series, { parts: (d) => [{ v: d.cr, cls: 'b3' }, { v: d.input + d.cc, cls: 'b1' }, { v: d.output, cls: 'b2' }] }) : empty({ title: 'Nenhum registro lido ainda', text: 'O CLAUDIO lê os registros locais do Claude Code (pasta .claude/projects). Use "Ler registros agora".' }));

    const byProject = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Por projeto'), src('observado')),
      ov.byProject.length ? hbars(ov.byProject, { value: (r) => r.tokens, label: (r) => r.name, sub: (r) => (r.registered ? '' : '(fora do CLAUDIO)') }) : h('p', { class: 'muted' }, 'Sem dados no período.'));
    const byModel = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Por modelo'), src('observado')),
      ov.byModel.length ? hbars(ov.byModel, { value: (r) => r.tokens, label: (r) => modelLabel(r.model), sub: (r) => `· ${fmt.usd(r.cost)}` }) : h('p', { class: 'muted' }, 'Sem dados no período.'));

    const sessions = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Sessões que mais consumiram'), src('observado')),
      ov.sessions.length ? h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Projeto'), h('th', 'Modelos'), h('th', { class: 'r' }, 'Tokens'), h('th', { class: 'r' }, 'Saída'), h('th', { class: 'r' }, 'Chamadas'), h('th', 'Quando'))),
        h('tbody', ov.sessions.map((s) => h('tr', h('td', h('b', s.project)), h('td', { class: 'small' }, String(s.models || '').split(',').map(modelLabel).join(', ')),
          h('td', { class: 'r num' }, fmt.tokens(s.tokens)), h('td', { class: 'r num' }, fmt.tokens(s.output)), h('td', { class: 'r num' }, fmt.int(s.calls)), h('td', { class: 'small muted' }, fmt.dt(s.first))))))
        : h('p', { class: 'muted' }, 'Sem sessões no período.'));

    const runs = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Tarefas do CLAUDIO que mais consumiram'), src('oficial')),
      ov.topRuns.length ? h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Pedido'), h('th', 'Projeto'), h('th', 'Modelo'), h('th', { class: 'r' }, 'Tokens'), h('th', { class: 'r', title: 'Calculado pelo Claude Code' }, 'Equiv.'))),
        h('tbody', ov.topRuns.map((r) => h('tr', h('td', { class: 'ellipsis', style: { maxWidth: '360px' }, title: r.prompt }, r.prompt.replace(/\s+/g, ' ')), h('td', r.project || '—'), h('td', modelLabel(r.model_used)),
          h('td', { class: 'r num' }, fmt.tokens(r.tokens)), h('td', { class: 'r num' }, fmt.usd(r.cost_usd))))))
        : h('p', { class: 'muted' }, 'Nenhuma tarefa do CLAUDIO no período.'));

    const cal = ov.calibration;
    const prices = Object.entries(ov.prices || {});
    const calib = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Calibração e referências')),
      h('dl', { class: 'kv' },
        h('dt', 'Limite da conta'), ov.window.account ? h('dd', `Lido da sua conta do Claude ${fmt.rel(ov.window.account.at)} `, src('oficial'), h('div', { class: 'hint' }, 'O mesmo número do painel de uso do Claude. Atualiza a cada 5 minutos e depois de cada tarefa.'))
          : h('dd', 'Percentual oficial ', src('indisponivel'), h('div', { class: 'hint' }, 'O Claude Code informa estado e horário de reinício da janela, não o quanto falta. Ligue "Ler o uso oficial da conta" em Configurações › Claude Code.')),
        h('dt', 'Calibração'), h('dd', cal ? [`${fmt.dt(cal.at)} · ${fmt.usd(cal.cost)} equiv. na janela = ${fmt.pct(cal.fraction)} do limite `, src('estimado')] : 'ainda não houve aviso de limite para calibrar'),
        h('dt', 'Preços aprendidos'), h('dd', prices.length ? prices.map(([m, p]) => h('div', { class: 'small' }, `${modelLabel(m)}: US$ ${p}/milhão de tokens de entrada `, src('oficial'))) : 'tabela de referência até a primeira execução')),
      cal ? btn('Descartar calibração', { size: 'sm', kind: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Descartar a calibração?', message: 'O percentual estimado some até o próximo aviso de limite do Claude Code.', confirmLabel: 'Descartar' })) { await call('usage:resetCalibration'); render(); } } }) : null,
      h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Alertas de consumo', { size: 'sm', icon: 'bell', onClick: () => go('config', { s: 'economia' }) })));

    mount(body, legend,
      h('div', { class: 'us-top' }, h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Uso da assinatura')), windowPanel(ov.window)), compare),
      chart,
      h('div', { class: 'us-2' }, byProject, byModel),
      sessions, runs, calib,
      h('p', { class: 'hint' }, ov.lastScan ? `Registros lidos ${fmt.rel(ov.lastScan.at)}. A leitura é incremental: só o que mudou desde a última vez.` : 'Lendo registros…'));
  }

  renderHead();
  await render();
  offs.push(on('usage', () => render()));
  return { cleanup: () => offs.forEach((f) => f()) };
}
