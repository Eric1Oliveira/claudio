// Gráficos SVG leves (sem biblioteca). Uma cor por significado; o resto é tinta neutra.
import { h, fmt } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v); for (const k of kids) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k))); return el; };

// Barras por dia, empilhando "entrada + cache" e "saída".
export function dailyBars(days, { height = 180, valueFn = (d) => d.total, parts } = {}) {
  const wrap = h('div', { class: 'chart' });
  if (!days.length) return wrap;
  const W = 760; const H = height; const padL = 46; const padB = 22; const padT = 8;
  const max = Math.max(1, ...days.map(valueFn));
  const nice = niceMax(max);
  const bw = (W - padL) / days.length;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img', 'aria-label': 'Consumo por dia' });
  for (let k = 0; k <= 4; k++) {
    const y = padT + (H - padT - padB) * (1 - k / 4);
    svg.append(s('line', { x1: padL, x2: W, y1: y, y2: y, class: 'grid' }));
    svg.append(s('text', { x: padL - 8, y: y + 3.5, class: 'axis', 'text-anchor': 'end' }, fmt.tokens((nice * k) / 4)));
  }
  days.forEach((d, idx) => {
    const x = padL + idx * bw + bw * 0.18; const w = Math.max(2, bw * 0.64);
    let y0 = H - padB;
    const g = s('g', { class: 'bar' });
    const segs = parts ? parts(d) : [{ v: valueFn(d), cls: 'b1' }];
    for (const p of segs) {
      const hgt = ((H - padT - padB) * p.v) / nice;
      g.append(s('rect', { x, y: y0 - hgt, width: w, height: Math.max(0, hgt), rx: 1.5, class: p.cls }));
      y0 -= hgt;
    }
    g.append(s('title', {}, `${d.label}: ${fmt.int(valueFn(d))} tokens`));
    svg.append(g);
    if (days.length <= 16 || idx % Math.ceil(days.length / 12) === 0) svg.append(s('text', { x: x + w / 2, y: H - 6, class: 'axis', 'text-anchor': 'middle' }, d.short));
  });
  wrap.append(svg);
  return wrap;
}

export function hbars(rows, { value = (r) => r.value, label = (r) => r.label, format = fmt.tokens, sub } = {}) {
  const max = Math.max(1e-9, ...rows.map(value));
  return h('div', { class: 'hbars' }, rows.map((r) => h('div', { class: 'hbar' },
    h('div', { class: 'hbar-label ellipsis', title: label(r) }, label(r), sub ? h('span', { class: 'muted' }, ' ', sub(r)) : null),
    h('div', { class: 'hbar-track' }, h('div', { class: 'hbar-fill', style: { width: `${Math.max(1.5, (value(r) / max) * 100)}%` } })),
    h('div', { class: 'hbar-val num' }, format(value(r))))));
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
