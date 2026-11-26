import { h, icon, btn, fmt, mount, seg, src, eyebrow, empty } from '../ui.js';
import { call, go, on } from '../store.js';
import { hbars } from '../charts.js';

export default async function economy(root) {
  let days = 30;
  const head = h('header', { class: 'view-head' });
  const body = h('div', { class: 'view-body' });
  root.append(head, body);
  const offs = [];

  function renderHead() {
    mount(head, h('div', h('h1', { class: 'view-title' }, 'Economia inteligente'), h('p', { class: 'view-sub' }, 'Onde o contexto foi desperdiçado e quanto o CLAUDIO evitou. Toda economia mostra a base: medido em execuções reais ou estimado com a suposição declarada.')),
      h('div', { class: 'view-actions' }, seg([{ value: 7, label: '7 dias' }, { value: 30, label: '30 dias' }, { value: 90, label: '90 dias' }], days, (v) => { days = v; render(); })));
  }

  async function render() {
    const { summary: s, recommendations, history } = await call('economy:summary', { days });
    const totalWaste = s.waste.reduce((n, w) => n + (w.tokens || 0), 0);
    const indicator = h('div', { class: 'eco-indicator' },
      h('div', { class: 'eco-cell' }, h('div', { class: 'eyebrow plain' }, 'Consumo observado'), h('div', { class: 'readout' }, h('span', { class: 'readout-num' }, fmt.tokens(s.observed.tokens)), h('span', { class: 'readout-unit' }, 'tokens')),
        h('div', { class: 'small muted' }, `${fmt.usd(s.observed.cost)} equiv. `, src('observado'))),
      h('div', { class: 'eco-cell' }, h('div', { class: 'eyebrow plain' }, 'Evitado pelo CLAUDIO'), h('div', { class: 'readout' }, h('span', { class: 'readout-num' }, fmt.usd(s.savedCost)), h('span', { class: 'readout-unit' }, 'equiv.')),
        h('div', { class: 'small muted' }, 'soma das economias registradas ', src('estimado'))),
      h('div', { class: 'eco-cell' }, h('div', { class: 'eyebrow plain' }, 'Percentual estimado'), h('div', { class: 'readout' }, h('span', { class: ['readout-num', !s.enough && 'muted'] }, s.enough ? fmt.pct(s.percent, 1) : '—')),
        h('div', { class: 'small muted' }, s.enough ? 'evitado ÷ (observado + evitado)' : 'dados insuficientes para afirmar')),
      h('div', { class: 'eco-cell' }, h('div', { class: 'eyebrow plain' }, 'Desperdício detectado'), h('div', { class: 'readout' }, h('span', { class: 'readout-num' }, fmt.tokens(totalWaste)), h('span', { class: 'readout-unit' }, 'tokens')),
        h('div', { class: 'small muted' }, `${s.waste.reduce((n, w) => n + w.n, 0)} ocorrência(s) `, src('estimado'))));

    const wastePanel = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Principais fontes de desperdício')),
      s.waste.length ? hbars(s.waste, { value: (r) => r.tokens || 0.0001, label: (r) => r.label, sub: (r) => `· ${r.n}×`, format: (v) => (v < 1 ? '—' : `~${fmt.tokens(v)}`) })
        : h('p', { class: 'muted' }, 'Nada detectado no período. O CLAUDIO observa leituras e buscas repetidas, verificações sem alteração no meio, acesso fora do projeto, contexto inicial grande e conversas longas.'));
    const savePanel = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Economias por tipo')),
      s.savings.filter((x) => x.kind !== 'cache').length ? hbars(s.savings.filter((x) => x.kind !== 'cache'), { value: (r) => r.cost || 0, label: (r) => r.label, sub: (r) => `· ${r.n}× · ${r.basis}`, format: (v) => fmt.usd(v) })
        : h('p', { class: 'muted' }, 'Ainda nenhuma. Ela aparece quando o seletor usa um modelo mais barato que o de referência, quando uma tarefa roda sem a lista de skills, quando notas do cérebro não são reenviadas ou quando algo é resolvido sem IA.'),
      s.cacheSaved > 0 ? h('div', { class: 'note', style: { marginTop: '12px' } }, icon('bolt'), h('div', `Cache do Claude Code: ${fmt.usd(s.cacheSaved)} equiv. a menos por reler contexto do cache `, src('medido'), '. É mérito do Claude Code; não entra no total do CLAUDIO.')) : null);

    const recs = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Recomendações')),
      recommendations.length ? h('div', { class: 'recs' }, recommendations.map((r) => h('div', { class: 'rec' }, icon('leaf'), h('div', h('b', r.title), h('div', { class: 'hint' }, r.detail)))))
        : h('p', { class: 'muted' }, 'Sem recomendações por enquanto.'),
      h('div', { class: 'row-wrap', style: { marginTop: '12px' } }, btn('Ajustar economia', { size: 'sm', icon: 'gear', onClick: () => go('config', { s: 'economia' }) }), btn('Skills e pacotes', { size: 'sm', icon: 'puzzle', onClick: () => go('skills', { t: 'pacotes' }) })));

    const hist = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title' }, 'Histórico')),
      history.length ? h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Quando'), h('th', 'Tipo'), h('th', 'Detalhe'), h('th', 'Projeto'), h('th', { class: 'r' }, 'Tokens'), h('th', { class: 'r' }, 'Equiv.'), h('th', 'Base'))),
        h('tbody', history.map((e) => h('tr', { class: e.type === 'waste' ? 'waste' : null },
          h('td', { class: 'small muted nowrap' }, fmt.dt(e.created_at)),
          h('td', h('span', { class: ['badge', e.type === 'waste' ? 'warn' : 'ok'] }, e.type === 'waste' ? 'desperdício' : 'economia'), ' ', e.label),
          h('td', { class: 'small', style: { maxWidth: '420px' } }, e.detail),
          h('td', { class: 'small' }, e.project_name || '—'),
          h('td', { class: 'r num' }, e.tokens ? fmt.tokens(e.tokens) : '—'),
          h('td', { class: 'r num' }, e.cost ? fmt.usd(e.cost) : '—'),
          h('td', src(e.basis === 'medido' ? 'medido' : 'estimado'))))))
        : empty({ title: 'Sem eventos ainda', text: 'O histórico se forma com as tarefas feitas pelo CLAUDIO.' }));

    mount(body, indicator, h('div', { class: 'us-2' }, wastePanel, savePanel), recs, hist,
      h('p', { class: 'hint' }, 'Como é calculado: leituras/buscas repetidas e verificações sem alteração no meio são contadas pelo tamanho do resultado (≈4 caracteres por token). Modelo mais econômico compara o custo real informado pelo Claude Code com o preço de referência do modelo base (Configurações › Economia). Sessão sem skills compara o contexto inicial medido contra a mediana das sessões com todas as skills.'));
  }

  renderHead();
  await render();
  offs.push(on('usage', () => render()));
  return { cleanup: () => offs.forEach((f) => f()) };
}
