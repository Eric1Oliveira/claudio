// Primeira vez: conectar o Claude, escolher a pasta e fazer o primeiro pedido. Uma coisa por vez.
import { h, icon, btn, mount, copyText, toast } from '../ui.js';
import { state, call, go, on, emit, setSetting, activeProject } from '../store.js';
import { addProject } from '../app.js';

export default async function welcome(root) {
  const list = h('ol', { class: 'wel-steps' });
  const ta = h('textarea', { class: 'textarea', rows: 3, placeholder: 'Ex.: quero criar um site para a minha loja', 'aria-label': 'Primeiro pedido' });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); start(); } });
  let checking = false;

  root.append(h('div', { class: 'view-body' }, h('div', { class: 'wel' },
    h('h1', 'Bem-vindo ao CLAUDIO'), h('p', { class: 'wel-sub' }, 'Você pede, o Claude faz dentro da pasta do seu projeto. Falta pouco para começar.'), list,
    h('button', { class: 'linkish quiet', onclick: () => finish('overview') }, 'Pular e ir para o início'))));

  async function finish(view, params) { await setSetting('ui.onboarded', true); go(view, params); }
  async function start() { state.pendingPrompt = ta.value.trim() || null; await finish('chat', { novo: '1' }); }
  async function recheck() {
    checking = true; render();
    try { state.cli = await call('claude:check'); emit('cli', state.cli); } catch { /* exibido */ }
    checking = false; render();
    if (!ready()) toast('Ainda não deu. Confira os passos e tente de novo.', 'warn');
  }
  const ready = () => !!(state.cli && state.cli.found && state.cli.auth && state.cli.auth.loggedIn);

  function claudeStep() {
    const cli = state.cli;
    if (!cli || checking) return { title: 'Procurando o Claude neste computador…', body: h('div', { class: 'row' }, h('span', { class: 'spinner' }), h('span', { class: 'muted' }, 'Leva alguns segundos.')) };
    if (ready()) return { done: true, title: `Claude conectado${cli.auth.plan ? ` (plano ${cli.auth.plan[0].toUpperCase()}${cli.auth.plan.slice(1)})` : ''}` };
    const again = btn('Já fiz, verificar de novo', { kind: 'primary', icon: 'refresh', onClick: recheck });
    if (!cli.found) {
      return { title: 'Instale o Claude Code', body: [h('p', 'O CLAUDIO usa o Claude Code, o programa oficial da Anthropic. Instale, entre com a sua conta e volte aqui.'),
        h('div', { class: 'row-wrap' }, btn('Abrir página de instalação', { icon: 'external', onClick: () => call('app:openExternal', { url: 'https://claude.com/claude-code' }) }), again)] };
    }
    return { title: 'Entre na sua conta do Claude', body: [h('p', 'Abra o Terminal do Windows, digite ', h('code', { class: 'cmd' }, 'claude'), ' e siga a tela para entrar. Depois volte aqui.'),
      h('div', { class: 'row-wrap' }, btn('Copiar o comando', { icon: 'copy', onClick: () => copyText('claude') }), again)] };
  }

  function render() {
    const project = activeProject(); const first = claudeStep();
    const steps = [first,
      project ? { done: true, title: project.general ? 'Sem projeto por enquanto: comece pela conversa livre' : `Projeto: ${project.name}`, side: btn(project.general ? 'Escolher pasta' : 'Trocar', { size: 'sm', kind: 'ghost', onClick: addProject }) }
        : { title: 'Escolha a pasta do seu projeto', body: [h('p', 'Pode ser um projeto que já existe ou uma pasta vazia. O Claude só trabalha dentro dela.'), btn('Escolher pasta', { kind: 'primary', icon: 'folder', onClick: addProject })] },
      { title: 'Faça o primeiro pedido', body: [h('p', 'Escreva do seu jeito. Se faltar algo importante, o Claude pergunta e você responde clicando.'), ta, h('div', { class: 'row-wrap' }, btn('Começar', { kind: 'primary', icon: 'send', onClick: start }), h('span', { class: 'muted small' }, 'Você também pode começar sem escrever nada.'))] }];
    const now = steps.findIndex((s) => !s.done);
    mount(list, steps.map((s, i) => h('li', { class: ['wel-step', s.done ? 'done' : i === now ? 'now' : 'next'] }, h('span', { class: 'wel-n' }, s.done ? icon('check') : i + 1),
      h('div', { class: 'grow' }, h('h2', s.title), i === now ? h('div', { class: 'wel-body' }, s.body) : null), s.side || null)));
    if (now === 2) ta.focus();
  }

  const offs = [on('cli', render), on('active-project', render)];
  render();
  return { cleanup: () => offs.forEach((f) => f()) };
}
