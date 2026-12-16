'use strict';
// Modo de verificação visual (desenvolvimento): electron . --user-data=<pasta temporária> --shots=<pasta>
// Usa um perfil isolado, cria dados de exemplo NESSE perfil, fotografa cada tela e fecha.

const fs = require('fs');
const path = require('path');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function seed(svc) {
  const { db, projects, brain, runner, scheduler, notify } = svc;
  const root = path.resolve(__dirname, '..', '..');
  let p = projects.list().find((x) => x.path === root);
  if (!p) p = projects.add(root, 'CLAUDIO');
  projects.update(p.id, { description: 'Central desktop para usar o Claude Code com economia de contexto.' });
  const notes = [
    ['objetivo', 'Objetivo do produto', 'Central local para controlar o Claude Code com o mínimo de tokens e sem cobrança fora da assinatura.'],
    ['regras', 'Sem frameworks no front', 'HTML, CSS e JavaScript puros. Nada de React, Vue ou TypeScript.'],
    ['decisoes', 'SQLite embutido', 'Usar node:sqlite do Electron para não compilar módulo nativo. Ver src/main/db.js.'],
    ['pendentes', 'Janela flutuante do mascote', 'Permitir destacar o robô numa janela pequena independente.'],
    ['problemas', 'Percentual do limite', 'O Claude Code não informa quanto falta da janela de 5 h; só estado e reinício.'],
  ];
  for (const [category, title, content] of notes) brain.create(p.id, { category, title, content }, { force: true });
  brain.create(p.id, { category: 'decisoes', title: 'Cache de 1 hora', content: 'As sessões do Claude Code usam cache de 1 hora; continuar dentro dele custa 10% no contexto relido.', source: 'claude', status: 'sugerida' }, { force: true });
  const conv = runner.createConversation(p.id, 'Ajustar o medidor da janela de uso');
  const run = (id, status, i) => db.run(`INSERT INTO runs(conversation_id, project_id, prompt, status, started_at, finished_at) VALUES(?, ?, 'demo', ?, ?, ?)`, id, p.id, status, new Date(Date.now() - i * 1000).toISOString(), new Date().toISOString());
  runner.addMessage(conv.id, 'user', 'O medidor da barra lateral deveria mostrar o horário de reinício. Ajuste isso.', { route: { model: 'sonnet', effort: 'medium', level: 'comum', reason: 'Sonnet · esforço médio — tarefa comum: pedido de alteração no código' }, context: { notes: [{ id: 1, title: 'Objetivo do produto', category: 'objetivo' }, { id: 2, title: 'Sem frameworks no front', category: 'regras' }], tokens: 96 } });
  runner.addMessage(conv.id, 'assistant', 'Pronto. O medidor agora mostra **"Reinicia 14:00"** abaixo da barra quando o Claude Code informa o horário.\n\n- `js/app.js`: `renderGaugeMini()` monta a linha de baixo\n- `css/app.css`: estilo `.gm-sub`\n\n```js\nh(\'div\', { class: \'gm-sub\' }, `Reinicia ${fmt.time(w.resetsAt)}`)\n```', {
    status: 'success', model: 'claude-sonnet-4-6', durationMs: 41200, costUsd: 0.0814, numTurns: 7, contextTokens: 38120,
    usage: { input: 1840, output: 2210, cacheCreate: 21877, cacheRead: 61204, ttl1h: true }, filesEdited: ['src/renderer/js/app.js', 'src/renderer/css/app.css'],
    steps: [{ kind: 'tool', phase: 'lendo', label: 'Lendo', target: 'src/renderer/js/app.js', ok: true }, { kind: 'tool', phase: 'lendo', label: 'Buscando', target: 'gauge-mini', ok: true },
      { kind: 'tool', phase: 'editando', label: 'Editando', target: 'src/renderer/js/app.js', ok: true }, { kind: 'tool', phase: 'editando', label: 'Editando', target: 'src/renderer/css/app.css', ok: true }],
    suggested: [],
  });
  runner.addMessage(conv.id, 'user', 'Agora rode os testes.', { route: { model: 'haiku', effort: 'low', level: 'simples', reason: 'Haiku · esforço baixo — tarefa simples: pedido curto sem sinais de alteração' }, resumed: true, context: { notes: [], tokens: 0, reused: true } });
  runner.addMessage(conv.id, 'assistant', 'Preciso rodar `npm test` para conferir. Autorize o comando para eu continuar.', {
    status: 'waiting_permission', model: 'claude-haiku-4-5-20251001', durationMs: 6100, costUsd: 0.0061, usage: { input: 410, output: 120, cacheCreate: 0, cacheRead: 59890, ttl1h: true },
    steps: [{ kind: 'tool', phase: 'executando', label: 'Executando', target: 'npm test', ok: false }],
    denials: [{ tool: 'Bash', target: 'npm test', rule: 'Bash(npm test)' }],
  });
  runner.addMessage(conv.id, 'user', 'Crie uma tela de boas-vindas para quem abre o CLAUDIO pela primeira vez.', { route: { model: 'sonnet', effort: 'medium', level: 'comum', reason: 'Sonnet · esforço médio — tarefa comum: pedido de alteração no código' }, resumed: true, context: { notes: [], tokens: 0, reused: true } });
  runner.addMessage(conv.id, 'assistant', 'Duas escolhas mudam o resultado.', {
    status: 'waiting_answer', model: 'claude-sonnet-4-6', durationMs: 9800, costUsd: 0.0121, usage: { input: 6, output: 310, cacheCreate: 420, cacheRead: 61204, ttl1h: true },
    questions: [{ title: 'Como deve ser a boas-vindas?', options: [{ label: 'Passo a passo em 3 telas', desc: 'Uma coisa por vez, mais fácil para quem nunca usou.', recommended: true }, { label: 'Uma tela só com atalhos', desc: 'Mais rápido para quem já conhece.', recommended: false }, { label: 'Dicas dentro do chat', recommended: false }] },
      { title: 'Quando ela aparece?', options: [{ label: 'Só na primeira vez', recommended: true }, { label: 'Sempre que não houver projeto', recommended: false }] },
      { title: 'Mostrar o mascote?', options: [{ label: 'Sim, apresentando cada passo', recommended: true }, { label: 'Não', recommended: false }] }],
  });
  db.run("UPDATE conversations SET claude_session_id = 'demo', last_model = 'claude-haiku-4-5-20251001', last_context_tokens = 60300, cache_ttl_min = 60 WHERE id = ?", conv.id);
  const old = runner.createConversation(p.id, 'Revisar economia do seletor de modelos');
  runner.addMessage(old.id, 'user', 'Revise a economia do seletor e diga onde dá para gastar menos.');
  runner.addMessage(old.id, 'assistant', '', { status: 'cancelled', steps: [{ kind: 'tool', phase: 'lendo', label: 'Lendo', target: 'src/main/services/router.js', ok: true }] });
  run(old.id, 'cancelled', 5);
  const failed = runner.createConversation(p.id, 'Publicar a versão nova');
  runner.addMessage(failed.id, 'user', 'Publique a versão nova.');
  runner.addMessage(failed.id, 'assistant', '', { status: 'error', errorKind: 'limite', error: 'Você usou tudo o que a assinatura permite nesta janela de 5 horas. Ela volta às 14:00. Nada foi cobrado.' });
  run(failed.id, 'error', 4);
  db.run('UPDATE conversations SET updated_at = ? WHERE id IN (?, ?)', new Date(Date.now() - 5 * 3600000).toISOString(), old.id, failed.id);
  run(conv.id, 'waiting_answer', 1);
  const second = db.insert('INSERT INTO projects(name, path, created_at, updated_at) VALUES(?, ?, ?, ?)', 'Loja da Ana', path.join(root, 'tools'), new Date().toISOString(), new Date().toISOString());
  const shop = runner.createConversation(second, 'Criar a página de produtos');
  db.run("UPDATE conversations SET updated_at = ? WHERE id = ?", new Date(Date.now() - 3 * 86400000).toISOString(), shop.id);
  const free = projects.list().find((x) => x.general);
  if (free) {
    const chat = runner.createConversation(free.id, 'Controle de estoque da loja');
    runner.addMessage(chat.id, 'user', 'Quero um app para controlar o estoque da loja: produtos, entradas e saídas.', { route: { model: 'sonnet', effort: 'medium', level: 'comum', reason: 'Sonnet · esforço médio' } });
    runner.addMessage(chat.id, 'assistant', 'Dá para fazer um app de desktop simples, que roda sem internet. Como é um projeto novo, ele ganha a pasta dele e eu sigo lá com o que combinamos.', {
      status: 'success', model: 'claude-sonnet-4-6', durationMs: 8200, usage: { input: 6, output: 240, cacheCreate: 14000, cacheRead: 0, ttl1h: true },
      handoff: { action: 'novo', name: 'Controle de Estoque', path: path.join(path.dirname(root), 'controle-estoque'), summary: 'App de desktop para cadastrar produtos, registrar entradas e saídas e avisar quando o estoque baixar.' },
    });
  }
  projects.setActive(p.id);
  scheduler.save({ name: 'Pendências da manhã', action: 'claude', project_id: p.id, prompt: 'Liste as pendências do cérebro e sugira a próxima tarefa, sem alterar nada.', recurrence: 'weekdays', time: '08:00', model: 'auto' });
  scheduler.save({ name: 'Relatório do dia', action: 'relatorio_dia', recurrence: 'daily', time: '18:30' });
  notify.add('tarefa', { title: 'Tarefa concluída', body: 'Ajustar o medidor da janela de uso', level: 'success' });
  notify.add('limite', { title: 'Limite da assinatura próximo', body: 'Informado pelo Claude Code. A janela reinicia às 14:00.', level: 'warn' });
  return p;
}

async function run({ win, dir, svc, app }) {
  fs.mkdirSync(dir, { recursive: true });
  const errors = [];
  win.webContents.on('console-message', function onConsole(e, level, message) {
    const lv = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lv === 'error' || lv === 3 || lv === 'warning' || lv === 2) { errors.push(`[${lv}] ${msg}`); console.log('console:', lv, msg); }
  });
  win.webContents.on('render-process-gone', (_e, d) => { errors.push('render gone: ' + JSON.stringify(d)); console.log('render gone', JSON.stringify(d)); });
  win.webContents.on('unresponsive', () => console.log('renderer unresponsive'));
  win.setContentSize(1440, 900);
  await new Promise((r) => (win.webContents.isLoading() ? win.webContents.once('did-finish-load', r) : r()));
  if (!process.argv.includes('--no-seed')) { seed(svc); await svc.usage.scan(); win.webContents.reload(); await new Promise((r) => win.webContents.once('did-finish-load', r)); }
  await wait(1500);
  const only = (process.argv.find((a) => a.startsWith('--views=')) || '').slice(8);
  const views = only ? only.split(',') : ['overview', 'chat', 'projetos', 'cerebro', 'skills', 'modelos', 'agendador', 'consumo', 'economia', 'notificacoes', 'robo', 'config', 'config?s=mascote'];
  const conv = svc.db.get("SELECT id FROM conversations WHERE title LIKE 'Ajustar%' ORDER BY id DESC LIMIT 1");
  let i = 0;
  for (const v of views) {
    const named = (t) => (svc.db.get('SELECT id FROM conversations WHERE title LIKE ?', `${t}%`) || {}).id;
    const hash = v === 'chat' && conv ? `#/chat?c=${conv.id}` : v === 'pausada' ? `#/chat?c=${named('Revisar')}` : v === 'erro' ? `#/chat?c=${named('Publicar')}` : v === 'livre' ? `#/chat?c=${named('Controle de estoque')}` : v === 'novo' ? '#/chat?novo=1' : `#/${v}`;
    try {
      await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`);
      await wait(1400);
      const img = await win.webContents.capturePage(undefined, { stayHidden: true });
      fs.writeFileSync(path.join(dir, `${String(++i).padStart(2, '0')}-${v.replace(/[^\w-]/g, '_')}.png`), img.toPNG());
    } catch (e) {
      errors.push(`${v}: ${e.message}`); console.log('falha em', v, e.message);
      if (win.webContents.isCrashed()) { win.webContents.reload(); await new Promise((r) => win.webContents.once('did-finish-load', r)); await wait(1200); }
    }
  }
  if (process.argv.includes('--light')) {
    svc.settings.set('ui.theme', 'claro');
    win.webContents.reload(); await new Promise((r) => win.webContents.once('did-finish-load', r)); await wait(1200);
    for (const v of ['overview', 'chat']) {
      await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(v === 'chat' && conv ? `#/chat?c=${conv.id}` : '#/' + v)}`);
      await wait(1300);
      fs.writeFileSync(path.join(dir, `claro-${v}.png`), (await win.webContents.capturePage(undefined, { stayHidden: true })).toPNG());
    }
  }
  fs.writeFileSync(path.join(dir, 'errors.txt'), errors.join('\n') || 'sem erros');
  console.log(`capturas: ${i} · erros no console: ${errors.length}`);
  app.exit(0);
}

module.exports = { run, seed };
