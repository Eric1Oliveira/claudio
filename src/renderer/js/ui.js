// Componentes de interface sem framework. Nada de innerHTML com dados: tudo via DOM.

export function h(tag, attrs, ...children) {
  const el = tag === 'svg' || tag === 'use' || tag === 'path' || tag === 'rect' || tag === 'circle' || tag === 'g' || tag === 'line' || tag === 'text' || tag === 'ellipse' || tag === 'polyline'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  if (attrs != null && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (['value', 'checked', 'disabled', 'selected', 'hidden', 'readOnly', 'tabIndex'].includes(k) && !(el instanceof SVGElement)) el[k] = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function mount(el, ...children) { el.replaceChildren(); append(el, children); return el; }

export function icon(name, cls = '') {
  const svg = h('svg', { class: `i ${cls}`, 'aria-hidden': 'true' });
  const use = h('use'); use.setAttribute('href', `#i-${name}`); svg.append(use);
  return svg;
}

export function btn(label, { kind = '', icon: ic, onClick, title, size = '', disabled, type = 'button', attrs = {} } = {}) {
  const cls = ['btn', kind && `btn-${kind}`, size && `btn-${size}`, !label && 'btn-icon'];
  return h('button', { class: cls, type, title: title || (label ? null : ''), 'aria-label': !label ? title : null, disabled, onclick: onClick, ...attrs }, ic ? icon(ic) : null, label || null);
}

// ---------- formatação ----------
const nf = new Intl.NumberFormat('pt-BR');
export const fmt = {
  int: (n) => nf.format(Math.round(Number(n) || 0)),
  n: (n, one, many) => `${nf.format(n)} ${n === 1 ? one : many}`,
  tokens(n) {
    n = Number(n) || 0;
    if (n >= 1e9) return (n / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' bi';
    if (n >= 1e6) return (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
    if (n >= 1e4) return (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil';
    if (n >= 1e3) return (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
    return nf.format(n);
  },
  usd(v) { v = Number(v) || 0; return 'US$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: v < 1 ? 3 : 2, maximumFractionDigits: v < 1 ? 3 : 2 }); },
  pct(x, d = 0) { return x == null ? '—' : (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: d }) + '%'; },
  date(iso) { return iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'; },
  dt(iso) { return iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'; },
  time(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—'; },
  rel(iso) {
    if (!iso) return '—';
    const diff = Date.now() - Date.parse(iso); const abs = Math.abs(diff); const fut = diff < 0;
    const m = Math.round(abs / 60000);
    if (m < 1) return fut ? 'em instantes' : 'agora';
    if (m < 60) return fut ? `em ${m} min` : `há ${m} min`;
    const hh = Math.round(m / 60);
    if (hh < 24) return fut ? `em ${hh} h` : `há ${hh} h`;
    const d = Math.round(hh / 24);
    if (d < 30) return fut ? `em ${d} d` : `há ${d} d`;
    return fmt.date(iso);
  },
  dur(ms) { if (ms == null) return '—'; const s = Math.round(ms / 1000); if (s < 60) return `${s}s`; const m = Math.floor(s / 60); return `${m}min ${s % 60}s`; },
  delta(cur, prev) { if (!prev) return cur ? 'novo' : '—'; const d = (cur - prev) / prev; return (d > 0 ? '+' : '') + (d * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + '%'; },
};

// ---------- controles ----------
export function field(label, control, hint) {
  const id = control.id || `f${Math.random().toString(36).slice(2, 8)}`;
  control.id = id;
  return h('div', { class: 'field' }, label ? h('label', { for: id }, label) : null, control, hint ? h('div', { class: 'hint' }, hint) : null);
}
export function input(value, { placeholder, onInput, onChange, type = 'text', cls = '', attrs = {} } = {}) {
  return h('input', { class: `input ${cls}`, type, value: value ?? '', placeholder, oninput: onInput && ((e) => onInput(e.target.value, e)), onchange: onChange && ((e) => onChange(e.target.value, e)), ...attrs });
}
export function textarea(value, { placeholder, onInput, rows = 4, attrs = {} } = {}) {
  return h('textarea', { class: 'textarea', rows, placeholder, oninput: onInput && ((e) => onInput(e.target.value, e)), ...attrs }, value ?? '');
}
export function select(options, value, onChange, attrs = {}) {
  const el = h('select', { class: 'select', onchange: (e) => onChange && onChange(e.target.value), ...attrs },
    options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)));
  return el;
}
export function toggle(checked, onChange, attrs = {}) {
  return h('input', { type: 'checkbox', role: 'switch', class: 'switch', checked: !!checked, onchange: (e) => onChange && onChange(e.target.checked), ...attrs });
}
export function checkRow(title, desc, checked, onChange) {
  const sw = toggle(checked, onChange);
  return h('label', { class: 'check-row' }, h('div', { class: 'grow' }, h('b', title), desc ? h('div', { class: 'hint' }, desc) : null), sw);
}
export function seg(options, value, onChange) {
  const wrap = h('div', { class: 'seg', role: 'group' });
  for (const o of options) {
    wrap.append(h('button', { type: 'button', 'aria-pressed': String(o.value === value), onclick: () => {
      for (const b of wrap.children) b.setAttribute('aria-pressed', 'false');
      wrap.children[options.indexOf(o)].setAttribute('aria-pressed', 'true');
      onChange(o.value);
    } }, o.label));
  }
  return wrap;
}

const SRC_LABEL = { oficial: 'oficial', observado: 'observado local', estimado: 'estimado', indisponivel: 'indisponível', medido: 'medido' };
const SRC_TIP = {
  oficial: 'Informado pelo próprio Claude Code ou pela sua conta do Claude.',
  observado: 'Lido dos registros locais do Claude Code neste computador.',
  estimado: 'Calculado pelo CLAUDIO a partir de dados reais, com uma suposição declarada.',
  indisponivel: 'O Claude Code não fornece esse dado.',
  medido: 'Comparação entre execuções reais registradas.',
};
export function src(kind) { return h('span', { class: `src src-${kind}`, title: SRC_TIP[kind] }, SRC_LABEL[kind] || kind); }

export function empty({ title, text, action, center }) {
  return h('div', { class: ['empty', center && 'center'] }, h('h3', title), text ? h('p', text) : null, action || null);
}

export function eyebrow(text, extra) { return h('div', { class: 'eyebrow' }, text, extra || null); }

// ---------- camadas ----------
const layer = () => document.getElementById('layer');

export function modal({ title, body, actions = [], wide = false, onClose }) {
  const root = h('div');
  const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); onClose && onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const foot = h('div', { class: 'modal-foot' }, actions.map((a) => btn(a.label, { kind: a.kind, icon: a.icon, onClick: async () => {
    if (a.onClick) { const r = await a.onClick(); if (r === false) return; }
    if (a.close !== false) close();
  } })));
  const dlg = h('div', { class: ['modal', wide && 'wide'], role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', title), h('span', { class: 'sp' }), btn('', { kind: 'ghost', icon: 'x', size: 'sm', title: 'Fechar', onClick: () => close() })),
    h('div', { class: 'modal-body' }, body), actions.length ? foot : null);
  root.append(h('div', { class: 'backdrop', onclick: close }), dlg);
  layer().append(root);
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => { const f = dlg.querySelector('input, textarea, select, .btn-primary'); if (f) f.focus(); }, 30);
  return { close, el: dlg };
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false, details }) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({ title, body: h('div', h('p', message), details || null), onClose: () => { if (!done) resolve(false); },
      actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: confirmLabel, kind: danger ? 'danger' : 'primary', onClick: () => { done = true; resolve(true); } }] });
    return m;
  });
}

export function promptDialog({ title, label, value = '', confirmLabel = 'Salvar' }) {
  return new Promise((resolve) => {
    let done = false;
    const inp = input(value);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { done = true; resolve(inp.value); m.close(); } });
    const m = modal({ title, body: field(label, inp), onClose: () => { if (!done) resolve(null); },
      actions: [{ label: 'Cancelar', kind: 'ghost' }, { label: confirmLabel, kind: 'primary', onClick: () => { done = true; resolve(inp.value); } }] });
  });
}

export function menu(anchor, items, { align = 'left', width } = {}) {
  const root = h('div');
  const close = () => { root.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
  const box = h('div', { class: 'menu', role: 'menu', style: width ? { width: width + 'px' } : null });
  for (const it of items) {
    if (it.sep) { box.append(h('div', { class: 'menu-sep' })); continue; }
    if (it.header) { box.append(h('div', { class: 'menu-label' }, it.header)); continue; }
    box.append(h('button', { class: 'menu-item', role: it.checked != null ? 'menuitemradio' : 'menuitem', 'aria-checked': it.checked != null ? String(!!it.checked) : null, disabled: it.disabled,
      onclick: () => { close(); it.onClick && it.onClick(); } },
    it.checked != null ? icon('check', 'mi-check') : it.icon ? icon(it.icon) : null,
    h('span', { class: 'grow' }, it.label, it.sub ? h('small', it.sub) : null)));
  }
  root.append(h('div', { style: { position: 'absolute', inset: '0', pointerEvents: 'auto' }, onclick: close }), box);
  layer().append(root);
  const r = anchor.getBoundingClientRect();
  const bw = box.offsetWidth; const bh = box.offsetHeight;
  let left = align === 'right' ? r.right - bw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - bw - 8));
  let top = r.bottom + 6;
  if (top + bh > window.innerHeight - 8) top = Math.max(8, r.top - bh - 6);
  box.style.left = left + 'px'; box.style.top = top + 'px';
  document.addEventListener('keydown', onKey, true);
  const first = box.querySelector('.menu-item'); if (first) first.focus();
  return { close };
}

export function toast(message, kind = 'ok', ms = 3200) {
  const ic = { ok: 'check', err: 'alert', warn: 'alert', info: 'info' }[kind] || 'info';
  const el = h('div', { class: `toast ${kind}` }, icon(ic), h('div', { class: 'grow' }, message));
  document.getElementById('toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, ms);
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

export function copyText(text) { navigator.clipboard.writeText(text).then(() => toast('Copiado'), () => toast('Não foi possível copiar', 'err')); }
