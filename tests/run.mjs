// Testes essenciais da lógica (sem Electron e sem chamar o Claude). Rodar: npm test
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (p) => require(path.join(here, '..', 'src', 'main', p));

let pass = 0; let fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok  ', name); }
  catch (e) { fail++; console.log('  FALHA', name, '\n       ', e.message); }
}
function eq(a, b, msg = '') { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg} esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`); }
function ok(v, msg = 'esperado verdadeiro') { if (!v) throw new Error(msg); }

const { RunState, LineSplitter, TagStream, extractMemories, extractQuestions, extractHandoff, stripTags, describeTool } = src('claude/stream.js');
const { classify, route, localSuggestions } = src('services/router.js');
const { computeNext } = src('services/scheduler.js');
const { parseFrontmatter } = src('services/skills.js');
const { redact, jaccard } = src('util.js');
const { Db } = src('db.js');
const { Settings } = src('services/settings.js');
const { Brain } = src('services/brain.js');
const { Economy } = src('services/economy.js');
const { Skills } = src('services/skills.js');
const { Runner, explainFailure, buildStaticPrompt, buildContext, shouldStartFresh, keepWarmModel, ruleForDenial } = src('claude/runner.js');
const { Projects, scanStructure, isInside } = src('services/projects.js');
const { gitSummary } = src('services/local.js');

function feed(file) {
  const st = new RunState({ root: 'C:\\proj' });
  const sp = new LineSplitter((l) => st.push(JSON.parse(l)));
  sp.feed(fs.readFileSync(path.join(here, 'fixtures', file), 'utf8'));
  sp.flush();
  return st;
}

console.log('stream');
t('lê init, texto, uso e resultado de uma execução real', () => {
  const st = feed('simple.jsonl');
  eq(st.model, 'claude-haiku-4-5-20251001');
  eq(st.apiKeySource, 'none');
  eq(st.finalText(), 'ok');
  ok(st.baseContext > 10000, 'contexto base medido');
  const s = st.summary();
  eq(s.isError, false); ok(s.costUsd > 0); eq(s.usage.ttl1h, true);
  eq(st.rateLimit.rateLimitType, 'five_hour');
});
t('registra skill negada como pedido de autorização', () => {
  const st = feed('denied-skill.jsonl');
  eq(st.denials().length, 1);
  eq(st.denials()[0].tool_name, 'Skill');
  const tool = [...st.tools.values()][0];
  eq(tool.ok, false);
  eq(st.summary().skills, ['animation-vocabulary']);
});
t('texto parcial (stream_event) vira delta', () => {
  const st = new RunState();
  const out = st.push({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Olá' } } });
  eq(out[0], { type: 'delta', text: 'Olá' });
});
t('fases por ferramenta', () => {
  eq(describeTool('Edit', { file_path: 'C:\\proj\\src\\a.js' }, 'C:\\proj').phase, 'editando');
  eq(describeTool('Edit', { file_path: 'C:\\proj\\src\\a.js' }, 'C:\\proj').target, 'src/a.js');
  eq(describeTool('Bash', { command: 'npm test' }).phase, 'executando');
  eq(describeTool('Grep', { pattern: 'foo' }).phase, 'lendo');
});
t('extrai aprendizados e limpa a resposta', () => {
  const r = extractMemories('Feito.\n<claudio-memoria tipo="decisao">Usar node:sqlite</claudio-memoria>');
  eq(r.clean, 'Feito.'); eq(r.items, [{ tipo: 'decisao', text: 'Usar node:sqlite' }]);
});

console.log('router');
const fakeSettings = { get: (k) => ({ 'models.map': { simples: { model: 'haiku', effort: 'low' }, comum: { model: 'sonnet', effort: 'medium' }, complexo: { model: 'opus', effort: 'high' } }, 'models.escalate': true, 'models.defaultModel': 'auto', 'models.defaultEffort': 'auto' }[k]) };
t('classifica pedidos', () => {
  eq(classify('o que faz o arquivo main.js?').level, 'simples');
  eq(classify('corrija o bug do botão de salvar na tela de projetos').level, 'comum');
  eq(classify('quero um sistema de agendamento para minha barbearia').level, 'comum', 'projeto novo não é tarefa simples');
  eq(classify('quais telas o projeto tem?').level, 'simples');
  eq(classify('quero redesenhar a arquitetura do sistema de pagamentos').level, 'complexo');
});
t('regra do projeto vence o automático; manual vence tudo', () => {
  const project = { model_rules: [{ pattern: 'css', model: 'haiku', effort: 'low' }], default_model: 'auto' };
  eq(route('ajuste o css do header', { settings: fakeSettings, project }).model, 'haiku');
  eq(route('ajuste o css do header', { settings: fakeSettings, project, override: { model: 'opus' } }).model, 'opus');
});
t('escala após falha e respeita modelo indisponível', () => {
  eq(route('corrija o erro no login', { settings: fakeSettings, escalate: true }).model, 'opus');
  eq(route('redesenhar a arquitetura', { settings: fakeSettings, unavailable: new Set(['opus']) }).model, 'sonnet');
});
t('sugere atalhos locais', () => {
  eq(localSuggestions('abre a pasta do projeto')[0].id, 'open-folder');
  eq(localSuggestions('git status').map((x) => x.id), ['git-status']);
  eq(localSuggestions('implemente o login com supabase').length, 0);
  eq(localSuggestions('oie valida quantos temos de limite agr da janela de 5h').map((x) => x.id), ['limits'], 'pergunta real que foi ao Haiku e custou US$ 0,15');
  eq(localSuggestions('adicione um limite de caracteres no campo nome').length, 0);
});

console.log('agendador');
t('próxima execução diária, dias úteis, semanal e única', () => {
  const base = new Date(2026, 10, 25, 9, 0).getTime(); // qua 25/11/2026 09:00
  eq(computeNext({ recurrence: 'daily', time: '08:00' }, base).getDate(), 26);
  eq(computeNext({ recurrence: 'daily', time: '10:00' }, base).getHours(), 10);
  const fri = new Date(2026, 10, 27, 9, 0).getTime();
  eq(computeNext({ recurrence: 'weekdays', time: '08:00' }, fri).getDay(), 1);
  eq(computeNext({ recurrence: 'weekly', time: '08:00', days: [0] }, base).getDay(), 0);
  eq(computeNext({ recurrence: 'once', time: '08:00', date: '2026-11-24' }, base), null);
  ok(computeNext({ recurrence: 'interval', interval_min: 30, last_run_at: new Date(base - 10 * 60000).toISOString() }, base).getTime() === base + 20 * 60000);
});

console.log('banco, cérebro e economia');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claudio-test-'));
const db = new Db(path.join(tmp, 't.db')).open();
const settings = new Settings(db);
const now = new Date().toISOString();
const pid = db.insert('INSERT INTO projects(name, path, created_at, updated_at) VALUES(?, ?, ?, ?)', 'Teste', tmp, now, now);
const brain = new Brain(db);
t('cria nota, bloqueia duplicada e guarda versão', () => {
  const a = brain.create(pid, { category: 'decisoes', title: 'Banco local', content: 'Usar SQLite embutido do Electron para não compilar módulo nativo' });
  ok(a.memory);
  const dup = brain.create(pid, { category: 'decisoes', title: 'Banco local', content: 'Usar SQLite embutido do Electron para não compilar módulo nativo' });
  ok(dup.duplicate, 'duplicada detectada');
  brain.update(a.memory.id, { content: 'Usar node:sqlite' });
  eq(brain.versions(a.memory.id).length, 1);
  eq(brain.get(a.memory.id).version, 2);
});
t('recupera só o relevante dentro do orçamento (busca sem acento)', () => {
  brain.create(pid, { category: 'regras', title: 'Sem frameworks', content: 'Nada de React' });
  brain.create(pid, { category: 'problemas', title: 'Impressão térmica', content: 'A configuração da impressora falha no Windows' });
  for (let i = 0; i < 30; i++) brain.create(pid, { category: 'funcionalidades', title: `Tela ${i}`, content: 'x'.repeat(600) + i }, { force: true });
  const r = brain.retrieve(pid, 'corrigir configuracao da impressora', 300);
  ok(r.items.some((m) => m.title === 'Impressão térmica'), 'achou por FTS sem acento');
  ok(r.items.some((m) => m.category === 'regras'), 'levou a regra essencial');
  ok(r.tokens <= 300, 'respeitou orçamento');
  const again = brain.retrieve(pid, 'corrigir configuracao da impressora', 300, r.items.map((m) => m.id));
  ok(!again.items.some((m) => r.items.find((x) => x.id === m.id)), 'não repete o que já foi enviado');
});
t('marca nota que cita arquivo inexistente', () => {
  const m = brain.create(pid, { category: 'arquitetura', title: 'Entrada', content: 'O ponto de entrada é src/nao/existe.js' }).memory;
  ok(/não existe/.test(brain.staleReason(m, tmp)));
});
const economy = new Economy(db, settings);
t('detecta leitura repetida, busca duplicada e verificação repetida', () => {
  const tools = [
    { name: 'Read', input: { file_path: 'C:\\p\\a.js' }, chars: 4000 },
    { name: 'Read', input: { file_path: 'C:\\p\\a.js' }, chars: 4000 },
    { name: 'Grep', input: { pattern: 'x' }, chars: 100 },
    { name: 'Grep', input: { pattern: 'x' }, chars: 100 },
    { name: 'Bash', input: { command: 'npm test' }, chars: 800 },
    { name: 'Bash', input: { command: 'npm test' }, chars: 800 },
    { name: 'Edit', input: { file_path: 'C:\\p\\a.js' }, chars: 10 },
    { name: 'Read', input: { file_path: 'C:\\p\\a.js' }, chars: 4000 },
    { name: 'Bash', input: { command: 'npm test' }, chars: 800 },
    { name: 'Read', input: { file_path: 'C:\\outro\\b.js' }, chars: 400 },
  ];
  const w = economy.analyzeTools(tools, { root: 'C:\\p', dirs: ['C:\\p'] }).map((x) => x.kind);
  eq(w, ['leitura_repetida', 'busca_duplicada', 'verificacao_repetida', 'fora_do_projeto']);
});
t('aprende preço pelo custo informado pelo Claude Code', () => {
  economy.learnPrices({ 'claude-haiku-4-5-20251001': { inputTokens: 10, outputTokens: 50, cacheReadInputTokens: 0, cacheCreationInputTokens: 12036, costUSD: 0.015305 } });
  eq(economy.priceIn('claude-haiku-4-5-20251001'), 1);
});
t('regras de bloqueio de skills por modo', () => {
  const sk = new Skills(db);
  const n = new Date().toISOString();
  db.run("INSERT INTO skills(key, name, source, path, updated_at) VALUES('a','a','usuario','',?), ('b','b','usuario','',?)", n, n);
  db.run("UPDATE skills SET enabled = 0 WHERE key = 'b'");
  eq(sk.denyRules('default', []), ['Skill(b)']);
  eq(sk.denyRules('selected', ['a']), ['Skill(b)']);
  eq(sk.denyRules('selected', ['x']).sort(), ['Skill(a)', 'Skill(b)']);
});

t('seletor mantém o modelo da conversa com cache quente', () => {
  const { Runner } = src('claude/runner.js');
  const sk = new Skills(db);
  const runner = new Runner({ db, settings, skills: sk });
  const n = new Date().toISOString();
  const cid = db.insert("INSERT INTO conversations(project_id, title, claude_session_id, cache_ttl_min, last_context_tokens, created_at, updated_at) VALUES(?, 'c', 'sess', 60, 60000, ?, ?)", pid, n, n);
  db.insert("INSERT INTO runs(conversation_id, project_id, prompt, model_requested, model_used, tools_profile, skill_mode, status, started_at) VALUES(?, ?, 'x', 'sonnet', 'claude-sonnet-4-6', 'edicao', 'none', 'success', ?)", cid, pid, n);
  const project = { id: pid, model_rules: [], default_model: 'auto', default_effort: 'auto', skill_mode: 'inherit', skills: [] };
  const warm = runner.resolveConfig(project, 'o que faz esse arquivo?', {}, runner.conversation(cid));
  eq(warm.route.model, 'sonnet'); eq(warm.route.source, 'cache'); eq(warm.toolsProfile, 'edicao');
  db.run("UPDATE conversations SET updated_at = ? WHERE id = ?", new Date(Date.now() - 2 * 3600e3).toISOString(), cid);
  const cold = runner.resolveConfig(project, 'o que faz esse arquivo?', {}, runner.conversation(cid));
  eq(cold.route.model, 'haiku');
  const manual = runner.resolveConfig(project, 'o que faz esse arquivo?', { model: 'opus' }, runner.conversation(cid));
  eq(manual.route.model, 'opus');
});

t('conta cada chamada à API uma vez (eventos por bloco)', () => {
  const st = new RunState();
  const u = { input_tokens: 2, cache_creation_input_tokens: 100, cache_read_input_tokens: 5000, output_tokens: 9 };
  st.push({ type: 'assistant', message: { id: 'm1', usage: u, content: [{ type: 'text', text: 'a' }] } });
  st.push({ type: 'assistant', message: { id: 'm1', usage: u, content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] } });
  st.push({ type: 'assistant', message: { id: 'm2', usage: { ...u, cache_read_input_tokens: 5100 }, content: [] } });
  st.push({ type: 'assistant', parent_tool_use_id: 't9', message: { id: 'sub', usage: u, content: [] } });
  eq(st.calls.map((c) => c.cr), [5000, 5100]);
});
t('conectores MCP ficam fora por padrão (cache estável)', () => {
  const { Runner } = src('claude/runner.js');
  const runner = new Runner({ db, settings, skills: new Skills(db) });
  const cfg = { route: { model: 'haiku', effort: 'low' }, permissionMode: 'default', toolsProfile: 'leitura', skillMode: 'none', selected: [] };
  const ctx = { project: { path: 'C:\\p', allowed_tools: [] }, dirs: ['C:\\p'] };
  const a = runner.buildArgs(cfg, ctx).args;
  ok(a.includes('--strict-mcp-config') && a.includes('--exclude-dynamic-system-prompt-sections'));
  settings.set('claude.loadMcp', true);
  ok(!runner.buildArgs(cfg, ctx).args.includes('--strict-mcp-config'), 'ligado, não passa a opção');
  settings.set('claude.loadMcp', false);
  const dev = runner.buildArgs({ ...cfg, toolsProfile: 'dev' }, ctx).args;
  eq(dev[dev.indexOf('--tools') + 1], 'Read,Grep,Glob,Edit,Write,Bash,WebFetch,WebSearch');
  const full = runner.buildArgs({ ...cfg, toolsProfile: 'completo' }, ctx).args;
  ok(JSON.parse(full[full.indexOf('--settings') + 1]).permissions.deny.includes('AskUserQuestion'), 'pergunta interativa bloqueada');
});
t('autônomo: não pede nada, mas bloqueia o que não tem volta (medido: git reset --hard volta negado)', () => {
  const { Runner } = src('claude/runner.js');
  const runner = new Runner({ db, settings, skills: new Skills(db) });
  const ctx = { project: { path: 'C:\\p', allowed_tools: [] }, dirs: ['C:\\p'] };
  const a = runner.buildArgs({ route: { model: 'sonnet', effort: 'medium' }, permissionMode: 'bypassPermissions', toolsProfile: 'dev', skillMode: 'none', selected: [] }, ctx).args;
  eq(a[a.indexOf('--permission-mode') + 1], 'bypassPermissions');
  const deny = JSON.parse(a[a.indexOf('--settings') + 1]).permissions.deny;
  ok(deny.includes('Bash(git reset --hard:*)') && deny.includes('Bash(rtk git push --force:*)'), 'irreversíveis negados, com e sem rtk');
  const b = runner.buildArgs({ route: { model: 'sonnet', effort: 'medium' }, permissionMode: 'default', toolsProfile: 'dev', skillMode: 'none', selected: [] }, ctx).args;
  ok(!b.includes('--settings') || !JSON.parse(b[b.indexOf('--settings') + 1]).permissions.deny.includes('Bash(git reset --hard:*)'), 'pedir autorização já pergunta tudo');
  eq(settings.get('economy.defaultPermission'), 'bypassPermissions');
});
t('perfis prontos migram para autônomo e ferramentas de desenvolvimento', () => {
  new Skills(db).seed();
  const rows = db.all('SELECT name, tools_profile, permission_mode FROM profiles WHERE builtin = 1 ORDER BY id');
  ok(rows.length >= 4 && rows.every((r) => r.tools_profile !== 'completo'), 'nenhum com as 26 ferramentas');
  ok(rows.filter((r) => r.permission_mode === 'plan').length === 1 && rows.filter((r) => r.permission_mode === 'bypassPermissions').length === rows.length - 1);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claudio-mig-'));
  const old = new Db(path.join(tmp, 'v1.db')).open();
  old.db.exec('PRAGMA user_version = 1');
  old.insert("INSERT INTO profiles(name, description, skill_mode, model, effort, tools_profile, permission_mode, builtin, created_at) VALUES('Dev', 'Pacote Desenvolvimento, todas as ferramentas.', 'selected', 'auto', 'auto', 'completo', 'default', 1, 'x')");
  old.insert("INSERT INTO profiles(name, description, skill_mode, model, effort, tools_profile, permission_mode, builtin, created_at) VALUES('Meu', 'x', 'none', 'auto', 'auto', 'completo', 'default', 0, 'x')");
  old.migrate();
  eq(old.get("SELECT tools_profile t, permission_mode p, description d FROM profiles WHERE name = 'Dev'"), { t: 'dev', p: 'bypassPermissions', d: 'Pacote Desenvolvimento, ferramentas de desenvolvimento, autônomo.' });
  eq(old.get("SELECT tools_profile t, permission_mode p FROM profiles WHERE name = 'Meu'"), { t: 'completo', p: 'default' }, 'perfil do usuário intacto');
  old.close(); fs.rmSync(tmp, { recursive: true, force: true });
});
t('uso oficial da conta vira o percentual da janela e da semana (resposta real de 26/11)', () => {
  const { Usage } = src('services/usage.js');
  const usage = new Usage(db, settings, economy, null);
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();
  usage.account = { at: new Date().toISOString(), session: { pct: 0.44, resetsAt: soon(2) }, week: { pct: 0.26, resetsAt: soon(100) }, weekOpus: null, weekSonnet: null };
  const w = usage.window();
  eq(w.estimate.basis, 'oficial'); eq(w.estimate.percent, 0.44); eq(w.account.week.pct, 0.26);
  ok(/^Sessão de 5 h: 44% · semana: 26%$/.test(usage.limitsSummary().title));
  usage.account = { ...usage.account, session: { pct: 0.9, resetsAt: soon(-1) } };
  ok(usage.window().account.session === null, 'janela que já reiniciou não conta');
  usage.account = { ...usage.account, at: new Date(Date.now() - 3600000).toISOString() };
  ok(usage.window().account === null, 'leitura velha não conta');
  usage.accountError = 'login';
  ok(/expirou/.test(usage.limitsSummary().output));
});
t('perguntas de alinhamento viram opções (formato real devolvido pelo Sonnet)', () => {
  const r = extractQuestions('Preciso alinhar.\n\n<claudio-pergunta titulo="Estilo visual?">\n- Escuro (recomendado)\n- Claro\n</claudio-pergunta>\n<claudio-pergunta>\nQual o nome?\n1. Placeholder\n2. Já tenho\n</claudio-pergunta>\n<claudio-pergunta titulo="Vazia"></claudio-pergunta>');
  eq(r.clean, 'Preciso alinhar.');
  eq(r.questions, [
    { title: 'Estilo visual?', options: [{ label: 'Escuro', recommended: true }, { label: 'Claro', recommended: false }] },
    { title: 'Qual o nome?', options: [{ label: 'Placeholder', recommended: false }, { label: 'Já tenho', recommended: false }] },
    { title: 'Vazia', options: [] }], 'pergunta sem opções vira resposta livre, não some');
  eq(extractQuestions('Feito.').questions, []);
});
t('perguntas: tolera os desvios de formato do modelo', () => {
  const one = (txt) => { const r = extractQuestions(txt); eq(r.questions.length, 1, `"${txt.slice(0, 40)}": quantidade`); eq(r.clean, '', 'texto limpo'); return r.questions[0]; };
  eq(one('<claudio-pergunta titulo="Usar "Kanban" ou lista?">\n- Lista\n- Kanban\n</claudio-pergunta>').title, 'Usar "Kanban" ou lista?', 'aspas dentro do título');
  eq(one('<claudio-pergunta titulo="Login > painel?">\n- Sim\n- Não\n</claudio-pergunta>').title, 'Login > painel?', '">" no título');
  eq(one("<claudio-pergunta título='Tema?'>\n- A\n</claudio-pergunta>").title, 'Tema?', 'aspas simples e acento');
  eq(one('<claudio-pergunta titulo=“Tema?”>\n- A\n</claudio-pergunta>').title, 'Tema?', 'aspas curvas');
  eq(one('```xml\n<claudio-pergunta titulo="Tema?">\n- A\n- B\n</claudio-pergunta>\n```').options.length, 2, 'embrulhada em bloco de código');
  eq(one('<claudio-pergunta titulo="Tema?">\n- **Escuro** — cansa menos (recomendado)\n- Claro\n- Outro (me diga qual)\n</claudio-pergunta>').options,
    [{ label: 'Escuro', desc: 'cansa menos', recommended: true }, { label: 'Claro', recommended: false }], 'negrito, explicação e "Outro" fora');
  eq(one('<claudio-pergunta titulo="Tema?">\n1) Escuro (opção recomendada)\n   Cansa menos\n2) Claro\n</claudio-pergunta>').options[0], { label: 'Escuro', desc: 'Cansa menos', recommended: true }, 'explicação na linha de baixo');
  eq(one('<claudio-pergunta titulo="Equipe?">\n- Só 1 (o dono)\n- 2 a 5 pessoas (recomendado para equipe)\n- Mais de 5 (não recomendado)\n</claudio-pergunta>').options.map((o) => [o.label, o.recommended]),
    [['Só 1 (o dono)', false], ['2 a 5 pessoas', true], ['Mais de 5 (não recomendado)', false]], 'recomendação com ressalva (saída real do Sonnet)');
  const cut = extractQuestions('Oi.\n<claudio-pergunta titulo="A?">\n- 1a\n- 1b\n<claudio-pergunta titulo="B?">\n- 2a\n- 2b\n\nAguardo você.');
  eq(cut.questions.map((q) => [q.title, q.options.length]), [['A?', 2], ['B?', 2]], 'blocos sem fechar');
  eq(cut.clean, 'Oi.\nAguardo você.');
  const doc = 'Use `<claudio-pergunta titulo="X">` assim:\n\n```\nExemplo:\n<claudio-pergunta titulo="X">\n- a\n</claudio-pergunta>\n```';
  eq(extractQuestions(doc), { clean: doc, questions: [] }, 'exemplo em código não vira pergunta');
  eq(extractQuestions(Array.from({ length: 6 }, (_, i) => `<claudio-pergunta titulo="P${i}?">\n- a\n</claudio-pergunta>`).join('\n')).questions.length, 4, 'no máximo 4');
  eq(stripTags('Feito.\n<claudio-memoria tipo="regra">x</claudio-memoria>'), 'Feito.');
});
t('texto ao vivo nunca mostra as tags, com qualquer corte do stream', () => {
  const raw = 'Antes: a < b.\n\n<claudio-pergunta titulo="Estilo?">\n- Escuro (recomendado)\n- Claro\n</claudio-pergunta>\nFim <b>.\n<claudio-memoria tipo="regra">segredo</claudio-memoria>';
  for (const size of [1, 2, 3, 7, 16, 999]) {
    const ts = new TagStream(); let out = ''; let closed = 0;
    for (let i = 0; i < raw.length; i += size) { const r = ts.feed(raw.slice(i, i + size)); out += r.text; closed += r.closed; ok(!/claudio|Escuro|segredo/.test(out), `vazou com pedaços de ${size}: ${out}`); }
    eq(out, 'Antes: a < b.\n\n\nFim <b>.\n', `pedaços de ${size}`); eq(closed, 1);
  }
});
t('stream avisa cada pergunta pronta e muda a fase', () => {
  const st = new RunState(); const seen = [];
  const raw = 'Duas escolhas.\n<claudio-pergunta titulo="A?">\n- x\n- y\n</claudio-pergunta>\n<claudio-pergunta titulo="B?">\n- z\n</claudio-pergunta>';
  for (const c of raw) for (const u of st.push({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: c } } })) if (u.type === 'questions') seen.push(u.questions.length);
  eq(seen, [1, 2]); eq(st.phase, 'perguntando'); ok(!st.liveText.includes('claudio'));
  const out = st.push({ type: 'assistant', message: { id: 'm', content: [{ type: 'text', text: raw }] } });
  eq(out.find((u) => u.type === 'text').text, 'Duas escolhas.'); eq(out.find((u) => u.type === 'questions').questions.length, 2);
  eq(extractQuestions(st.finalText()).questions.length, 2, 'texto original preservado para o fim');
});
t('mede cache perdido chamada a chamada (números reais) e ignora execução saudável', () => {
  const fake = (calls) => ({ summary: () => ({ skills: [], usage: { input: 0, cacheCreate: 0, cacheRead: 0, output: 0 }, costUsd: 0, numTurns: calls.length }),
    model: 'opus', tools: new Map(), baseContext: calls[0].ctx, calls });
  const run = { id: null, project_id: pid, model_requested: 'opus', route_source: 'manual', skill_mode: 'selected', tools_profile: 'completo' };
  const count = () => db.get("SELECT COUNT(*) n, COALESCE(SUM(tokens), 0) t FROM economy_events WHERE kind = 'cache_perdido'");
  const before = count();
  economy.recordRun(run, fake([{ cr: 15229, cc: 101, ctx: 15330 }, { cr: 15330, cc: 171, ctx: 15501 }]), { warmContext: 15250 });
  eq(count().n, before.n, 'saudável não gera alerta');
  // Sessão 1981fdaf, 10:13:16–10:13:29: as duas primeiras chamadas regravaram tudo.
  economy.recordRun(run, fake([{ cr: 12002, cc: 121412, ctx: 133962 }, { cr: 12771, cc: 122190, ctx: 135509 }, { cr: 135509, cc: 600, ctx: 136109 }]), { warmContext: 130558 });
  const after = count();
  eq(after.n, before.n + 1);
  eq(after.t - before.t, (130558 - 12002) + (133962 - 12771));
});

console.log('diversos');
t('frontmatter de skill (bloco e aspas)', () => {
  const fm = parseFrontmatter('---\nname: foo\ndescription: >\n  linha um\n  linha dois\nlicense: MIT\n---\ncorpo');
  eq(fm.name, 'foo'); eq(fm.description, 'linha um linha dois');
  eq(parseFrontmatter('---\nname: "bar"\ndescription: "Faz x"\n---').description, 'Faz x');
});
t('oculta credenciais em logs', () => {
  ok(!redact('erro sk-ant-api03-abcdefghijklmnop').includes('abcdefgh'));
  ok(!redact('Authorization: Bearer abcdefghijklmnopqrstuv').includes('abcdefghijklmnop'));
});
t('contexto do projeto traz regras de diretório e estrutura; system prompt é igual entre projetos', () => {
  const c = buildContext({ project: { name: 'X', path: 'C:\\x', structure: 'src/ (3)', stack: 'Node.js' }, dirs: ['C:\\x', 'D:\\libs'], memories: [], skillsHint: '' });
  ok(c.includes('C:\\x') && c.includes('D:\\libs') && c.includes('src/ (3)') && c.startsWith('<claudio-contexto>'));
  const sp = buildStaticPrompt({ language: 'pt-BR', autoLearn: true });
  ok(sp.includes('português') && sp.includes('claudio-memoria') && !sp.includes('C:\\x'), 'nada específico do projeto no system prompt');
  eq(buildStaticPrompt({ language: 'pt-BR', autoLearn: true }), sp);
  const lean = buildStaticPrompt({ language: 'pt-BR', autoLearn: true, lean: true });
  ok(lean.includes('até 3 linhas') && !sp.includes('até 3 linhas'), 'respostas enxutas só quando ligado');
  for (const x of [lean, sp]) ok(x.includes('ANTES de criar') && x.includes('<claudio-pergunta titulo="Pergunta curta e clara?">\n- Opção recomendada (recomendado)'), 'pergunta de alinhamento vale nos dois modos');
});
t('conversa fria e grande começa sessão nova; quente, pequena ou autorização não', () => {
  const st = { get: (k) => ({ 'economy.freshWhenCold': true, 'economy.freshColdTokens': 40000 })[k] };
  ok(shouldStartFresh({ resumeId: 's', warm: false, lastContext: 112218, extraAllowed: [], settings: st }));
  ok(!shouldStartFresh({ resumeId: 's', warm: true, lastContext: 112218, extraAllowed: [], settings: st }), 'quente');
  ok(!shouldStartFresh({ resumeId: 's', warm: false, lastContext: 20000, extraAllowed: [], settings: st }), 'pequena');
  ok(!shouldStartFresh({ resumeId: 's', warm: false, lastContext: 112218, extraAllowed: ['Write'], settings: st }), 'autorização');
  ok(!shouldStartFresh({ resumeId: 's', warm: false, lastContext: 112218, extraAllowed: [], settings: st, answering: true }), 'resposta às perguntas');
  ok(!shouldStartFresh({ resumeId: null, warm: false, lastContext: 112218, extraAllowed: [], settings: st }), 'sem sessão');
});
t('mantém o modelo quente só quando trocar sairia mais caro e nunca segura upgrade', () => {
  ok(keepWarmModel({ lastFam: 'opus', next: 'haiku', level: 'simples', context: 120000 }), 'Opus com 120 mil: reler compensa');
  ok(!keepWarmModel({ lastFam: 'opus', next: 'haiku', level: 'simples', context: 20000 }), 'Opus com 20 mil: Haiku sai mais barato');
  ok(!keepWarmModel({ lastFam: 'haiku', next: 'opus', level: 'complexo', context: 120000 }), 'upgrade passa');
  ok(keepWarmModel({ lastFam: 'opus', next: 'sonnet', level: 'comum', context: 60000 }));
});
t('regra de autorização a partir da negação', () => {
  eq(ruleForDenial({ tool_name: 'Bash', tool_input: { command: 'npm test' } }), 'Bash(npm test)');
  eq(ruleForDenial({ tool_name: 'Write', tool_input: { file_path: 'a' } }), 'Write');
  eq(ruleForDenial({ tool_name: 'Skill', tool_input: { skill: 'x' } }), null);
});
t('estrutura ignora node_modules e mede caminhos', () => {
  fs.mkdirSync(path.join(tmp, 'node_modules', 'x'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src', 'a.js'), '');
  const s = scanStructure(tmp);
  ok(s.includes('src/') && !s.includes('node_modules'));
  ok(isInside(path.join(tmp, 'src'), tmp) && !isInside('C:\\outro', tmp));
});
t('similaridade de texto', () => { ok(jaccard('usar sqlite local no app', 'usar sqlite local no aplicativo') > 0.5); });

// ---------- fluxo completo com um Claude de mentira ----------
t('resumo do git em português', () => {
  eq(gitSummary({ output: '## main...origin/main [ahead 2, behind 1]\n M src/a.js\n?? café.txt\nUU b.js' }), { ok: true, branch: 'main', ahead: 2, behind: 1, count: 3, files: [{ state: 'alterado', path: 'src/a.js' }, { state: 'novo', path: 'café.txt' }, { state: 'em conflito', path: 'b.js' }] });
  eq(gitSummary({ output: '## No commits yet on master' }).branch, 'master'); eq(gitSummary({ output: 'Esta pasta não é um repositório git.' }).ok, false);
});
t('projetos: última conversa com status, ativo padrão e modo econômico que volta ao perfil anterior', () => {
  const d = new Db(path.join(tmp, 'projetos.db')).open(); const pr = new Projects(d, new Settings(d)); new Skills(d).seed(); const at = (h) => new Date(Date.UTC(2026, 0, 1, h)).toISOString();
  for (const [n, h] of [['antigo', 1], ['recente', 2]]) d.run('INSERT INTO projects(name, path, created_at, updated_at) VALUES(?, ?, ?, ?)', n, tmp + n, at(h), at(h));
  const id = pr.active().id; eq(pr.active().name, 'recente', 'sem projeto ativo salvo, usa o mais recente');
  const conv = (title, h, extra = {}) => d.insert('INSERT INTO conversations(project_id, title, kind, archived, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?)', id, title, extra.kind || 'chat', extra.archived || 0, at(h), at(h));
  const c = conv('Página inicial', 3); conv('Rotina', 5, { kind: 'agendada' }); conv('Guardada', 6, { archived: 1 });
  d.run("INSERT INTO runs(conversation_id, project_id, status, started_at) VALUES(?, ?, 'waiting_answer', ?)", c, id, at(3));
  const p = pr.list().find((x) => x.id === id); eq([p.last_conversation_title, p.last_conversation_status], ['Página inicial', 'waiting_answer']);
  const custom = d.insert("INSERT INTO profiles(name, created_at) VALUES('Meu', '2026')"); pr.update(id, { profile_id: custom });
  pr.toggleEconomy(id); eq(pr.get(id).profile_id, pr.ecoProfileId()); pr.toggleEconomy(id); eq(pr.get(id).profile_id, custom);
  d.close();
});
console.log('conversa de ponta a ponta');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const usageEv = { input_tokens: 5, cache_creation_input_tokens: 900, cache_read_input_tokens: 12000, output_tokens: 50 };
const initEv = (id) => ({ type: 'system', subtype: 'init', session_id: id, model: 'claude-opus-5-5', apiKeySource: 'none' });
const say = (text, id = 'm') => ({ type: 'assistant', message: { id, usage: usageEv, content: [{ type: 'text', text }] } });
const done = (id) => ({ type: 'result', is_error: false, num_turns: 1, session_id: id, total_cost_usd: 0.01, result: '', usage: usageEv, permission_denials: [] });
const ASK = 'Duas escolhas mudam o resultado.\n<claudio-pergunta titulo="Estilo?">\n- Escuro (recomendado)\n- Claro\n</claudio-pergunta>\n<claudio-pergunta titulo="Público?">\n- Equipe\n- Clientes\n</claudio-pergunta>';
function harness() {
  const calls = []; const replies = [];
  const cli = { launcher: {}, spawn(args) {
    const proc = new EventEmitter(); proc.pid = 0; proc.stdout = new PassThrough(); proc.stderr = new PassThrough(); proc.stdin = new PassThrough();
    const call = { args, proc, input: '', arg: (n) => args[args.indexOf(n) + 1] }; calls.push(call);
    proc.stdin.on('data', (d) => { call.input += d; });
    const r = replies.shift();
    setTimeout(() => {
      for (const ev of r.events || []) proc.stdout.write(JSON.stringify(ev) + '\n');
      if (r.stderr) proc.stderr.write(r.stderr);
      if (!r.hang) setTimeout(() => proc.emit('close', r.code || 0), 5);
    }, 5);
    return proc;
  } };
  const notes = [];
  const runner = new Runner({ db, settings, cli, projects: new Projects(db, settings), brain, skills: new Skills(db), economy, notify: { add: (k, n) => notes.push({ k, ...n }) },
    usage: { scan: async () => ({}), refreshAccount: async () => null, todayCost: () => 0, recordRateLimit: () => null } });
  const events = []; runner.on('event', (e) => events.push(e));
  const finished = () => new Promise((r) => runner.once('finished', r));
  const run = async (reply, fn) => { replies.push(...[].concat(reply)); const w = finished(); await fn(); return w; };
  return { runner, calls, notes, events, run };
}
async function ta(name, fn) { try { await fn(); pass++; console.log('  ok  ', name); } catch (e) { fail++; console.log('  FALHA', name, '\n       ', e.message); } }
const lastMsg = (cid, role) => { const m = db.get('SELECT * FROM messages WHERE conversation_id = ? AND role = ? ORDER BY id DESC LIMIT 1', cid, role); return m && { ...m, meta: JSON.parse(m.meta) }; };

await ta('pergunta → clique → constrói na mesma sessão e no mesmo modelo', async () => {
  const x = harness(); let cid;
  const f = await x.run({ events: [initEv('s1'), say(ASK), done('s1')] }, async () => { cid = (await x.runner.start({ projectId: pid, prompt: 'quero redesenhar a arquitetura do sistema do zero' })).conversationId; });
  eq(f.status, 'waiting_answer'); eq(x.calls[0].arg('--model'), 'opus');
  eq(x.runner.conversation(cid).last_status, 'waiting_answer');
  ok(x.notes.some((n) => n.title === 'O Claude tem 2 perguntas para você'), 'aviso de pergunta');
  const a = lastMsg(cid, 'assistant'); eq(a.content, 'Duas escolhas mudam o resultado.'); eq(a.meta.questions.length, 2);
  db.run('UPDATE conversations SET updated_at = ?, last_context_tokens = 90000 WHERE id = ?', new Date(Date.now() - 5 * 3600e3).toISOString(), cid); // respondeu horas depois
  const f2 = await x.run({ events: [initEv('s1'), say('Pronto.'), done('s1')] }, () => x.runner.answer(cid, { answers: ['Claro', null], note: 'Use a logo azul' }));
  eq(f2.status, 'success');
  const c = x.calls[1];
  eq(c.arg('--resume'), 's1', 'mesma sessão mesmo com o cache frio'); eq(c.arg('--model'), 'opus', 'não cai para o Haiku'); eq(c.arg('--effort'), 'high');
  ok(c.input.includes('- Estilo? → Claro') && c.input.includes('- Público? → Decida você') && c.input.includes('Use a logo azul') && c.input.includes('sem novas perguntas'), c.input);
  const u = lastMsg(cid, 'user'); eq(u.meta.answers, [{ title: 'Estilo?', answer: 'Claro' }, { title: 'Público?', answer: '' }]); ok(!u.content.includes('sem novas perguntas'), 'o usuário não vê a instrução interna');
  eq(u.meta.route.source, 'auto');
  let err = ''; try { await x.runner.answer(cid, { answers: ['Escuro'] }); } catch (e) { err = e.message; } ok(/já foram respondidas/.test(err), 'clique duplo não dispara outra tarefa');
});
await ta('responder escrevendo também mantém o modelo; escolha manual vence', async () => {
  const x = harness(); let cid;
  await x.run({ events: [initEv('s2'), say(ASK), done('s2')] }, async () => { cid = (await x.runner.start({ projectId: pid, prompt: 'redesenhar a arquitetura do zero' })).conversationId; });
  await x.run({ events: [initEv('s2'), say(ASK), done('s2')] }, () => x.runner.start({ projectId: pid, conversationId: cid, prompt: 'escuro, para a equipe', options: { model: 'auto', effort: 'auto', skillMode: 'inherit', toolsProfile: null } }));
  eq(x.calls[1].arg('--model'), 'opus');
  await x.run({ events: [initEv('s2'), say('ok'), done('s2')] }, () => x.runner.start({ projectId: pid, conversationId: cid, prompt: 'escuro', options: { model: 'sonnet' } }));
  eq(x.calls[2].arg('--model'), 'sonnet');
});
await ta('responder só com as próprias palavras não vira "decida você"', async () => {
  const x = harness(); let cid;
  await x.run({ events: [initEv('s9'), say(ASK), done('s9')] }, async () => { cid = (await x.runner.start({ projectId: pid, prompt: 'redesenhar a arquitetura do zero' })).conversationId; });
  await x.run({ events: [initEv('s9'), say('Pronto.'), done('s9')] }, () => x.runner.answer(cid, { answers: [null, null], note: 'escuro, e é para os clientes' }));
  const sent = x.calls[1].input; ok(sent.includes('escuro, e é para os clientes') && !sent.includes('Decida você') && sent.includes('sem novas perguntas'), sent);
  const u = lastMsg(cid, 'user'); eq(u.content, 'escuro, e é para os clientes'); eq(u.meta.answers, []);
});
await ta('pausar guarda a sessão e continuar retoma dela', async () => {
  const x = harness(); let r;
  const f = await x.run({ hang: true, events: [initEv('s3'), say('Comecei.')] }, async () => {
    r = await x.runner.start({ projectId: pid, prompt: 'crie o módulo de pagamentos' });
    await new Promise((ok) => setTimeout(ok, 40));
    eq(x.runner.snapshot(r.conversationId)[0].steps, [{ kind: 'text', text: 'Comecei.' }], 'tela reaberta recebe o que já saiu');
    await x.runner.cancel(r.runId); x.calls[0].proc.emit('close', 1);
  });
  eq(f.status, 'cancelled'); eq(x.runner.conversation(r.conversationId).claude_session_id, 's3');
  await x.run({ events: [initEv('s3'), say('Fim.'), done('s3')] }, () => x.runner.resume(r.conversationId));
  eq(x.calls[1].arg('--resume'), 's3'); eq(x.calls[1].arg('--model'), x.calls[0].arg('--model')); eq(lastMsg(r.conversationId, 'system').content, 'Continuar de onde parou');
});
await ta('sessão apagada pelo Claude Code: recomeça sozinho com resumo (saída real do CLI)', async () => {
  const x = harness(); let cid;
  await x.run({ events: [initEv('velha'), say('Fiz a tela de login.'), done('velha')] }, async () => { cid = (await x.runner.start({ projectId: pid, prompt: 'crie a tela de login' })).conversationId; });
  const gone = 'No conversation found with session ID: velha';
  await x.run([{ code: 1, stderr: gone, events: [{ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 0, session_id: 'falsa', usage: {}, errors: [gone] }] }, { events: [initEv('nova'), say('Ajustei.'), done('nova')] }],
    () => x.runner.start({ projectId: pid, conversationId: cid, prompt: 'ajuste a cor do botão' }));
  eq(x.calls.length, 3); ok(!x.calls[2].args.includes('--resume')); ok(x.calls[2].input.includes('Fiz a tela de login.') && x.calls[2].input.includes('ajuste a cor do botão'));
  eq(x.runner.conversation(cid).claude_session_id, 'nova'); eq(db.get("SELECT COUNT(*) n FROM messages WHERE conversation_id = ? AND role = 'user'", cid).n, 2, 'pedido não duplica');
});
await ta('tarefa interrompida por queda do app volta como pausada', async () => {
  const x = harness(); const c = x.runner.createConversation(pid, 'caiu');
  db.insert("INSERT INTO runs(conversation_id, project_id, session_id, status, started_at) VALUES(?, ?, 's9', 'running', ?)", c.id, pid, now);
  x.runner.recoverInterrupted();
  const r = x.runner.conversation(c.id); eq(r.last_status, 'cancelled'); eq(r.claude_session_id, 's9');
});
await ta('texto ao vivo chega agrupado e sem tags', async () => {
  const x = harness(); const d = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
  await x.run({ events: [initEv('s5'), ...'Olá mundo <claudio-memoria>x</claudio-memoria>'.split('').map(d), say('Olá mundo'), done('s5')] }, () => x.runner.start({ projectId: pid, prompt: 'oi' }));
  const deltas = x.events.filter((e) => e.type === 'delta'); ok(deltas.length <= 3, `${deltas.length} eventos`); eq(deltas.map((e) => e.text).join('').trim(), 'Olá mundo');
});
console.log('conversa livre');
t('lê a ida para um projeto (novo, existente e tag que se fecha sozinha) e tira do texto', () => {
  const novo = extractHandoff('Combinado.\n<claudio-projeto acao="novo" nome="Controle de Estoque" pasta="C:\\Users\\x\\Projetos\\estoque\\">App de estoque com **SQLite**</claudio-projeto>');
  eq(novo.clean, 'Combinado.'); eq(novo.handoff, { action: 'novo', name: 'Controle de Estoque', path: 'C:\\Users\\x\\Projetos\\estoque', summary: 'App de estoque com SQLite' });
  const cont = extractHandoff('Isso é do CLAUDIO.\n<claudio-projeto ação="continuar" id="7" />\nDepois do clique eu sigo lá.');
  eq(cont.handoff, { action: 'continuar', projectId: 7, summary: '' }); eq(cont.clean, 'Isso é do CLAUDIO.\n\nDepois do clique eu sigo lá.', 'tag sozinha não engole o texto seguinte');
  eq(extractHandoff('<claudio-projeto acao="novo" nome="X">sem pasta</claudio-projeto>').handoff, null, 'sem pasta não vale');
  eq(extractHandoff('<claudio-projeto acao="continuar" id="abc">x</claudio-projeto>').handoff, null, 'id inválido não vale');
  eq(stripTags('a <claudio-projeto acao="continuar" id="2">b</claudio-projeto> c'), 'a  c');
  const ts = new TagStream(); let shown = '';
  for (const ch of 'Vou seguir. <claudio-projeto acao="continuar" id="2"/> Fim.') shown += ts.feed(ch).text;
  eq(shown, 'Vou seguir.  Fim.', 'ao vivo a tag não pisca');
});
t('contexto da conversa livre: lista os projetos, ensina a tag e protege o sistema', () => {
  const c = buildContext({ project: { name: 'Conversa livre', path: 'C:\\dados\\geral', general: true }, dirs: ['C:\\dados\\geral'], memories: [], skillsHint: '',
    others: [{ id: 3, name: 'CLAUDIO', path: 'C:\\p\\CLAUDIO', stack: 'Node.js, Electron' }], newRoot: 'C:\\p' });
  ok(c.startsWith('<claudio-contexto>') && c.includes('id 3: CLAUDIO — C:\\p\\CLAUDIO (Node.js, Electron)'), c);
  ok(c.includes('acao="continuar" id="ID"') && c.includes('pasta="C:\\p\\nome-do-projeto"'), 'as duas formas da tag');
  ok(c.includes('Nunca desative o antivírus') && c.includes('pergunte no formato de pergunta de alinhamento'), 'mexer no sistema só com escolha do usuário');
  ok(!c.includes('Trabalhe apenas no diretório principal'), 'sem a regra de pasta única dos projetos');
});
const generalOf = (d, s) => { const pr = new Projects(d, s); return { pr, g: pr.ensureGeneral(path.join(tmp, 'geral')) }; };
t('conversa livre: criada uma vez, sempre primeira, não sai e só cria projeto em pasta segura', () => {
  const { pr, g } = generalOf(db, settings);
  ok(g.general && fs.existsSync(g.path)); eq(pr.ensureGeneral(path.join(tmp, 'outra')).id, g.id, 'não duplica');
  eq(pr.list()[0].id, g.id);
  let err = ''; try { pr.remove(g.id); } catch (e) { err = e.message; } ok(/não pode ser removida/.test(err));
  eq(pr.newProjectRoot(), path.dirname(tmp), 'ao lado dos projetos que já existem');
  eq(pr.checkNewPath(path.join(tmp, 'app-novo')), path.join(tmp, 'app-novo'));
  for (const bad of ['', 'relativo\\app', 'C:\\Windows\\System32\\app', os.homedir()]) { let e = null; try { pr.checkNewPath(bad); } catch (x) { e = x; } ok(e, `recusa ${bad || '(vazio)'}`); }
  const made = pr.openAt(path.join(tmp, 'app-novo'), 'App Novo'); ok(made.created && fs.existsSync(made.project.path)); eq(made.project.name, 'App Novo');
  eq(pr.openAt(path.join(tmp, 'app-novo'), 'Outro nome').project.id, made.project.id, 'pasta já cadastrada reaproveita o projeto');
});
await ta('conversa livre propõe projeto novo → um clique cria a pasta e continua lá com o resumo', async () => {
  const x = harness(); const { g } = generalOf(db, settings); let cid;
  const dir = path.join(tmp, 'estoque');
  const said = `Pela conversa, é um app novo.\n<claudio-projeto acao="novo" nome="Estoque" pasta="${dir}">App de estoque para a loja</claudio-projeto>`;
  const f = await x.run({ events: [initEv('g1'), say(said), done('g1')] }, async () => { cid = (await x.runner.start({ projectId: g.id, prompt: 'quero um app para controlar o estoque da loja' })).conversationId; });
  eq(f.status, 'success');
  ok(x.calls[0].input.includes('Modo: conversa livre') && x.calls[0].input.includes(`id ${pid}: Teste`), 'contexto livre com a lista de projetos');
  const a = lastMsg(cid, 'assistant'); eq(a.content, 'Pela conversa, é um app novo.'); eq(a.meta.handoff.path, dir);
  ok(x.notes.some((n) => n.title === 'Pronto para seguir no projeto Estoque'));
  const r = await x.run({ events: [initEv('p1'), say('Comecei.'), done('p1')] }, async () => { Object.assign(x, { r: await x.runner.handoff(cid, { messageId: a.id }) }); });
  eq(r.status, 'success'); ok(x.r.created && fs.existsSync(dir), 'pasta criada');
  const moved = x.runner.conversation(x.r.conversationId); const target = x.runner.projects.get(moved.project_id);
  eq([target.name, target.path, target.general], ['Estoque', dir, false]); eq(settings.get('app.activeProjectId'), target.id);
  const sent = x.calls[1].input; ok(sent.includes('quero um app para controlar o estoque') && sent.includes('App de estoque para a loja') && sent.includes('Projeto ativo: Estoque'), sent);
  eq(lastMsg(cid, 'assistant').meta.handoff.done.conversationId, x.r.conversationId, 'cartão vira "continua no projeto"');
  eq((await x.runner.handoff(cid, { messageId: a.id })).already, true, 'clique duplo não cria outra');
  let err = ''; try { await x.runner.handoff(x.r.conversationId, { projectId: pid }); } catch (e) { err = e.message; } ok(/Só a conversa livre/.test(err), 'conversa de projeto não muda de projeto');
});
await ta('continuar em projeto existente: só vale id que existe; conversa de projeto ignora a tag', async () => {
  const x = harness(); const { g } = generalOf(db, settings); let cid;
  await x.run({ events: [initEv('g2'), say(`É do projeto Teste.\n<claudio-projeto acao="continuar" id="${pid}">Corrigir o login</claudio-projeto>`), done('g2')] }, async () => { cid = (await x.runner.start({ projectId: g.id, prompt: 'o login do Teste quebrou' })).conversationId; });
  eq(lastMsg(cid, 'assistant').meta.handoff, { action: 'continuar', projectId: pid, summary: 'Corrigir o login', name: 'Teste' });
  let c2;
  await x.run({ events: [initEv('g3'), say('Hm.\n<claudio-projeto acao="continuar" id="99999">x</claudio-projeto>'), done('g3')] }, async () => { c2 = (await x.runner.start({ projectId: g.id, prompt: 'e o outro?' })).conversationId; });
  eq(lastMsg(c2, 'assistant').meta.handoff, undefined, 'projeto inexistente não vira botão');
  let c3;
  await x.run({ events: [initEv('p3'), say('Feito.\n<claudio-projeto acao="continuar" id="1">x</claudio-projeto>'), done('p3')] }, async () => { c3 = (await x.runner.start({ projectId: pid, prompt: 'ajuste' })).conversationId; });
  const m = lastMsg(c3, 'assistant'); eq([m.content, m.meta.handoff], ['Feito.', undefined]);
});
t('falhas viram português claro com o botão certo', () => {
  for (const [txt, kind] of [['Not logged in · Please run /login', 'login'], ["You've hit your session limit", 'limite'], ['API Error: 529 overloaded_error', 'servidor'], ['getaddrinfo ENOTFOUND api.anthropic.com', 'conexao'], ['Prompt is too long', 'conversa_longa'], ['xyz', 'outro']]) eq(explainFailure(txt, 1).kind, kind, txt);
  eq(explainFailure('erro ao criar a tela de login', 1).kind, 'outro', 'falar de login não é falha de login');
});

console.log('robô');
const throws = (f) => { let e = null; try { f(); } catch (x) { e = x; } ok(e, 'deveria recusar'); };
const dates = await import('../src/renderer/js/pet/dates.js'); const mind = await import('../src/renderer/js/pet/mind.js');
const at = (s) => { const [d, m, y, h = 12] = s.split(/[/ ]/).map(Number); return new Date(y, m - 1, d, h); };
const dm = (dt) => `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
const dateOf = (id, y) => dm(dates.eventsOf(y).find((x) => x.id === id).date);
t('datas móveis do Brasil batem com o calendário oficial', () => {
  for (const [id, y, want] of [['pascoa', 2026, '05/04'], ['pascoa', 2027, '28/03'], ['pascoa', 2038, '25/04'], ['sextasanta', 2026, '03/04'], ['carnaval', 2026, '17/02'], ['carnaval', 2027, '09/02'], ['corpus', 2026, '04/06'], ['corpus', 2027, '27/05'],
    ['maes', 2026, '10/05'], ['maes', 2027, '09/05'], ['pais', 2026, '09/08'], ['pais', 2027, '08/08'], ['blackfriday', 2026, '27/11'], ['blackfriday', 2027, '26/11'], ['programador', 2026, '13/09'], ['programador', 2028, '12/09'], ['primavera', 2026, '22/09'], ['primavera', 2027, '23/09']]) eq(dateOf(id, y), want, `${id} ${y}`);
});
t('feriados nacionais são os dez previstos em lei', () => { eq(dates.eventsOf(2026).filter((x) => x.holiday).map((x) => dm(x.date)).sort((a, b) => a.slice(3).localeCompare(b.slice(3)) || a.localeCompare(b)), ['01/01', '03/04', '21/04', '01/05', '07/09', '12/10', '02/11', '15/11', '20/11', '25/12']); });
t('a data certa vale no dia certo, inclusive na virada do ano', () => {
  const on = (s, b) => { const e = dates.eventOn(at(s), b); return e && `${e.id}${e.isDay ? '!' : ''}`; };
  eq(on('30/11/2026'), null); eq(on('01/12/2026'), 'natal'); eq(dates.eventOn(at('13/12/2026')).daysLeft, 12); eq(on('25/12/2026'), 'natal!'); eq(on('26/12/2026'), 'fimdeano!'); eq(on('31/12/2026'), 'anonovo'); eq(on('01/01/2027'), 'anonovo!'); eq(on('02/01/2027'), null);
  eq(on('14/02/2026'), 'carnaval!', 'sábado de Carnaval já é folia'); eq(on('18/02/2026'), null, 'quarta de cinzas acabou'); eq(on('13/06/2026'), 'junina'); eq(on('12/06/2026'), 'namorados!'); eq(on('07/09/2026'), 'independencia!'); eq(on('20/11/2026'), 'consciencia!');
  eq(on('10/03/2026', '10-03'), 'aniversario!'); eq(on('25/12/2026', '25-12'), 'aniversario!', 'aniversário vence o Natal'); eq(on('28/02/2027', '29-02'), 'aniversario!', '29/02 em ano comum'); eq(on('29/02/2028', '29-02'), 'aniversario!');
  const next = dates.upcoming(at('13/12/2026'), 3); eq(next.map((x) => [x.id, x.days]), [['natal', 12], ['anonovo', 19], ['carnaval', 58]]); eq(dates.nextHoliday(at('25/12/2026')).id, 'anonovo');
});
t('estações são as do hemisfério sul', () => { eq(['15/01/2026', '15/04/2026', '15/07/2026', '15/10/2026', '28/12/2026'].map((s) => dates.season(at(s))), ['verao', 'outono', 'inverno', 'primavera', 'verao']); });
t('o robô se veste pela data, respeita o gosto da pessoa e o foco', () => {
  const cfg = mind.config({ 'mascot.wear': { hat: 'bone', face: 'nerd' } }); const w = (s, o = {}) => mind.outfit(cfg, { now: at(s), ...o });
  eq([w('13/12/2026').hat, w('13/12/2026').face], ['noel', 'nerd'], 'a data troca só o que precisa'); eq(w('10/03/2026').hat, 'bone'); eq(w('13/12/2026', { focus: true }).hat, 'fone');
  eq(mind.outfit(mind.config({ 'mascot.festive': false }), { now: at('25/12/2026') }).hat, '', 'datas desligadas'); eq(mind.outfit(mind.config({}), { now: at('15/07/2026') }).neck, 'cachecol', 'inverno');
});
t('saudação combina com hora e dia', () => {
  const g = (s, o) => mind.greeting(mind.config({}), { now: at(s), ...o });
  eq(g('10/03/2026 4').includes('undefined'), false); eq(g('13/03/2026 9'), 'Bom dia! Sextou.'); eq(g('16/03/2026 12'), 'Boa tarde! Segunda a gente pega leve.'); ok(dates.THEMES.natal.dayLines.includes(g('25/12/2026 9')));
  for (let i = 0; i < 40; i++) ok(!dates.THEMES.natal.dayLines.includes(g('13/12/2026 9')), 'não deseja feliz Natal antes da hora');
  for (let d = 0; d < 366; d++) { const now = new Date(2026, 0, 1 + d, 10); const c = mind.config({}); ok(mind.greeting(c, { now }) && mind.smallTalk(c, now) && !/undefined|NaN|numa (domingo|sábado)/.test(mind.countdown(c, now)), `dia ${d}`); ok(mind.idleActs(c, { now }).length > 5); }
});
const { Pet, levelOf, xpFor } = src('services/pet'); const petNotes = []; const petEvents = [];
const newPet = () => { const p = new Pet({ db, settings, notify: { add: (k, n) => petNotes.push([k, n.title, n.body]) }, usage: { accountCurrent: () => ({ session: { pct: 0.7 } }) } }); p.schedule = () => {}; p.onEvent = (e) => petEvents.push(e.type); return p; };
t('robô: experiência sobe com tarefas e tem teto diário nos carinhos', () => {
  settings.set('pet.state', {}); const p = newPet(); eq(levelOf(0), 1); eq(levelOf(40), 2); eq(levelOf(39), 1); eq(levelOf(1e9), 30); ok(xpFor(5) > xpFor(4));
  p.s.xp = 0; const tasks = p.s.tasks; for (let i = 0; i < 4; i++) p.onRun({ status: 'success' }); p.onRun({ status: 'error' }); p.onRun({ status: 'success', scheduleId: 1 });
  eq([p.state().xp, p.state().level, p.s.tasks - tasks], [40, 2, 4]); ok(petEvents.includes('level'));
  for (let i = 0; i < 50; i++) p.act('carinho'); eq(p.state().xp, 50, 'carinho para em 10 por dia'); throws(() => p.act('tarefa')); ok(Math.abs(p.state().energy - 0.3) < 1e-9, 'bateria é o que resta do limite');
  eq(p.act('jogo', { score: 7 }).record, true); eq(p.act('jogo', { score: 3 }).record, false); eq(newPet().state().best, 7, 'fica salvo');
});
t('robô: primeiro oi do dia e dias seguidos', () => {
  const p = newPet(); const y = new Date(); y.setDate(y.getDate() - 1); p.s.lastDay = dates.dayKey(y); p.s.streak = 3;
  eq([p.hello().first, p.state().streak, p.hello().first], [true, 4, false]); p.s.lastDay = '2020-01-01'; p.hello(); eq(p.state().streak, 1, 'faltou um dia, recomeça');
});
t('robô: foco termina e lembrete atrasado avisa', () => {
  const p = newPet(); petNotes.length = 0; petEvents.length = 0; eq(p.focusStart(25).focus.minutes, 25); p.tick(Date.now() + 24 * 60000); ok(p.s.focus); p.tick(Date.now() + 26 * 60000);
  eq(p.s.focus, null); eq(p.s.focusDone, 1); ok(petEvents.includes('focus-end')); throws(() => p.remind('', new Date(Date.now() + 1e6))); throws(() => p.remind('x', 'ontem')); throws(() => p.remind('x', new Date(Date.now() - 1)));
  p.remind('ligar', new Date(Date.now() + 60000)); p.remind('antes', new Date(Date.now() + 30000)); eq(p.s.reminders.map((r) => r.text), ['antes', 'ligar']); eq(newPet().s.reminders.length, 2, 'sobrevive a reinício');
  p.tick(Date.now() + 3600000); eq(p.s.reminders, []); eq(petNotes.slice(1).map((n) => [n[1], n[2]]), [['Lembrete (atrasado)', 'antes'], ['Lembrete (atrasado)', 'ligar']]); ok(p.report().total >= 0);
});

console.log('celular');
{
  const push = src('remote/push.js'); const { qrMatrix } = src('remote/qr.js'); const channels = src('remote/channels.js'); const { RemoteStore } = src('remote/store.js'); const { RemoteServer, phonePage, listFiles } = src('remote/server.js');
  const { cleanWakeUrl } = src('remote/manager.js'); const { servedAt } = src('remote/tailscale.js'); const win = src('remote/windows.js'); const shift = src('remote/shift.js'); const nodeCrypto = require('crypto'); const http = require('http');

  t('aviso cifrado bate com o exemplo da RFC 8291', () => {
    const body = push.encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
    eq(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
  t('aviso: assinatura vale, não leva dado pessoal e só sai para serviços de navegador', () => {
    const vapid = push.createVapid(); const [h, p, s] = push.vapidToken('https://fcm.googleapis.com/fcm/send/abc', vapid).split('.');
    const pub = Buffer.from(vapid.publicKey, 'base64url'); const key = nodeCrypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
    ok(nodeCrypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'assinatura');
    const claim = JSON.parse(Buffer.from(p, 'base64url')); eq(claim.aud, 'https://fcm.googleapis.com'); eq(claim.sub, 'mailto:claudio@example.com'); ok(claim.exp * 1000 - Date.now() < 24 * 3600e3);
    const keys = { p256dh: vapid.publicKey, auth: Buffer.alloc(16).toString('base64url') };
    ok(push.validSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys }));
    for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.invasor.io/x', 'nada']) eq(push.validSubscription({ endpoint, keys }), null, endpoint);
  });
  t('código QR: tamanho pela quantidade de texto e cantos no lugar', () => {
    const m = qrMatrix('https://exemplo.tail000000.ts.net/#/parear?k=AbCdEfGhIjKlMnOpQrStUv'); eq(m.length, 33); ok(m.every((r) => r.length === 33));
    for (const [y, x] of [[0, 0], [0, 26], [26, 0]]) { eq(m[y].slice(x, x + 7).map(Number), [1, 1, 1, 1, 1, 1, 1]); eq(m[y + 1].slice(x, x + 7).map(Number), [1, 0, 0, 0, 0, 0, 1]); }
    let big = null; try { qrMatrix('x'.repeat(2000)); } catch (e) { big = e; } ok(big, 'texto grande demais avisa');
  });
  t('celular não abre programas, não troca executável nem vê credenciais', () => {
    const no = (c, p = {}) => { let e = null; try { channels.check(c, p); } catch (x) { e = x; } ok(e, `${c} devia ser recusado`); };
    for (const c of ['remote:status', 'remote:pair', 'remote:prepare', 'claude:pickExecutable', 'projects:add', 'projects:changePath', 'backup:restore', 'data:import', 'data:export', 'update:install', 'app:openExternal', 'app:openDataDir', 'constructor', '__proto__', 'nada:existe']) no(c);
    for (const key of ['claude.path', 'claude.blockPaidApi', 'claude.globalDirs', 'update.repoOwner', 'update.repoToken', 'general.startWithWindows', 'island.enabled']) no('settings:set', { key });
    no('local:action', { action: 'open-folder' }); no('local:action', { action: 'open-vscode' }); no('conv:handoff', { choose: true });
    channels.check('conv:handoff', { conversationId: 1, messageId: 2 });
    channels.check('run:answer', {}); channels.check('settings:set', { key: 'ui.theme' }); channels.check('local:action', { action: 'git-status' });
    const seen = channels.clean('app:bootstrap', { settings: { 'update.repoToken': 'ghp_segredo', 'claude.path': 'C:\\x', 'ui.theme': 'claro' } }).settings; ok(!JSON.stringify(seen).includes('segredo')); eq(seen['ui.theme'], 'claro');
    const main = fs.readFileSync(path.join(here, '..', 'src', 'main', 'ipc.js'), 'utf8'); for (const c of channels.ALLOWED) ok(main.includes(`'${c}'`), `${c} não existe mais no app`);
  });
  await ta('link da Alexa: só aceita o Voice Monkey e sempre vira o link de gatilho', async () => {
    const never = async () => { throw new Error('não devia consultar a conta'); };
    eq(await cleanWakeUrl('  https://api-v3.voicemonkey.io/trigger?token=a&device=ligar-pc ', { lookup: never }), 'https://api-v3.voicemonkey.io/trigger?token=a&device=ligar-pc'); eq(await cleanWakeUrl(''), '');
    eq(await cleanWakeUrl('https://api-v3.voicemonkey.io/announce?token=a&device=ligar-pc-ab12c&speech=oi', { lookup: never }), 'https://api-v3.voicemonkey.io/trigger?token=a&device=ligar-pc-ab12c', 'link de anúncio vira gatilho');
    for (const u of ['http://api-v3.voicemonkey.io/trigger?token=a', 'https://voicemonkey.io.invasor.io/trigger?token=a', 'https://api-v3.voicemonkey.io/trigger', 'javascript:alert(1)', 'oi']) { let e = null; try { await cleanWakeUrl(u, { lookup: never }); } catch (x) { e = x; } ok(e && !/consultar/.test(e.message), u); }
  });
  await ta('link da Alexa: sem gatilho no link, acha o certo na conta', async () => {
    const token = 'abcdefghij0123456789abcdefghij'; const asked = [];
    const account = (list) => async (origin, tk) => { asked.push([origin, tk]); return list; };
    const vm = (id, name, capability = 'routines') => ({ id, name, capability });
    eq(await cleanWakeUrl(token, { lookup: account([vm('sala-1', 'Sala', 'speakers'), vm('ligar-pc-ab12c', 'Ligar PC')]) }), `https://api-v3.voicemonkey.io/trigger?token=${token}&device=ligar-pc-ab12c`, 'só o token');
    eq(asked[0], ['https://api-v3.voicemonkey.io', token]);
    eq(await cleanWakeUrl(`https://api-v3.voicemonkey.io/announce?token=${token}`, { lookup: account([vm('luz-1', 'Luz da sala'), vm('ligar-pc-2', 'Ligar PC')]) }), `https://api-v3.voicemonkey.io/trigger?token=${token}&device=ligar-pc-2`, 'entre vários, o de ligar o PC');
    const fails = async (list, re) => { let e = null; try { await cleanWakeUrl(token, { lookup: account(list) }); } catch (x) { e = x; } ok(e && re.test(e.message), e ? e.message : 'devia recusar'); };
    await fails([vm('sala-1', 'Sala', 'speakers')], /ainda não tem gatilho/);
    await fails([vm('ligar-pc', 'Ligar PC'), vm('ligar-pc-quarto', 'Ligar PC do quarto')], /2 gatilhos \(Ligar PC, Ligar PC do quarto\)/);
  });
  await ta('desligar pelo celular: agenda o Windows e só então para as tarefas', async () => {
    const { createHandlers } = src('ipc.js'); const calls = [];
    const make = (powerOff) => createHandlers({ runner: { cancelAll: () => calls.push('tarefas') }, actions: { onShutdown: () => calls.push('sem turno') }, powerOff })['system:shutdown'];
    eq(await make(async () => { calls.push('windows'); return 15; })(), 15); eq(calls, ['windows', 'sem turno', 'tarefas']);
    calls.length = 0; let e = null; try { await make(async () => { throw new Error('O Windows não deixou desligar.'); })(); } catch (x) { e = x; }
    ok(e && /não deixou/.test(e.message)); eq(calls, [], 'se o Windows recusa, as tarefas continuam');
    eq(win.shutdownArgs().slice(0, 4), ['/s', '/f', '/t', '15']); channels.check('system:shutdown', {}); ok(channels.EVENTS.has('phone'));
  });
  t('Tailscale e Windows: lê o endereço publicado e monta a tarefa com aspas certas', () => {
    eq(servedAt({ Web: { 'pc.rede.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47615' } } } } }), 'http://127.0.0.1:47615'); eq(servedAt({}), null); eq(servedAt(null), null);
    eq(win.taskArguments({ exe: 'C:\\A B\\CLAUDIO.exe', script: 'C:\\A B\\s.js', dataDir: 'C:\\D E' }), '/d /s /c "set ELECTRON_RUN_AS_NODE=1&& "C:\\A B\\CLAUDIO.exe" "C:\\A B\\s.js" "--data=C:\\D E""');
    const ps = win.prepareScript({ exe: "C:\\D'Ávila\\CLAUDIO.exe", script: 's.js', dataDir: 'd', user: "PC\\D'Ávila", result: 'r.json' }); ok(ps.includes("'PC\\D''Ávila'"), 'apóstrofo não quebra o script'); ok(!/WriteAllText[^\n]*[Pp]assword/.test(ps), 'senha nunca vai para arquivo');
  });
  t('página do celular: usa a mesma interface, com tudo que ela pede disponível', () => {
    const html = phonePage(); ok(html.includes('js/remote/boot.js') && html.includes('css/remote.css') && html.includes('manifest.webmanifest') && !html.includes('src="js/app.js"'));
    const files = listFiles(); for (const [, f] of html.matchAll(/(?:src|href)="((?:js|css|assets)\/[^"]+)"/g)) ok(files.includes(`/${f}`), f); ok(!files.some((f) => f.includes('island')), 'a ilha é só do PC');
    for (const f of files.filter((x) => x.endsWith('.js'))) for (const [, dep] of fs.readFileSync(path.join(here, '..', 'src', 'renderer', f), 'utf8').matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) ok(files.includes(path.posix.join(path.posix.dirname(f), dep)), `${f} → ${dep}`);
  });

  // Servidor de verdade, numa porta livre
  const dir = path.join(tmp, 'celular'); const port = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const store = new RemoteStore(dir); store.set({ enabled: true, port }); const seen = [];
  const server = new RemoteServer({ store, version: '9.9.9', localSecret: 'chave-local', onChange: (c) => seen.push(c), takeover: async () => [7], handlers: { 'projects:list': async () => [{ id: 1 }], 'settings:all': async () => ({ 'update.repoToken': 'ghp_x' }), 'claude:pickExecutable': async () => { throw new Error('nunca'); } } });
  const ask = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => { const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers } }, (res) => { let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* página */ } resolve({ status: res.statusCode, text, json }); }); }); r.on('error', reject); r.end(body ? JSON.stringify(body) : undefined); });
  const pairWith = (code) => ask('/api/pair', { method: 'POST', body: { code, name: 'Meu celular' } }); let token = '';

  await ta('sem conectar pelo código, nada responde; o código vale uma vez e vence', async () => {
    await server.start();
    for (const p of ['/api/events', '/api/invoke']) eq((await ask(p, { method: p.endsWith('invoke') ? 'POST' : 'GET', body: p.endsWith('invoke') ? { channel: 'projects:list' } : undefined })).status, 401, p);
    eq((await pairWith('')).status, 403); eq((await pairWith('x'.repeat(22))).status, 403);
    const old = server.startPairing(); old.until = Date.now() - 1; eq((await pairWith(old.code)).status, 403, 'vencido');
    const { code } = server.startPairing(); const r = await pairWith(code); eq(r.status, 200); token = r.json.token; ok(token.length >= 40); eq((await pairWith(code)).status, 403, 'usado');
    ok(!fs.readFileSync(path.join(dir, 'celular.json'), 'utf8').includes(token), 'o segredo do celular não fica no PC');
  });
  await ta('celular conectado faz o que pode e recebe os eventos ao vivo', async () => {
    const headers = { Authorization: `Bearer ${token}` }; const call = async (channel, payload) => (await ask('/api/invoke', { method: 'POST', headers, body: { channel, payload } })).json;
    eq(await call('projects:list'), { result: [{ id: 1 }] }); eq((await call('settings:all')).result['update.repoToken'], ''); ok((await call('claude:pickExecutable')).error.includes('computador')); ok((await call('toString')).error);
    eq((await call('phone:me')).result.name, 'Meu celular');
    const got = await new Promise((resolve, reject) => { const r = http.get({ host: '127.0.0.1', port, path: '/api/events', headers }, (res) => { let text = ''; res.on('data', (d) => { text += d; if (text.includes('conectado') && !text.includes('"topic"')) server.broadcast('run', { type: 'start' }); if (text.includes('"topic"')) { r.destroy(); resolve(text); } }); }); r.on('error', (e) => e.code !== 'ECONNRESET' && reject(e)); });
    ok(got.includes('data: {"topic":"run","payload":{"type":"start"}}'), got);
    server.drop(store.data.devices[0].id); store.removeDevice(store.data.devices[0].id); eq((await ask('/api/invoke', { method: 'POST', headers, body: { channel: 'projects:list' } })).status, 401, 'desconectado perde o acesso na hora');
  });
  await ta('outro site, nome desconhecido e internet aberta são recusados', async () => {
    eq((await ask('/', { headers: { Host: 'invasor.com' } })).status, 403); eq((await ask('/api/ping', { headers: { Origin: 'https://invasor.com' } })).status, 403); eq((await ask('/', { headers: { 'Tailscale-Funnel-Request': '?1' } })).status, 403);
    eq((await ask('/', { headers: { Host: 'exemplo.tail000000.ts.net' } })).status, 200); eq((await ask('/api/ping', { headers: { Host: 'exemplo.tail000000.ts.net', Origin: 'https://exemplo.tail000000.ts.net' } })).status, 200);
    for (const p of ['/..%2f..%2fmain%2fmain.js', '/../../package.json', '/js/island.js', '/css/../../../package.json']) eq((await ask(p)).status, 404, p);
    const sw = await ask('/sw.js'); ok(sw.text.startsWith('const BUILD = "') && sw.text.includes('"/js/app.js"'));
  });
  await ta('troca de turno só com a chave local', async () => {
    eq((await ask('/local/takeover', { method: 'POST' })).status, 404); eq((await ask('/local/takeover', { method: 'POST', headers: { 'X-Claudio-Local': 'errada-aqui' } })).status, 404);
    shift.announce(dir, { port: 1, secret: 'x' }); eq(await shift.takeOver(dir), [], 'sobra de uma queda de energia não trava a abertura'); ok(!fs.existsSync(path.join(dir, 'turno.json')));
    server.stop(); ok(!server.running);
  });
}

db.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} ok, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
