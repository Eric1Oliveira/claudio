// Teste ponta a ponta com o Claude Code REAL (gasta poucos tokens da assinatura, modelo Haiku).
// Valida: execução, fases, negação de permissão, autorização, edição, continuação com cache e métricas.
// Uso: node tools/e2e-real.mjs
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const m = (p) => require(path.join(here, '..', 'src', 'main', p));
const { Db } = m('db.js');
const { Settings } = m('services/settings.js');
const { ClaudeCli } = m('claude/cli.js');
const { Projects } = m('services/projects.js');
const { Brain } = m('services/brain.js');
const { Skills } = m('services/skills.js');
const { Economy } = m('services/economy.js');
const { Usage } = m('services/usage.js');
const { Notify } = m('services/notify.js');
const { Runner } = m('claude/runner.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claudio-e2e-'));
const proj = path.join(tmp, 'projeto-teste');
fs.mkdirSync(proj);
fs.writeFileSync(path.join(proj, 'README.md'), '# Projeto de teste do CLAUDIO\n');
const db = new Db(path.join(tmp, 'e2e.db')).open();
const settings = new Settings(db);
const cli = new ClaudeCli(settings);
const projects = new Projects(db, settings);
const brain = new Brain(db);
const skills = new Skills(db); skills.seed();
const economy = new Economy(db, settings);
const usage = new Usage(db, settings, economy, projects);
usage.scan = async () => ({}); // não precisa ler os transcripts aqui
usage.refreshAccount = async () => null; // nem o uso da conta
const notes = [];
const notify = new Notify(db, settings, { emit: (t, p) => notes.push(p), showOs: () => {} });
const runner = new Runner({ db, settings, cli, projects, brain, skills, economy, usage, notify });

const info = await cli.check();
console.log('CLI:', info.version, info.auth && info.auth.method, info.auth && info.auth.plan);
const p = projects.add(proj, 'Teste E2E');
brain.create(p.id, { category: 'regras', title: 'Arquivos de teste', content: 'Arquivos de teste ficam na raiz do projeto.' });

const phases = new Set();
runner.on('event', (ev) => { if (ev.type === 'phase') phases.add(ev.phase); });
const finished = () => new Promise((resolve) => runner.once('finished', resolve));
const opts = { model: 'haiku', effort: 'low', toolsProfile: 'edicao', permissionMode: 'default', skillMode: 'none' };

let ok = true;
const check = (cond, msg) => { console.log(cond ? '  ok  ' : '  FALHA', msg); if (!cond) ok = false; };

// 1) pedido que precisa de escrita -> deve parar pedindo autorização
let wait = finished();
const r1 = await runner.start({ projectId: p.id, prompt: 'Crie o arquivo ola.txt na raiz do projeto contendo exatamente a palavra: oi. Não faça mais nada.', options: opts });
let f1 = await wait;
const run1 = db.get('SELECT * FROM runs WHERE id = ?', r1.runId);
console.log('execução 1:', f1.status, run1.model_used, `base=${run1.base_context}`, `custo=${run1.cost_usd}`, `negações=${run1.denials}`);
check(f1.status === 'waiting_permission', 'parou aguardando autorização');
check(!fs.existsSync(path.join(proj, 'ola.txt')), 'não escreveu sem autorização');
check(run1.api_key_source === 'none', 'sem chave de API (assinatura)');

// 2) autoriza só o necessário, mesma sessão
const denials = JSON.parse(run1.denials);
wait = finished();
await runner.authorize(r1.conversationId, { rules: denials.map((d) => d.rule).filter(Boolean), always: false });
const f2 = await wait;
const run2 = db.get('SELECT * FROM runs ORDER BY id DESC LIMIT 1');
const content = fs.existsSync(path.join(proj, 'ola.txt')) ? fs.readFileSync(path.join(proj, 'ola.txt'), 'utf8').trim() : null;
console.log('execução 2:', f2.status, `arquivo="${content}"`, `cache lido=${run2.cache_read_tokens}`, `custo=${run2.cost_usd}`);
check(f2.status === 'success', 'concluiu depois de autorizar');
check(content === 'oi', 'arquivo criado com o conteúdo pedido');
check(run2.session_id === run1.session_id, 'continuou a mesma sessão do Claude Code');

// 3) continuação: contexto congelado e cache
const conv = runner.conversation(r1.conversationId);
const sp1 = conv.system_prompt;
wait = finished();
await runner.start({ projectId: p.id, conversationId: r1.conversationId, prompt: 'Qual é o conteúdo de ola.txt? Responda só o conteúdo.', options: { ...opts, model: 'auto', toolsProfile: null } });
const f3 = await wait;
const run3 = db.get('SELECT * FROM runs ORDER BY id DESC LIMIT 1');
console.log('execução 3:', f3.status, `resposta="${(f3.text || '').slice(0, 60)}"`, `cache lido=${run3.cache_read_tokens}`);
check(f3.status === 'success', 'pergunta de continuação respondida');
check(/oi/i.test(f3.text || ''), 'resposta contém o conteúdo do arquivo');
check(runner.conversation(r1.conversationId).system_prompt === sp1, 'system prompt igual');
check(run3.cache_read_tokens > 0, 'continuação releu o contexto do cache');

console.log('fases vistas:', [...phases].join(', '));
check(phases.has('editando') || phases.has('pensando'), 'fases reportadas');
const eco = db.all('SELECT type, kind, tokens, basis FROM economy_events');
console.log('economia registrada:', eco.map((e) => `${e.type}:${e.kind}(${e.tokens},${e.basis})`).join(' · ') || 'nenhuma');
console.log('notificações:', notes.map((n) => n && n.title).join(' · '));
const msgs = db.all('SELECT role, substr(content, 1, 60) c FROM messages WHERE conversation_id = ?', r1.conversationId);
console.log('mensagens:', msgs.map((x) => `${x.role}: ${x.c.replace(/\s+/g, ' ')}`).join('\n          '));

db.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(ok ? '\nE2E OK' : '\nE2E COM FALHAS');
process.exit(ok ? 0 : 1);
