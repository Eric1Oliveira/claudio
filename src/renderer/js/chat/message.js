// Mensagens prontas da conversa. Números técnicos ficam em "Detalhes"; na frente vai só o que ajuda a decidir.
import { h, icon, btn, fmt } from '../ui.js';
import { call, go, remote } from '../store.js';
import { renderMarkdown } from '../markdown.js';
import { modelLabel } from '../widgets.js';

const TOOL_ICON = { lendo: 'file', editando: 'pencil', executando: 'terminal', pesquisando: 'search', skill: 'puzzle', subagente: 'layers', planejando: 'check', ferramenta: 'bolt' };

export function stepRow(s) {
  return h('li', { class: ['step', s.ok === false && 'fail', s.ok == null && 'pending'] }, icon(TOOL_ICON[s.phase] || 'bolt', 'i-sm'), h('span', { class: 'step-label' }, s.label),
    s.target ? h('code', { class: 'ellipsis', title: s.target }, s.target) : null, s.ok == null ? h('span', { class: 'spinner' }) : s.ok === false ? icon('x', 'i-sm') : null);
}
export function stepsSummary(tools) {
  const count = (ph, one, many) => { const n = tools.filter((t) => t.phase === ph).length; return n ? fmt.n(n, one, many) : null; };
  return [count('lendo', 'leitura', 'leituras'), count('pesquisando', 'busca', 'buscas'), count('editando', 'edição', 'edições'), count('executando', 'comando', 'comandos'), count('skill', 'skill', 'skills')]
    .filter(Boolean).join(' · ') || fmt.n(tools.length, 'etapa', 'etapas');
}
function steps(list) {
  const tools = list.filter((s) => s.kind === 'tool' || !s.kind);
  if (!tools.length) return null;
  const failed = tools.filter((t) => t.ok === false).length;
  const det = h('details', { class: 'steps' }, h('summary', icon('chevron-right', 'i-sm caret'), h('span', `O que foi feito: ${stepsSummary(tools)}`), failed ? h('span', { class: 'badge' }, `${failed} sem sucesso`) : null));
  // A lista só é montada se alguém abrir: conversas longas têm milhares de etapas.
  det.addEventListener('toggle', () => { if (det.open && !det.querySelector('ol')) det.append(h('ol', { class: 'steps-list' }, tools.map((t) => stepRow({ ...t, ok: t.ok !== false })))); });
  return det;
}

const head = (who, m, extra) => h('div', { class: 'msg-head' }, h('b', who), extra || null, h('span', { class: 'muted num' }, fmt.time(m.created_at)));

function userMessage(m) {
  const meta = m.meta || {}; const r = meta.route; const notes = meta.context && meta.context.notes ? meta.context.notes : [];
  const why = [r && r.reason, notes.length && `Notas do cérebro que foram junto: ${notes.map((n) => n.title).join(', ')}`, meta.resumed && 'Mesma sessão: o contexto anterior foi reaproveitado.'].filter(Boolean).join('\n');
  return h('article', { class: 'msg user' }, head('Você', m, r && r.model ? h('span', { class: 'msg-why', title: why }, modelLabel(r.model), notes.length ? ` · ${fmt.n(notes.length, 'nota', 'notas')}` : '', icon('info', 'i-sm')) : null),
    meta.answers && meta.answers.length ? h('dl', { class: 'qa selectable' }, meta.answers.map((a) => h('div', h('dt', a.title), h('dd', a.answer || h('span', { class: 'muted' }, 'O Claude decide'))))) : null,
    meta.answers ? (meta.note ? h('div', { class: 'msg-text selectable' }, meta.note) : null) : h('div', { class: 'msg-text selectable' }, m.content));
}

// O que deu errado, em português, com o botão que resolve.
const FAILURES = {
  login: { title: 'O Claude saiu da sua conta', actions: (a) => [btn('Ver como entrar', { kind: 'primary', onClick: () => go('config', { s: 'claude' }) }), btn('Tentar de novo', { onClick: () => a.retry() })] },
  limite: { title: 'Você chegou ao limite da assinatura', actions: (a) => [btn('Ver quando volta', { kind: 'primary', icon: 'clock', onClick: () => go('consumo') }), btn('Tentar de novo', { onClick: () => a.retry() })] },
  conversa_longa: { title: 'Esta conversa ficou longa demais', actions: (a) => [btn('Continuar em conversa nova', { kind: 'primary', icon: 'refresh', onClick: () => a.continueFresh() })] },
  modelo: { title: 'Este modelo não está disponível agora', actions: (a) => [btn('Deixar no automático', { kind: 'primary', icon: 'refresh', onClick: () => a.retry({ model: 'auto' }) })] },
  etapas: { title: 'A tarefa precisou de mais etapas', actions: (a) => [btn('Continuar de onde parou', { kind: 'primary', icon: 'play', onClick: () => a.resume() })] },
  servidor: { title: 'O serviço do Claude está instável', actions: (a) => [btn('Tentar de novo', { kind: 'primary', icon: 'refresh', onClick: () => a.retry() })] },
  conexao: { title: 'Não deu para falar com o Claude', actions: (a) => [btn('Tentar de novo', { kind: 'primary', icon: 'refresh', onClick: () => a.retry() })] },
  cobranca: { title: 'Parei para não gerar cobrança extra', actions: () => [btn('Abrir configurações', { onClick: () => go('config', { s: 'claude' }) })] },
  outro: { title: 'A tarefa parou com erro', actions: (a) => [btn('Tentar de novo', { kind: 'primary', icon: 'refresh', onClick: () => a.retry() }), btn('Tentar com modelo mais forte', { onClick: () => a.retry({ stronger: true }) })] },
};
function failure(meta, last, actions) {
  const f = FAILURES[meta.errorKind] || FAILURES.outro;
  return h('div', { class: 'card err' }, icon('alert'), h('div', { class: 'grow' }, h('b', f.title), meta.error ? h('p', { class: 'selectable' }, meta.error) : null, last ? h('div', { class: 'row-wrap' }, f.actions(actions)) : null));
}

export function pausedCard(actions) {
  return h('div', { class: 'card' }, icon('stop'), h('div', { class: 'grow' }, h('b', 'Tarefa pausada'), h('p', 'O que já foi feito está guardado. Continue quando quiser ou escreva uma mudança de rumo.'),
    h('div', { class: 'row-wrap' }, btn('Continuar de onde parou', { kind: 'primary', icon: 'play', onClick: () => actions.resume() }))));
}

function permission(meta, last, actions) {
  const denials = (meta.denials || []).filter((d) => d.rule); const skills = (meta.denials || []).filter((d) => !d.rule);
  if (!last) return h('p', { class: 'muted small' }, `Pediu autorização para: ${denials.map((d) => d.target || d.tool).join(', ') || skills.map((s) => s.target).join(', ')}`);
  const checks = denials.map((d) => ({ rule: d.rule, d, el: h('input', { type: 'checkbox', checked: true }) }));
  const chosen = () => checks.filter((c) => c.el.checked).map((c) => c.rule);
  return h('div', { class: 'card warn' }, icon('lock'), h('div', { class: 'grow' }, h('b', 'O Claude precisa da sua autorização'),
    denials.length ? h('div', { class: 'perm-list' }, checks.map(({ d, el }) => h('label', { class: 'perm-item' }, el, h('span', { class: 'badge' }, d.tool), h('code', { class: 'ellipsis', title: d.target }, d.target || d.rule)))) : null,
    skills.length ? h('p', `Skill bloqueada nesta tarefa: ${skills.map((b) => b.target).join(', ')}. Para liberar, abra Ajustes › Skills abaixo e peça de novo.`) : null,
    denials.length ? h('div', { class: 'row-wrap' }, btn('Permitir e continuar', { kind: 'primary', icon: 'play', onClick: () => actions.authorize(chosen(), false) }), btn('Permitir sempre neste projeto', { onClick: () => actions.authorize(chosen(), true) })) : null));
}

// A conversa livre virou trabalho de projeto: um clique cria a pasta (ou abre o projeto) e continua lá.
function handoffCard(hd, m, actions) {
  if (hd.done) {
    return h('div', { class: 'card' }, icon('folder'), h('div', { class: 'grow' }, h('b', `Continua no projeto ${hd.done.name}`),
      h('div', { class: 'row-wrap' }, btn('Abrir a conversa no projeto', { icon: 'chevron-right', onClick: () => go('chat', { c: hd.done.conversationId }) }))));
  }
  const isNew = hd.action === 'novo';
  const busy = (fn) => async (e) => { const b = e.currentTarget; b.disabled = true; try { await fn(); } finally { b.disabled = false; } };
  return h('div', { class: 'card brass' }, icon(isNew ? 'plus' : 'folder'), h('div', { class: 'grow' },
    h('b', isNew ? `Criar o projeto "${hd.name}"` : `Continuar no projeto ${hd.name}`),
    hd.summary ? h('p', hd.summary) : null,
    isNew ? h('p', { class: 'mono small selectable', title: 'Pasta do projeto' }, hd.path) : null,
    h('p', { class: 'muted small' }, 'O resumo desta conversa vai junto e o Claude segue de onde parou.'),
    h('div', { class: 'row-wrap' },
      btn(isNew ? 'Criar e continuar lá' : 'Continuar lá', { kind: 'primary', icon: 'play', onClick: busy(() => actions.handoff({ messageId: m.id })) }),
      isNew && !remote ? btn('Escolher outra pasta', { icon: 'folder', onClick: busy(() => actions.handoff({ messageId: m.id, choose: true })) }) : null)));
}

function suggested(list) {
  return h('div', { class: 'suggested' }, h('div', { class: 'row small' }, icon('brain', 'i-sm'), h('b', 'Guardar no cérebro do projeto?'), h('span', { class: 'muted' }, 'O Claude passa a lembrar disto nas próximas conversas.')),
    list.map((s) => {
      const row = h('div', { class: 'sugg-item' }, h('span', { class: 'grow' }, s.title),
        btn('Guardar', { size: 'sm', onClick: async () => { await call('brain:update', { memoryId: s.id, patch: { status: 'ativa' } }); row.replaceChildren(icon('check', 'i-sm'), h('span', { class: 'muted small' }, `Guardado: ${s.title}`)); } }),
        btn('Descartar', { size: 'sm', kind: 'ghost', onClick: async () => { await call('brain:remove', { memoryId: s.id }); row.remove(); } }));
      return row;
    }));
}

function details(meta) {
  const u = meta.usage; if (!u) return null;
  const total = u.input + u.cacheCreate + u.cacheRead; const reused = total ? u.cacheRead / total : 0;
  return h('details', { class: 'msg-more' },
    h('summary', [meta.durationMs ? fmt.dur(meta.durationMs) : null, reused >= 0.05 ? h('span', { class: 'good', title: 'Parte do contexto que já estava pronta e custou 10% do normal.' }, `${fmt.pct(reused)} reaproveitado`) : null, h('span', { class: 'more' }, 'Detalhes')].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))),
    h('dl', { class: 'num' }, [['Modelo', modelLabel(meta.model)], ['Enviado', `${fmt.tokens(total)} tokens`], ['Reaproveitado do cache', `${fmt.tokens(u.cacheRead)} tokens`], ['Escrito', `${fmt.tokens(u.output)} tokens`],
      meta.costUsd != null && ['Equivalente em API', `${fmt.usd(meta.costUsd)} (a assinatura não cobra por token)`]].filter(Boolean).map(([k, v]) => h('div', h('dt', k), h('dd', v)))),
    meta.waste ? h('button', { class: 'linkish', onclick: () => go('economia') }, `Dá para gastar menos: ver ${fmt.n(meta.waste, 'sugestão', 'sugestões')}`) : null);
}

export function renderMessage(m, { last, actions, onLink }) {
  const meta = m.meta || {};
  if (m.role === 'user') return userMessage(m);
  if (m.role === 'system') return h('div', { class: 'msg system' }, icon(/^Autoriza/.test(m.content) ? 'shield' : 'play', 'i-sm'), h('span', { class: 'ellipsis' }, m.content), h('span', { class: 'muted num' }, fmt.time(m.created_at)));
  if (m.role === 'local') {
    return h('article', { class: 'msg local' }, head('CLAUDIO', m, meta.restarted ? null : h('span', { class: 'badge ok', title: 'Feito neste computador, sem usar a assinatura' }, 'sem IA')), renderMarkdown(m.content, { onLink }));
  }
  const files = meta.filesEdited || []; const asked = meta.questions ? meta.questions.length : 0;
  return h('article', { class: 'msg assistant' }, head('Claude', m), steps(meta.steps || []),
    m.content ? renderMarkdown(m.content, { onLink }) : null,
    asked && (last || !m.content) ? h('p', { class: 'muted small' }, last ? `${fmt.n(asked, 'pergunta', 'perguntas')} para você, logo abaixo.` : `Fez ${fmt.n(asked, 'pergunta', 'perguntas')} antes de construir.`) : null,
    meta.handoff ? handoffCard(meta.handoff, m, actions) : null,
    meta.status === 'waiting_permission' ? permission(meta, last, actions) : null,
    meta.status === 'error' ? failure(meta, last, actions) : null,
    meta.status === 'cancelled' ? (last ? pausedCard(actions) : h('p', { class: 'muted small' }, 'Pausada por você.')) : null,
    files.length ? h('div', { class: 'msg-files' }, icon('pencil', 'i-sm'), h('span', { class: 'muted' }, 'Arquivos alterados'), files.slice(0, 6).map((f) => h('code', f)), files.length > 6 ? h('span', { class: 'muted', title: files.slice(6).join('\n') }, `mais ${files.length - 6}`) : null) : null,
    meta.suggested && meta.suggested.length ? suggested(meta.suggested) : null,
    details(meta));
}
