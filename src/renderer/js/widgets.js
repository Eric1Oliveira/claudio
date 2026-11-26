// Peças compartilhadas entre telas: medidor da janela de uso, rótulos de fase e de modelo.
import { h, fmt, src, icon } from './ui.js';

export const STATUS_LABEL = { allowed: 'Permitido', allowed_warning: 'Perto do limite', rejected: 'Limite atingido' };
const LIMIT_TYPE = { five_hour: 'Janela de 5 h', seven_day: 'Limite semanal', seven_day_opus: 'Limite semanal (Opus)', seven_day_sonnet: 'Limite semanal (Sonnet)' };

export function windowSummary(win) {
  const o = win && win.official;
  const current = win && win.officialCurrent;
  const type = (o && LIMIT_TYPE[o.type]) || 'Janela de 5 h';
  const status = o && current ? STATUS_LABEL[o.status] || o.status : null;
  const est = win && win.estimate;
  const pct = est ? Math.max(0, Math.min(1, est.percent)) : null;
  const level = !o || !current ? 'none' : o.status === 'rejected' ? 'err' : o.status === 'allowed_warning' ? 'warn' : pct != null && pct >= 0.9 ? 'err' : pct != null && pct >= 0.7 ? 'warn' : 'ok';
  return { type, status, current, resetsAt: o && current ? o.resetsAt : null, pct, est, level, observed: win ? win.observed : null };
}

export function gauge(pct, level, { big = false } = {}) {
  const unknown = pct == null;
  const fill = h('div', { class: ['gauge-fill', level === 'err' ? 'err' : level === 'warn' ? 'warn' : ''], style: { width: unknown ? '100%' : `${Math.max(2, pct * 100)}%` } });
  return h('div', { class: ['gauge', big && 'big', unknown && 'unknown'], role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': unknown ? null : String(Math.round(pct * 100)), 'aria-label': 'Uso da janela' }, fill);
}

// Bloco completo do medidor (Visão geral e Consumo).
export function windowPanel(win) {
  const s = windowSummary(win);
  const rows = [];
  rows.push(h('div', { class: 'wp-head' },
    h('div', h('div', { class: 'wp-type' }, s.type), h('div', { class: 'wp-status' }, s.status || 'Sem dado oficial recente', ' ', s.status ? src('oficial') : src('indisponivel'))),
    h('div', { class: 'wp-num' }, s.pct != null ? h('span', fmt.pct(s.pct)) : h('span', { class: 'muted' }, '—'), s.pct != null ? h('small', s.est.basis === 'oficial' ? ' informado' : ' estimado') : null)));
  rows.push(gauge(s.pct, s.level, { big: true }));
  const facts = [];
  if (s.resetsAt) facts.push(h('span', icon('clock', 'i-sm'), ` Reinicia às ${fmt.time(s.resetsAt)} (${fmt.rel(s.resetsAt)})`));
  if (s.observed) facts.push(h('span', `${fmt.tokens(s.observed.tokens)} tokens nesta janela `, src('observado')));
  rows.push(h('div', { class: 'wp-facts' }, facts));
  if (s.pct == null) {
    rows.push(h('p', { class: 'hint wp-note' }, 'O Claude Code informa se a janela está liberada e quando reinicia, mas não o percentual usado. ',
      'O CLAUDIO só mostra um percentual depois de calibrar: quando o Claude Code avisar que o limite está perto ou foi atingido, o consumo daquela janela vira a referência.'));
  } else if (s.est && s.est.basis === 'estimado') {
    rows.push(h('p', { class: 'hint wp-note' }, `Percentual estimado pela calibração de ${fmt.dt(s.est.calibratedAt)}. Não é o número oficial da sua conta.`));
  }
  return h('div', { class: 'window-panel' }, rows);
}

export const PHASE = {
  iniciando: { label: 'Iniciando', tone: 'brass' },
  pensando: { label: 'Pensando', tone: 'brass' },
  escrevendo: { label: 'Escrevendo', tone: 'brass' },
  lendo: { label: 'Lendo', tone: 'info' },
  editando: { label: 'Editando', tone: 'ok' },
  executando: { label: 'Executando comando', tone: 'warn' },
  pesquisando: { label: 'Pesquisando', tone: 'info' },
  skill: { label: 'Carregando skill', tone: 'brass' },
  subagente: { label: 'Subagente', tone: 'brass' },
  planejando: { label: 'Organizando etapas', tone: 'brass' },
  ferramenta: { label: 'Usando ferramenta', tone: 'brass' },
  finalizando: { label: 'Finalizando', tone: 'ok' },
  aguardando: { label: 'Aguardando autorização', tone: 'warn' },
};

export function modelLabel(id) {
  if (!id) return '—';
  const fam = (/haiku|sonnet|opus|fable/.exec(id) || [])[0];
  if (!fam) return id;
  const v = new RegExp(`${fam}-(\\d+)(?:-(\\d{1,2}))?(?!\\d)`).exec(id);
  const name = fam[0].toUpperCase() + fam.slice(1);
  return v ? `${name} ${v[1]}${v[2] ? '.' + v[2] : ''}` : name;
}

export const EFFORT_LABEL = { low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo', auto: 'automático' };
