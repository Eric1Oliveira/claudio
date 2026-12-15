// Configurações › Celular, vista do PC: liga o acesso, conecta aparelhos e prepara o "ligar de longe".
import { h, icon, btn, fmt, mount, checkRow, input, modal, confirmDialog, toast, eyebrow, copyText } from '../ui.js';
import { call, on } from '../store.js';

const SITES = { tailscale: 'https://tailscale.com/download/windows', simplewol: 'https://www.simplewol.click', monkey: 'https://voicemonkey.io' };
const visit = (url) => call('app:openExternal', { url });

// Um quadradinho por módulo do código, com a margem branca que a câmera precisa.
function qrSvg(matrix) {
  const n = matrix.length + 8;
  const d = matrix.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return h('svg', { viewBox: `0 0 ${n} ${n}`, class: 'ph-qr', role: 'img', 'aria-label': 'Código para conectar o celular', 'shape-rendering': 'crispEdges' }, h('rect', { width: n, height: n, fill: '#fff' }), h('path', { d, fill: '#000' }));
}

export default function phoneAccess() {
  const node = h('div', { class: 'stack' });
  let st = null; let busy = ''; let links = {}; let pairing = null; let gone = false;

  async function refresh() { try { st = await call('remote:status'); } catch { /* exibido */ } draw(); }
  // Faz uma coisa por vez, com o botão mostrando que está trabalhando.
  const run = (name, fn) => async () => {
    if (busy) return;
    busy = name; draw();
    try { await fn(); } catch { /* o motivo já apareceu */ }
    busy = ''; await refresh();
  };
  const action = (name, label, fn, opts = {}) => btn(busy === name ? 'Aguarde…' : label, { kind: 'primary', ...opts, disabled: !!busy, onClick: run(name, fn) });
  const step = (n, { done, now, title, body, side }) => h('li', { class: ['wel-step', done ? 'done' : now ? 'now' : 'next'] }, h('span', { class: 'wel-n' }, done ? icon('check') : n),
    h('div', { class: 'grow' }, h('h2', title), body ? h('div', { class: 'wel-body' }, body) : null), side || null);

  // ---------- conectar ----------
  async function showCode() {
    const p = await call('remote:pair');
    const before = new Set(st.devices.map((d) => d.id));
    const left = h('span', { class: 'muted small' });
    const tick = () => { const s = Math.max(0, Math.round((p.until - Date.now()) / 1000)); left.textContent = s ? `Vale por ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} e para um celular só.` : 'Este código venceu. Feche e gere outro.'; };
    const timer = setInterval(tick, 1000); tick();
    pairing = { before, ...modal({ title: 'Conectar celular', onClose: () => { clearInterval(timer); pairing = null; }, body: h('div', { class: 'ph-pair' }, qrSvg(p.qr),
      h('div', h('ol', h('li', 'No celular, confira se o Tailscale está conectado.'), h('li', 'Abra a câmera e aponte para o código.'), h('li', 'Abra o link no ', h('b', 'Chrome'), '.')), left)) }) };
  }

  function connectSteps() {
    const ts = st.tailscale; const tsReady = ts.installed && ts.connected && ts.unattended; const ready = tsReady && ts.served;
    const items = [
      !ts.installed ? { title: 'Instale o Tailscale neste PC', body: [h('p', 'É ele que liga o celular ao PC, por um caminho só seu. Depois de instalar, entre com a mesma conta do celular.'), h('div', { class: 'row-wrap' }, btn('Baixar o Tailscale', { kind: 'primary', icon: 'external', onClick: () => visit(SITES.tailscale) }), btn('Já instalei', { icon: 'refresh', onClick: refresh }))] }
        : tsReady ? { done: true, title: 'Tailscale conectado' }
          : { title: ts.connected ? 'Deixe o Tailscale ligado mesmo sem login' : 'O Tailscale deste PC está desligado', body: [h('p', links.connect ? 'O Tailscale pediu para você entrar na conta. Abra a página, entre e volte aqui.' : 'Vou conectar e deixar ligado mesmo na tela de senha. Sem isso, o celular não acha o PC antes de alguém entrar.'),
            h('div', { class: 'row-wrap' }, links.connect ? btn('Abrir a página', { icon: 'external', onClick: () => visit(links.connect) }) : null, action('connect', links.connect ? 'Já entrei' : 'Conectar', async () => { links.connect = (await call('remote:connect')).link; }))] },
      ready ? { done: true, title: 'Endereço seguro criado', side: h('span', { class: 'muted small selectable' }, ts.host) }
        : { title: 'Crie o endereço seguro', body: [h('p', links.address ? 'Falta uma liberação única na sua conta do Tailscale (HTTPS). Abra a página, confirme e volte aqui.' : 'Só os aparelhos da sua conta do Tailscale chegam nele. O nome deste PC no Tailscale passa a constar num registro público de certificados; nada além do nome.'),
          h('div', { class: 'row-wrap' }, links.address ? btn('Abrir a página', { icon: 'external', onClick: () => visit(links.address) }) : null, action('address', links.address ? 'Já liberei' : 'Criar endereço', async () => { links.address = (await call('remote:address')).link; }))] },
      st.devices.length ? { done: true, title: fmt.n(st.devices.length, 'celular conectado', 'celulares conectados'), side: ready ? btn('Conectar outro', { size: 'sm', icon: 'plus', onClick: () => showCode().catch(() => {}) }) : null }
        : { title: 'Conecte o celular', body: [h('p', 'Aponte a câmera para o código. Ele vale uma vez só.'), btn('Mostrar o código', { kind: 'primary', icon: 'phone', onClick: () => showCode().catch(() => {}) })] },
    ];
    const now = items.findIndex((i) => !i.done);
    return h('ol', { class: 'wel-steps ph-steps' }, items.map((it, i) => step(i + 1, { ...it, now: i === now, body: i === now ? it.body : null })));
  }

  const deviceRow = (d) => h('div', { class: 'check-row' }, icon('phone'), h('div', { class: 'grow' }, h('b', d.name), h('div', { class: 'hint' }, `Conectado em ${fmt.date(d.createdAt)} · usado ${fmt.rel(d.lastSeenAt || d.createdAt)} · ${d.push ? 'recebe avisos' : 'avisos desligados no celular'}`)),
    btn('Desconectar', { size: 'sm', kind: 'ghost', onClick: async () => {
      if (!(await confirmDialog({ title: `Desconectar ${d.name}?`, message: 'Ele perde o acesso na hora. Para voltar, será preciso ler um novo código.', confirmLabel: 'Desconectar', danger: true }))) return;
      await call('remote:forget', { deviceId: d.id }); refresh();
    } }));

  // ---------- ligar de longe ----------
  function windowsStep() {
    const w = st.windows;
    if (!w) return { title: 'Prepare o Windows', body: [h('p', 'Não consegui ler a configuração do Windows agora.'), btn('Tentar de novo', { icon: 'refresh', onClick: refresh })] };
    const ready = w.taskCurrent && !w.fastStartup && w.magic;
    if (ready) return { done: true, title: 'Windows preparado', side: btn('Desfazer', { size: 'sm', kind: 'ghost', disabled: !!busy, onClick: async () => {
      if (await confirmDialog({ title: 'Tirar o CLAUDIO da tela de senha?', message: 'O PC continua podendo ser ligado de longe, mas o CLAUDIO só responde depois que alguém entrar no Windows. A senha guardada na tarefa é apagada.', confirmLabel: 'Tirar' })) run('unprepare', () => call('remote:unprepare'))();
    } }) };
    const todo = [w.fastStartup && 'desligar a Inicialização Rápida, que impede o PC de acordar depois de desligado', !w.magic && 'deixar a placa de rede aceitar o sinal de ligar', !w.taskCurrent && 'abrir o CLAUDIO assim que o PC ligar, antes da senha'].filter(Boolean);
    return { title: 'Prepare o Windows', body: [h('p', 'Com a sua permissão de administrador, vou:'), h('ul', todo.map((t) => h('li', `${t};`))),
      h('p', 'O Windows vai pedir a senha da sua conta, a mesma que você digita para entrar no PC. Só se você entra com um PIN do Windows Hello, use a senha da conta no lugar dele. Ela fica guardada só no Windows: o CLAUDIO não vê nem grava.'),
      !w.wired ? h('div', { class: 'note warn' }, icon('alert'), h('div', 'Este PC está no Wi-Fi. Para ligar de longe ele precisa estar no cabo de rede.')) : null,
      st.packaged ? action('prepare', 'Preparar o Windows', () => call('remote:prepare'), { icon: 'shield' }) : h('div', { class: 'note' }, icon('info'), h('div', 'Esta parte só funciona na versão instalada do CLAUDIO.'))] };
  }

  function alexaStep() {
    const w = st.windows || {}; const url = input(st.wakeUrl, { placeholder: 'Cole o token ou um link do Voice Monkey', attrs: { autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Token ou link do Voice Monkey' } });
    const link = (label, to) => h('button', { class: 'linkish ph-link', onclick: () => visit(to) }, label);
    return { title: st.wakeUrl ? 'Alexa configurada' : 'Ensine a Alexa a ligar o PC', done: !!st.wakeUrl, body: [
      st.wakeUrl ? null : h('p', 'Quem manda o sinal é o seu Echo, porque ele está sempre ligado na mesma rede do PC. São dois serviços gratuitos, configurados uma vez.'),
      h('details', { class: 'ph-guide', open: !st.wakeUrl }, h('summary', icon('chevron-right', 'i-sm caret'), 'Passo a passo'), h('ol',
        h('li', 'Entre em ', link('simplewol.click', SITES.simplewol), ' com a sua conta da Amazon e cadastre este PC com o nome ', h('b', 'PC'), ' e este endereço: ', h('button', { class: 'chip', title: 'Copiar', onclick: () => copyText(w.mac || '') }, h('span', { class: 'mono' }, w.mac || 'não encontrado'), icon('copy'))),
        h('li', 'No app da Alexa, ative a habilidade ', h('b', 'SimpleWOL'), ' e vincule a conta. Com o PC desligado, diga "Alexa, ligar PC". ', h('b', 'Só siga se ele ligar.'), ' Se não ligar, entre na BIOS e deixe a opção "ErP" desligada.'),
        h('li', 'Crie uma conta em ', link('voicemonkey.io', SITES.monkey), ', ative a habilidade ', h('b', 'Voice Monkey'), ' e crie um gatilho de rotina chamado ', h('b', 'Ligar PC'), '.'),
        h('li', 'No app da Alexa, crie uma rotina. Em "Quando", escolha ', h('b', 'Ligar PC'), '. Na ação, escolha ', h('b', 'Personalizado'), ' e escreva a mesma frase que funcionou: ', h('b', 'ligar PC'), '.'),
        h('li', 'No site do Voice Monkey, copie o seu token (em Tokens) ou qualquer link deles e cole aqui embaixo. O CLAUDIO acha o gatilho sozinho.'))),
      h('div', { class: 'ph-wake' }, url, action('wake', 'Salvar', async () => { await call('remote:setWake', { url: url.value }); toast(url.value.trim() ? 'Salvo. Com o CLAUDIO aberto no celular, ele recebe na hora; se não, quando abrir com o PC ligado.' : 'Link removido', 'ok', 6000); }), st.wakeUrl ? action('test', 'Testar', async () => { await call('remote:testWake'); toast('O Voice Monkey recebeu. Confira no app da Alexa se a rotina rodou.', 'ok', 5200); }, { kind: '' }) : null)] };
  }

  function draw() {
    if (gone) return;
    // Quem está colando o link não perde o que escreveu.
    if (!busy && node.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    if (!st) { mount(node, eyebrow('Acesso pelo celular'), h('div', { class: 'row muted' }, h('span', { class: 'spinner' }), 'Conferindo a rede deste PC…')); return; }
    if (pairing && st.devices.some((d) => !pairing.before.has(d.id))) { pairing.close(); toast('Celular conectado'); }
    const win = windowsStep(); const alexa = alexaStep();
    mount(node, eyebrow('Acesso pelo celular'), h('div', { class: 'panel set-panel' },
      checkRow('Usar o CLAUDIO no celular', 'Responda perguntas, continue conversas e peça tarefas novas de qualquer lugar. Só entram os aparelhos que você conectar aqui.', st.enabled, (v) => run('enable', () => call('remote:enable', { on: v }))()),
      st.enabled && st.error ? h('div', { class: 'note warn' }, icon('alert'), h('div', st.error)) : null, st.enabled ? connectSteps() : null),
    st.enabled && st.devices.length ? [eyebrow('Celulares'), h('div', { class: 'panel set-panel' }, st.devices.map(deviceRow))] : null,
    st.enabled ? [eyebrow('Ligar o PC de longe'), h('div', { class: 'panel set-panel' }, h('p', { class: 'hint', style: { margin: '12px 0 0' } }, 'Opcional. Com o PC desligado, o CLAUDIO do celular mostra o botão "Ligar o PC".'),
      h('ol', { class: 'wel-steps ph-steps' }, step(1, { ...win, now: !win.done }), step(2, { ...alexa, now: !alexa.done })))] : null);
  }

  const off = on('phone', refresh);
  draw(); refresh();
  return { node, leave: () => { gone = true; off(); if (pairing) pairing.close(); } };
}
