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

const { RunState, LineSplitter, extractMemories, extractQuestions, describeTool } = src('claude/stream.js');
const { classify, route, localSuggestions } = src('services/router.js');
const { computeNext } = src('services/scheduler.js');
const { parseFrontmatter } = src('services/skills.js');
const { redact, jaccard } = src('util.js');
const { Db } = src('db.js');
const { Settings } = src('services/settings.js');
const { Brain } = src('services/brain.js');
const { Economy } = src('services/economy.js');
const { Skills } = src('services/skills.js');
const { buildStaticPrompt, buildContext, shouldStartFresh, keepWarmModel, ruleForDenial } = src('claude/runner.js');
const { scanStructure, isInside } = src('services/projects.js');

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
    { title: 'Qual o nome?', options: [{ label: 'Placeholder', recommended: false }, { label: 'Já tenho', recommended: false }] }]);
  eq(extractQuestions('Feito.').questions, []);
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
  ok(lean.includes('até 3 linhas') && lean.includes('<claudio-pergunta') && !lean.includes('pergunte em uma linha'), 'enxuto: age direto e só pergunta para alinhar');
  ok(sp.includes('pergunte em uma linha'), 'desligado: comportamento anterior');
});
t('conversa fria e grande começa sessão nova; quente, pequena ou autorização não', () => {
  const st = { get: (k) => ({ 'economy.freshWhenCold': true, 'economy.freshColdTokens': 40000 })[k] };
  ok(shouldStartFresh({ resumeId: 's', warm: false, lastContext: 112218, extraAllowed: [], settings: st }));
  ok(!shouldStartFresh({ resumeId: 's', warm: true, lastContext: 112218, extraAllowed: [], settings: st }), 'quente');
  ok(!shouldStartFresh({ resumeId: 's', warm: false, lastContext: 20000, extraAllowed: [], settings: st }), 'pequena');
  ok(!shouldStartFresh({ resumeId: 's', warm: false, lastContext: 112218, extraAllowed: ['Write'], settings: st }), 'autorização');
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

db.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} ok, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);
