import { h, icon, btn, fmt, mount, field, input, select, checkRow, eyebrow, debounce, src } from '../ui.js';
import { state, call, setSetting, activeProject } from '../store.js';
import { modelLabel, EFFORT_LABEL } from '../widgets.js';

const LEVELS = [
  ['simples', 'Simples', 'Perguntas, explicações, leituras e ajustes pequenos de texto ou estilo.'],
  ['comum', 'Comum', 'Implementar, corrigir defeitos, criar componentes e telas.'],
  ['complexo', 'Complexo', 'Arquitetura, refatorações amplas, segurança, desempenho, pedidos longos.'],
];
const SOURCE = { auto: 'automático', manual: 'manual', regra: 'regra do projeto', projeto: 'padrão do projeto', perfil: 'perfil', padrao: 'padrão geral', cache: 'mantido pelo cache' };

export default async function models(root) {
  const head = h('header', { class: 'view-head' });
  const body = h('div', { class: 'view-body' });
  root.append(head, body);
  mount(head, h('div', h('h1', { class: 'view-title' }, 'Modelos'), h('p', { class: 'view-sub' }, 'O seletor escolhe por regras locais, sem gastar tokens, o modelo mais econômico que dá conta do pedido. Só sobe de nível quando precisa.')));

  const modelOpts = state.lists.models.map((m) => ({ value: m.alias, label: m.label }));
  const effortOpts = state.lists.efforts.map((e) => ({ value: e, label: EFFORT_LABEL[e] }));

  async function render() {
    const info = await call('models:info');
    const s = state.settings;
    const map = s['models.map'];
    const setMap = async (level, key, value) => { const next = { ...map, [level]: { ...map[level], [key]: value } }; await setSetting('models.map', next); render(); };

    const testIn = input('', { placeholder: 'Escreva um pedido de exemplo para ver o que o seletor escolheria' });
    const testOut = h('div', { class: 'test-out' });
    const runTest = debounce(async () => {
      const v = testIn.value.trim();
      if (!v) { mount(testOut); return; }
      const p = activeProject();
      const r = await call('models:test', { prompt: v, projectId: p ? p.id : null });
      mount(testOut, h('div', { class: 'test-result' }, h('span', { class: 'readout-num sm' }, modelLabel(r.model)), h('span', { class: 'badge' }, `esforço ${EFFORT_LABEL[r.effort]}`), r.level ? h('span', { class: 'badge brass' }, r.level) : null, h('span', { class: 'muted small' }, SOURCE[r.source] || r.source)),
        h('p', { class: 'hint' }, r.reason));
    }, 250);
    testIn.addEventListener('input', runTest);

    const statusByAlias = Object.fromEntries(info.status.map((x) => [x.alias, x]));
    mount(body,
      h('section', { class: 'section' }, eyebrow('Seleção automática'),
        h('div', { class: 'levels' }, LEVELS.map(([key, label, desc]) => h('div', { class: 'level' },
          h('div', { class: 'level-name' }, h('b', label), h('span', { class: 'hint' }, desc)),
          select(modelOpts, map[key].model, (v) => setMap(key, 'model', v), { 'aria-label': `Modelo para tarefas ${label}` }),
          select(effortOpts, map[key].effort, (v) => setMap(key, 'effort', v), { 'aria-label': `Esforço para tarefas ${label}` })))),
        h('div', { class: 'panel', style: { marginTop: '14px', padding: '4px 16px' } },
          checkRow('Subir um nível depois de uma falha', 'Se a última tarefa da conversa terminou com erro, a próxima usa o nível acima. Nunca troca sozinho para um modelo que sua conta recusou.', s['models.escalate'], (v) => setSetting('models.escalate', v)))),

      h('section', { class: 'section' }, eyebrow('Padrões gerais'),
        h('div', { class: 'grid-2' },
          field('Modelo padrão', select([{ value: 'auto', label: 'Automático (recomendado)' }, ...modelOpts], s['models.defaultModel'], (v) => setSetting('models.defaultModel', v)), 'Projetos e perfis podem definir o seu. Na tarefa, a escolha manual vence tudo.'),
          field('Esforço padrão', select([{ value: 'auto', label: 'Automático (pelo modelo)' }, ...effortOpts], s['models.defaultEffort'], (v) => setSetting('models.defaultEffort', v)), 'Esforço maior faz o modelo pensar mais e gastar mais tokens de saída.'))),

      h('section', { class: 'section' }, eyebrow('Testar o seletor'), testIn, testOut),

      h('section', { class: 'section' }, eyebrow('Modelos no Claude Code'),
        h('p', { class: 'hint', style: { marginTop: 0 } }, 'O CLAUDIO só usa os apelidos oficiais. O Claude Code decide para qual versão cada um aponta e se sua conta tem acesso; a versão real aparece aqui depois do primeiro uso.'),
        h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Apelido'), h('th', 'Versão usada'), h('th', 'Último uso bem-sucedido'), h('th', 'Situação'))),
          h('tbody', state.lists.models.map((m) => {
            const st = statusByAlias[m.alias];
            const bad = st && st.last_error_at && (!st.last_ok_at || st.last_error_at > st.last_ok_at);
            return h('tr', h('td', h('b', m.label), h('div', { class: 'muted small' }, m.note)), h('td', { class: 'mono' }, st && st.resolved ? st.resolved : '—'),
              h('td', st && st.last_ok_at ? fmt.dt(st.last_ok_at) : '—'),
              h('td', bad ? h('span', { class: 'badge err', title: st.last_error }, 'recusado pela conta') : st && st.resolved ? [h('span', { class: 'badge ok' }, 'disponível'), ' ', src('oficial')] : h('span', { class: 'badge' }, 'ainda não usado')));
          })))),

      h('section', { class: 'section' }, eyebrow('Resultados por modelo'),
        info.stats.length ? h('table', { class: 'table' }, h('thead', h('tr', h('th', 'Modelo'), h('th', { class: 'r' }, 'Tarefas'), h('th', { class: 'r' }, 'Sucesso'), h('th', { class: 'r' }, 'Saída média'), h('th', { class: 'r' }, 'Tempo médio'), h('th', { class: 'r' }, 'Equiv. médio'))),
          h('tbody', info.stats.map((r) => h('tr', h('td', modelLabel(r.model_used), h('div', { class: 'mono tiny muted' }, r.model_used)), h('td', { class: 'r num' }, fmt.int(r.runs)),
            h('td', { class: 'r num' }, fmt.pct((r.ok || 0) / r.runs)), h('td', { class: 'r num' }, fmt.tokens(r.avg_out)), h('td', { class: 'r num' }, fmt.dur(r.avg_ms)), h('td', { class: 'r num' }, r.avg_cost != null ? fmt.usd(r.avg_cost) : '—')))))
          : h('p', { class: 'muted' }, 'Sem tarefas ainda.')),

      h('section', { class: 'section' }, eyebrow('Decisões recentes'),
        info.recent.length ? h('div', { class: 'decisions' }, info.recent.map((r) => h('div', { class: 'decision' },
          h('div', { class: 'row' }, h('b', { class: 'grow ellipsis' }, r.prompt.replace(/\s+/g, ' ')), h('span', { class: 'muted small num' }, fmt.dt(r.started_at))),
          h('div', { class: 'row small' }, h('span', { class: 'badge brass' }, modelLabel(r.model_used || r.model_requested)), r.level ? h('span', { class: 'badge' }, r.level) : null, h('span', { class: 'badge' }, SOURCE[r.route_source] || r.route_source || '—'),
            r.status === 'error' ? h('span', { class: 'badge err' }, 'erro') : null, r.project ? h('span', { class: 'muted' }, r.project) : null),
          h('div', { class: 'hint' }, r.route_reason))))
          : h('p', { class: 'muted' }, 'As decisões do seletor aparecem aqui, com o motivo de cada escolha.')));
  }
  await render();
}
