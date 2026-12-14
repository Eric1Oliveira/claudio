// Peças compartilhadas entre telas: medidor da janela de uso, rótulos de fase e de modelo.
import { h, fmt, src, icon } from './ui.js';

export const STATUS_LABEL = { allowed: 'Permitido', allowed_warning: 'Perto do limite', rejected: 'Limite atingido' };
const LIMIT_TYPE = { five_hour: 'Janela de 5 h', seven_day: 'Limite semanal', seven_day_opus: 'Limite semanal (Opus)', seven_day_sonnet: 'Limite semanal (Sonnet)' };

const levelOf = (pct) => (pct >= 0.9 ? 'err' : pct >= 0.7 ? 'warn' : 'ok');

export function windowSummary(win) {
  const o = win && win.official;
  const rl = win && win.officialCurrent ? o : null;
  const acct = win && win.account;
  const sess = acct && acct.session;
  const est = win && win.estimate;
  const pct = est ? Math.max(0, Math.min(1, est.percent)) : null;
  const key = rl ? rl.status : sess ? (sess.pct >= 1 ? 'rejected' : sess.pct >= 0.9 ? 'allowed_warning' : 'allowed') : null;
  const current = !!(rl || sess);
  const type = sess ? LIMIT_TYPE.five_hour : (o && LIMIT_TYPE[o.type]) || LIMIT_TYPE.five_hour;
  const level = !current ? 'none' : key === 'rejected' ? 'err' : key === 'allowed_warning' ? 'warn' : pct != null ? levelOf(pct) : 'ok';
  const week = acct && acct.week ? { ...acct.week, pct: Math.max(0, Math.min(1, acct.week.pct)), level: levelOf(acct.week.pct) } : null;
  return { type, status: key ? STATUS_LABEL[key] || key : null, current, resetsAt: sess ? sess.resetsAt : rl ? rl.resetsAt : null, pct, est, level,
    observed: win ? win.observed : null, week, accountError: win ? win.accountError : null };
}

export function gauge(pct, level, { big = false } = {}) {
  const unknown = pct == null;
  const fill = h('div', { class: ['gauge-fill', level === 'err' ? 'err' : level === 'warn' ? 'warn' : ''], style: { width: unknown ? '100%' : `${Math.max(2, pct * 100)}%` } });
  return h('div', { class: ['gauge', big && 'big', unknown && 'unknown'], role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': unknown ? null : String(Math.round(pct * 100)), 'aria-label': 'Uso da janela' }, fill);
}

// Bloco completo do medidor (Consumo).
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
  if (s.week) {
    rows.push(h('div', { class: 'wp-week' }, h('div', { class: 'wp-week-head' }, h('span', 'Limite semanal'), h('b', fmt.pct(s.week.pct))),
      gauge(s.week.pct, s.week.level), s.week.resetsAt ? h('div', { class: 'wp-facts' }, h('span', icon('clock', 'i-sm'), ` Reinicia ${fmt.dt(s.week.resetsAt)} (${fmt.rel(s.week.resetsAt)})`)) : null));
  }
  if (s.pct == null) {
    rows.push(h('p', { class: 'hint wp-note' }, s.accountError === 'login' ? 'Não deu para ler o uso oficial da conta: o login do Claude neste PC expirou. Ele renova sozinho na próxima tarefa ou ao abrir o Claude. '
      : s.accountError ? 'Não deu para ler o uso oficial da conta agora (sem conexão ou serviço fora do ar). Tenta de novo em 5 minutos. '
        : 'O Claude Code informa se a janela está liberada e quando reinicia, mas não o percentual usado. Ligue "Ler o uso oficial da conta" em Configurações › Claude Code para ver o mesmo número do painel do Claude.'));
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
  perguntando: { label: 'Preparando perguntas', tone: 'brass' },
  finalizando: { label: 'Finalizando', tone: 'ok' },
  aguardando: { label: 'Aguardando autorização', tone: 'warn' },
};

// Situação de uma conversa, com as mesmas palavras em todas as telas.
export const CONV_STATUS = {
  running: { label: 'Trabalhando', cls: 'brass' }, waiting_answer: { label: 'Quer sua resposta', cls: 'solid' }, waiting_permission: { label: 'Pede autorização', cls: 'warn' },
  error: { label: 'Parou com erro', cls: 'err' }, cancelled: { label: 'Pausada', cls: '' }, success: { label: 'Concluída', cls: 'ok' },
};
export function convStatus(conv, { running = false, quiet = false } = {}) {
  const key = running ? 'running' : (conv.last_status || conv.last_conversation_status);
  const s = CONV_STATUS[key];
  if (!s || (quiet && key === 'success')) return null;
  return h('span', { class: `badge ${s.cls}` }, key === 'running' ? h('span', { class: 'dot live' }) : null, s.label);
}

export function modelLabel(id) {
  if (!id) return '—';
  const fam = (/haiku|sonnet|opus|fable/.exec(id) || [])[0];
  if (!fam) return id;
  const v = new RegExp(`${fam}-(\\d+)(?:-(\\d{1,2}))?(?!\\d)`).exec(id);
  const name = fam[0].toUpperCase() + fam.slice(1);
  return v ? `${name} ${v[1]}${v[2] ? '.' + v[2] : ''}` : name;
}

export const EFFORT_LABEL = { low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo', auto: 'automático' };
