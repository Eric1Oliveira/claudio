// Painel de perguntas: o Claude alinha o que importa antes de construir e a pessoa só clica.
// Uma pergunta aberta por vez; ao responder a última, as respostas vão sozinhas.
import { h, icon, btn, mount, fmt } from '../ui.js';

const SEND_DELAY = 1100; // tempo para perceber um clique errado e tocar em "Alterar"
const kept = new Map(); // respostas pela metade, por mensagem: sair da tela não perde nada

export const pendingAsk = (messages) => {
  const last = [...messages].reverse().find((m) => m.role !== 'local');
  const qs = last && last.role === 'assistant' && last.meta && last.meta.status === 'waiting_answer' ? last.meta.questions : null;
  return qs && qs.length ? { id: last.id, questions: qs } : null;
};

export function askPanel({ id, questions, submit }) {
  const picks = kept.get(id) || questions.map(() => undefined); // undefined = sem resposta; null = o Claude decide
  kept.set(id, picks);
  const firstOpen = () => picks.findIndex((p) => p === undefined);
  let now = Math.max(0, firstOpen());
  let writing = null; // índice da pergunta com o campo "outra resposta" aberto
  let phase = firstOpen() === -1 ? 'revisar' : 'responder'; // responder | revisar | contando | enviando
  let timer = null;

  const el = h('section', { class: 'ask', 'aria-label': 'Perguntas do Claude' });

  function pick(i, value) {
    picks[i] = value; writing = null;
    const next = firstOpen();
    if (next === -1) { count(); return; }
    now = next; phase = 'responder'; draw(); focusNow();
  }
  function count() {
    phase = 'contando'; now = -1; draw();
    clearTimeout(timer); timer = setTimeout(send, SEND_DELAY);
  }
  async function send() {
    clearTimeout(timer); phase = 'enviando'; draw();
    try { await submit(picks.map((p) => p ?? null)); kept.delete(id); }
    catch { phase = 'revisar'; draw(); } // o aviso com o motivo já apareceu
  }
  function edit(i) { clearTimeout(timer); phase = 'responder'; now = i; writing = null; draw(); focusNow(); }
  function useRecommended() {
    questions.forEach((q, i) => { if (picks[i] === undefined) { const r = q.options.find((o) => o.recommended); picks[i] = r ? r.label : null; } });
    send();
  }

  function option(i, o, n) {
    return h('button', { class: ['ask-opt', o.recommended && 'rec', picks[i] === o.label && 'on'], type: 'button', onclick: () => pick(i, o.label) },
      h('kbd', { class: 'ask-key' }, n + 1),
      h('span', { class: 'grow' }, h('b', o.label), o.desc ? h('small', o.desc) : null),
      picks[i] === o.label ? icon('check') : o.recommended ? h('span', { class: 'badge brass' }, 'Recomendado') : null);
  }

  function ownAnswer(i, q) {
    const open = writing === i || !q.options.length;
    if (!open) return h('button', { class: 'ask-opt own', type: 'button', onclick: () => { writing = i; draw(); focusNow(); } }, h('span', { class: 'ask-key' }, icon('pencil', 'i-sm')), h('span', { class: 'grow' }, 'Escrever outra resposta'));
    const known = q.options.some((o) => o.label === picks[i]);
    const field = h('input', { class: 'input', placeholder: 'Sua resposta', 'aria-label': `Resposta: ${q.title}`, value: !known && picks[i] ? picks[i] : '' });
    const use = () => { const v = field.value.trim(); if (v) pick(i, v); else field.focus(); };
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); use(); }
      if (e.key === 'Escape' && q.options.length) { e.stopPropagation(); writing = null; draw(); focusNow(); }
    });
    return h('div', { class: 'ask-write' }, field, btn('Responder', { kind: 'primary', onClick: use }), q.options.length ? null : btn('Decida você', { kind: 'ghost', onClick: () => pick(i, null) }));
  }

  function question(q, i) {
    if (i === now) {
      return h('li', { class: 'ask-q now' }, h('h3', { class: 'ask-title' }, q.title),
        h('div', { class: 'ask-opts' }, q.options.map((o, n) => option(i, o, n)), ownAnswer(i, q)));
    }
    if (picks[i] !== undefined) {
      return h('li', { class: 'ask-q done' }, h('button', { type: 'button', title: 'Alterar esta resposta', disabled: phase === 'enviando', onclick: () => edit(i) },
        icon('check', 'i-sm'), h('span', { class: 'ask-done-q ellipsis' }, q.title), h('b', { class: 'ellipsis' }, picks[i] || 'O Claude decide'), icon('pencil', 'i-sm edit')));
    }
    return h('li', { class: 'ask-q next' }, h('button', { type: 'button', onclick: () => edit(i) }, h('span', { class: 'ask-dot' }), h('span', { class: 'ellipsis' }, q.title)));
  }

  function foot() {
    if (phase === 'enviando') return h('div', { class: 'ask-foot' }, h('span', { class: 'spinner' }), h('b', 'Enviando suas respostas…'));
    if (phase === 'contando') return h('div', { class: 'ask-foot' }, h('span', { class: 'spinner' }), h('b', 'Tudo respondido. O Claude já vai continuar.'), h('span', { class: 'sp' }), btn('Alterar', { onClick: () => { clearTimeout(timer); phase = 'revisar'; draw(); } }), h('i', { class: 'ask-count', style: { animationDuration: `${SEND_DELAY}ms` } }));
    if (phase === 'revisar') return h('div', { class: 'ask-foot' }, h('span', { class: 'muted' }, 'Clique em uma resposta para mudar.'), h('span', { class: 'sp' }), btn('Enviar respostas', { kind: 'primary', icon: 'send', onClick: send }));
    const left = questions.filter((_, i) => picks[i] === undefined);
    const rec = left.some((q) => q.options.some((o) => o.recommended));
    return h('div', { class: 'ask-foot' }, h('span', { class: 'muted' }, questions.length > 1 ? 'Depois da última resposta, o Claude continua sozinho.' : 'Ao responder, o Claude continua sozinho.'), h('span', { class: 'sp' }),
      btn(rec ? 'Usar as recomendadas' : 'Deixar o Claude decidir', { icon: 'bolt', onClick: useRecommended }));
  }

  function draw() {
    const n = questions.length; const done = picks.filter((p) => p !== undefined).length;
    el.classList.toggle('busy', phase === 'enviando');
    mount(el,
      h('header', { class: 'ask-head' }, icon('chat', 'i-lg'), h('b', n > 1 ? 'O Claude quer alinhar antes de construir' : 'O Claude quer confirmar uma coisa'), h('span', { class: 'sp' }),
        n > 1 ? h('span', { class: 'ask-steps', title: `${done} de ${fmt.n(n, 'respondida', 'respondidas')}` }, questions.map((_, i) => h('i', { class: picks[i] !== undefined ? 'ok' : i === now ? 'now' : '' })), h('span', { class: 'num' }, `${Math.min(n, done + 1)} de ${n}`)) : null),
      h('ol', { class: 'ask-list' }, questions.map(question)), foot());
  }

  function focusNow() {
    const t = el.querySelector('.ask-write .input') || el.querySelector('.ask-q.now .ask-opt');
    if (t) t.focus({ preventScroll: true });
  }

  // 1–9 escolhem; setas andam pelas opções. Só fora de campos de texto.
  function key(e) {
    if (phase !== 'responder' || now < 0 || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const q = questions[now];
    if (/^[1-9]$/.test(e.key) && q.options[e.key - 1]) { e.preventDefault(); pick(now, q.options[e.key - 1].label); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...el.querySelectorAll('.ask-q.now .ask-opt')]; const at = all.indexOf(document.activeElement);
    if (at === -1 && !el.contains(document.activeElement)) return;
    e.preventDefault();
    all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
  }

  draw();
  return { el, id, key, focus: focusNow, picks: () => picks.map((p) => p ?? null), forget: () => kept.delete(id), hold: () => { if (phase === 'contando') { phase = 'revisar'; draw(); } clearTimeout(timer); } };
}
