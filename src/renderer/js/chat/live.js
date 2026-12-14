// Resposta em andamento. Só o pedaço que mudou é tocado no DOM: parágrafos prontos são montados uma vez
// e o resto é um único nó de texto, então respostas longas não pesam.
import { h, icon, mount, fmt } from '../ui.js';
import { PHASE } from '../widgets.js';
import { renderMarkdown } from '../markdown.js';
import { stepRow, stepsSummary } from './message.js';

const TRACK = [['pensando', 'Pensando'], ['lendo', 'Lendo'], ['editando', 'Editando'], ['executando', 'Executando'], ['finalizando', 'Finalizando']];
const PLAIN = new Set(['iniciando', 'pensando', 'escrevendo', 'finalizando', 'perguntando']);

// Até onde o texto já está fechado em parágrafos (nunca corta no meio de um bloco de código).
export function closedUntil(text, from) {
  let edge = from; let fence = false;
  for (const m of text.slice(from).matchAll(/^[ \t]*(```|~~~)|\n[ \t]*\n/gm)) {
    if (m[1]) fence = !fence; else if (!fence) edge = from + m.index + m[0].length;
  }
  return edge;
}

export function liveRun(init, { onLink }) {
  const run = { phase: 'iniciando', detail: '', startedAt: new Date().toISOString(), seen: [], steps: [], text: '', questions: [], ...init };
  const seen = new Set(['pensando', ...run.seen]);
  const rows = new Map(); const tools = [];
  let raw = ''; let cut = 0; let frame = 0;

  const label = h('span', { class: 'phase-detail ellipsis' });
  const phaseEl = h('span', { class: 'phase' }, h('span', { class: 'phase-led' }), label);
  const track = h('ol', { class: 'phase-track', 'aria-hidden': 'true' }, TRACK.map(([, t]) => h('li', t)));
  const summary = h('span');
  const list = h('ol', { class: 'steps-list' });
  const steps = h('details', { class: 'steps', open: true, hidden: true }, h('summary', icon('chevron-right', 'i-sm caret'), summary), list);
  const done = h('div', { class: 'live-done' });
  const closed = h('div', { class: 'md' });
  const tail = document.createTextNode('');
  const typing = h('div', { class: 'live-text selectable', hidden: true }, tail, h('span', { class: 'caret-blink' }));
  const el = h('article', { class: 'msg assistant live' },
    h('div', { class: 'msg-head' }, h('b', 'Claude'), phaseEl, h('span', { class: 'num muted', dataset: { since: run.startedAt } }, fmt.dur(Date.now() - Date.parse(run.startedAt)))),
    track, steps, done, closed, typing);

  function setPhase(phase, detail) {
    const p = PHASE[phase] || PHASE.pensando;
    seen.add(phase);
    phaseEl.className = `phase tone-${p.tone}`;
    label.textContent = detail && !PLAIN.has(phase) ? detail : p.label;
    TRACK.forEach(([id], i) => { track.children[i].className = phase === id ? 'now' : seen.has(id) ? 'seen' : ''; });
  }
  function addTool(s) {
    tools.push(s);
    const row = stepRow(s); rows.set(s.id, { s, row });
    list.append(row); steps.hidden = false; summary.textContent = stepsSummary(tools);
    list.scrollTop = list.scrollHeight;
  }
  function addText(text) { if (text.trim()) done.append(renderMarkdown(text, { onLink })); }
  function resetTyping() { raw = ''; cut = 0; tail.data = ''; typing.hidden = true; mount(closed); }
  function paint() {
    frame = 0;
    const edge = closedUntil(raw, cut);
    if (edge > cut) { closed.append(...renderMarkdown(raw.slice(cut, edge), { onLink }).childNodes); cut = edge; }
    tail.data = raw.slice(cut).replace(/^\n+/, '');
    typing.hidden = !raw;
  }
  function type(text) { raw += text; if (!frame) frame = requestAnimationFrame(paint); }

  function push(ev) {
    if (ev.type === 'phase') setPhase(ev.phase, ev.detail);
    else if (ev.type === 'delta') type(ev.text);
    else if (ev.type === 'text') { resetTyping(); addText(ev.text); }
    else if (ev.type === 'tool') { resetTyping(); addTool({ id: ev.id, phase: ev.phase, label: ev.label, target: ev.target, ok: null }); }
    else if (ev.type === 'tool_result') { const r = rows.get(ev.id); if (r) { r.s.ok = ev.ok; const fresh = stepRow(r.s); r.row.replaceWith(fresh); r.row = fresh; } }
  }

  setPhase(run.phase, run.detail);
  for (const s of run.steps) { if (s.kind === 'text') addText(s.text); else addTool({ ...s }); }
  if (run.text) type(run.text);
  return { el, push, stop: () => cancelAnimationFrame(frame) };
}
