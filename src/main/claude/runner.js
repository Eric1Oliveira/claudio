'use strict';
// Executor: monta a chamada do Claude Code (modo -p, stream-json), acompanha a execução,
// grava mensagens/métricas e devolve eventos para a interface. Um processo por pedido.

const { EventEmitter } = require('events');
const path = require('path');
const { RunState, LineSplitter, extractMemories, extractQuestions, extractHandoff, stripTags } = require('./stream');
const { killTree } = require('./cli');
const { route } = require('../services/router');
const { family, FAMILY_PRICE } = require('../services/economy');
const { nowIso, safeJson, redact, clampStr, estTokens } = require('../util');

// Cada ferramenta pesa no contexto de toda chamada (medido no 2.1.156: Bash +3,1 mil tokens, PowerShell +2,6 mil,
// TodoWrite +2,4 mil, WebFetch+WebSearch +1 mil). Bash e PowerShell fazem o mesmo trabalho; fica o Bash, onde o RTK atua.
const TOOL_PROFILES = {
  conversa: { label: 'Só conversa', tools: [] },
  leitura: { label: 'Somente leitura', tools: ['Read', 'Grep', 'Glob'] },
  edicao: { label: 'Ler e editar', tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'NotebookEdit'] },
  dev: { label: 'Desenvolvimento', tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'WebFetch', 'WebSearch'] },
  completo: { label: 'Todas as ferramentas', tools: null },
};
// No autônomo nada pede autorização, exceto o que não tem volta.
const IRREVERSIBLE = ['git push --force', 'git push -f', 'git reset --hard', 'git clean -f', 'git clean -fd', 'rm -rf /', 'rm -rf ~', 'rm -rf /c', 'rm -rf C:']
  .flatMap((c) => [`Bash(${c}:*)`, `Bash(rtk ${c}:*)`]);
const TIER = { haiku: 1, sonnet: 2, opus: 3 };
// Chamadas e saída típicas por nível, para comparar manter o modelo quente com trocar.
const TYPICAL = { simples: { calls: 2, out: 800 }, comum: { calls: 5, out: 2500 }, complexo: { calls: 10, out: 6000 } };
const PERMISSION_MODES = {
  bypassPermissions: 'Autônomo',
  default: 'Pedir autorização',
  acceptEdits: 'Aceitar edições',
  plan: 'Somente planejar',
};
const LANG_LINE = {
  'pt-BR': 'Responda em português do Brasil.',
  en: 'Answer in English.',
  es: 'Responde en español.',
};

function ruleForDenial(d) {
  const name = d.tool_name;
  const i = d.tool_input || {};
  if ((name === 'Bash' || name === 'PowerShell') && i.command) return `${name}(${String(i.command).slice(0, 400)})`;
  if (name === 'WebFetch' && i.url) { try { return `WebFetch(domain:${new URL(i.url).hostname})`; } catch { return 'WebFetch'; } }
  if (name === 'Skill') return null; // skill bloqueada pela seleção não se libera por aqui
  return name;
}

function describeDenial(d) {
  const i = d.tool_input || {};
  const target = i.command || i.file_path || i.notebook_path || i.url || i.pattern || i.skill || '';
  return { tool: d.tool_name, target: String(target).slice(0, 300), rule: ruleForDenial(d) };
}

// Perguntas de alinhamento: a interface troca cada bloco por botões e devolve as respostas sozinha.
const QUESTION_RULES = [
  'Perguntas de alinhamento:',
  '- Antes de construir algo novo ou com rumo em aberto (projeto, tela, funcionalidade, arquitetura, integração, mudança grande), verifique se falta uma decisão do usuário que muda o resultado: objetivo e público, o que entra na primeira versão, comportamento principal, visual, dados e integrações. Se falta, pergunte ANTES de criar ou editar qualquer arquivo. Leia o projeto primeiro quando o código puder responder no lugar dele.',
  '- Faça de 1 a 4 perguntas, todas de uma vez, começando pela que mais muda o resultado. Cada uma precisa ser séria e específica deste pedido. Não pergunte o que o pedido, a conversa ou a memória já respondem, nem detalhe técnico que você decide melhor.',
  '- Escreva uma frase curta de contexto e depois cada pergunta exatamente neste formato, em linguagem simples, com 2 a 4 opções concretas e diferentes entre si. A recomendada vem primeiro e sempre marcada com "(recomendado)":',
  '<claudio-pergunta titulo="Pergunta curta e clara?">\n- Opção recomendada (recomendado)\n- Outra opção\n- Outra opção\n</claudio-pergunta>',
  '- Não pergunte de outra forma e não inclua a opção "Outro": a interface já aceita resposta livre. Depois do último bloco, pare e espere.',
  '- Com as respostas, construa até o fim sem perguntar de novo. O que ainda faltar, decida e diga em uma linha no final.',
  '- Pedido simples ou claro, correção, ajuste pontual ou dúvida do usuário: não pergunte nada, só faça.',
].join('\n');

// Instruções iguais em todas as conversas. Um system prompt idêntico é relido do cache entre conversas
// e projetos (medido: conversa nova em outra pasta releu 14 mil tokens a 0,1× em vez de gravar a 1,25×).
function buildStaticPrompt({ language, autoLearn, lean }) {
  const out = ['# CLAUDIO',
    'O contexto do projeto (pasta, regras de diretório, estrutura e memória) vem no início da primeira mensagem, em <claudio-contexto>. Siga essas regras.'];
  if (lean) {
    out.push('Modo de trabalho:',
      '- Aja direto: não peça confirmação nem permissão; decida o razoável e faça. A única exceção são as perguntas de alinhamento abaixo. Não narre o que vai fazer entre ferramentas.',
      '- Entregue nível sênior: siga os padrões do projeto, verifique (teste, build ou execução) antes de dar por pronto e corrija o que falhar.',
      '- Resposta final em até 3 linhas: o resultado e o que o usuário precisa saber ou fazer. Sem resumo do processo, sem explicar o código e sem oferecer próximos passos, a menos que peçam.');
  } else out.push('Não há terminal interativo: a única forma de perguntar algo ao usuário é a descrita abaixo.');
  out.push(QUESTION_RULES);
  if (language && LANG_LINE[language]) out.push(LANG_LINE[language]);
  if (autoLearn) {
    out.push('Se uma tarefa produzir um fato duradouro sobre o projeto (decisão técnica, problema conhecido, funcionalidade concluída ou pendente, regra), termine a resposta com até duas linhas no formato <claudio-memoria tipo="decisao|problema|concluida|pendente|regra">frase curta</claudio-memoria>. Se não houver, não escreva nada disso.');
  }
  return out.join('\n');
}

// Conversa livre: sem pasta de código. Cuida do PC, responde dúvidas e, quando o assunto vira trabalho de projeto,
// propõe seguir num projeto (novo ou da lista) com <claudio-projeto>; o usuário confirma com um clique.
function buildGeneralContext({ project, dirs, memories, brainText, skillsHint, others = [], newRoot }) {
  const out = ['<claudio-contexto>',
    'Modo: conversa livre do CLAUDIO, sem projeto. O usuário pode pedir qualquer coisa: tirar dúvidas, pesquisar, cuidar do computador dele (Windows), organizar arquivos.',
    `Pasta de trabalho desta conversa: ${project.path} (para relatórios, scripts e arquivos soltos).`];
  const extra = dirs.filter((d) => d !== project.path);
  if (extra.length) out.push(`Pastas autorizadas: ${extra.join('; ')}`);
  out.push('Cuidar do computador:',
    '- Para diagnosticar (desempenho, programas que iniciam com o Windows, processos, serviços, discos, rede, Windows Defender e ameaças detectadas, logs), consulte o que precisar sem pedir licença. Prefira comandos que só leem; no Bash, use powershell -NoProfile -Command "…" para os comandos do Windows.',
    '- Antes de mudar qualquer coisa no sistema (desinstalar, apagar, encerrar processo, mexer em serviços, inicialização, registro ou configurações), mostre o que encontrou, com o impacto de cada item, e pergunte no formato de pergunta de alinhamento o que fazer. Só mexa no que o usuário escolher. Nunca desative o antivírus nem o firewall.',
    '- Não entre nas pastas dos projetos abaixo sem o usuário pedir.');
  out.push('Projetos do usuário:', others.length ? others.slice(0, 40).map((p) => `- id ${p.id}: ${p.name} — ${p.path}${p.stack ? ` (${p.stack})` : ''}`).join('\n') : '- nenhum ainda');
  out.push('Trabalho de projeto (criar ou mudar app, site, sistema, script grande ou qualquer código que vá ser mantido) não é feito aqui:',
    '- Se é de um projeto da lista, termine a resposta com: <claudio-projeto acao="continuar" id="ID">o que será feito, em uma frase</claudio-projeto>',
    `- Se é algo novo, faça antes as perguntas de alinhamento que faltarem. Com o rumo definido, termine com: <claudio-projeto acao="novo" nome="Nome curto" pasta="${path.join(newRoot || project.path, 'nome-do-projeto')}">o que será feito, em uma frase</claudio-projeto> (troque o fim da pasta por um nome curto, sem espaços).`,
    '- Depois da tag, pare: o usuário confirma com um clique e o trabalho continua no projeto, com o resumo desta conversa. Não crie a pasta nem arquivos do projeto aqui.');
  if (memories && memories.length) out.push(`\nO que já se sabe (apenas o relevante para este pedido):\n${brainText}`);
  if (skillsHint) out.push(`\n${skillsHint}`);
  out.push('</claudio-contexto>');
  return out.join('\n');
}

// Contexto do projeto: vai na primeira mensagem da sessão, como o próprio Claude Code faz com o CLAUDE.md.
function buildContext(args) {
  const { project, dirs, memories, brainText, skillsHint } = args;
  if (project.general) return buildGeneralContext(args);
  const out = ['<claudio-contexto>'];
  out.push(`Projeto ativo: ${project.name}`);
  out.push(`Diretório principal: ${project.path}`);
  const extra = dirs.filter((d) => d !== project.path);
  out.push('Regras de diretório:');
  out.push(`- Trabalhe apenas no diretório principal${extra.length ? ' e nos diretórios autorizados: ' + extra.join('; ') : ''}.`);
  out.push('- Consulte primeiro a estrutura abaixo. Procure arquivos só quando ela não bastar e não repita buscas ou leituras já feitas nesta conversa.');
  out.push('- Não acesse outros projetos nem pastas fora das listadas.');
  if (project.description) out.push(`\nSobre o projeto: ${project.description.slice(0, 600)}`);
  if (project.stack) out.push(`Tecnologias detectadas: ${project.stack}`);
  if (project.structure) out.push(`\nEstrutura conhecida (gerada localmente${project.structure_at ? ' em ' + project.structure_at.slice(0, 10) : ''}):\n${project.structure}`);
  if (memories && memories.length) out.push(`\nMemória do projeto (apenas o relevante para este pedido):\n${brainText}`);
  if (skillsHint) out.push(`\n${skillsHint}`);
  out.push('</claudio-contexto>');
  return out.join('\n');
}

// Conversa fria e grande: retomar regravaria o contexto inteiro a 1,25×; uma sessão nova com resumo
// local custa só o início (relido do cache) mais o resumo. Autorizações e respostas continuam na mesma sessão.
function shouldStartFresh({ resumeId, warm, lastContext, extraAllowed, settings, answering }) {
  if (!resumeId || warm || answering || (extraAllowed && extraAllowed.length)) return false;
  if (!settings.get('economy.freshWhenCold')) return false;
  return (lastContext || 0) > (Number(settings.get('economy.freshColdTokens')) || 40000);
}

// Manter o modelo quente só vale quando o automático pediria um mais barato e a troca sairia mais cara
// (regravar o contexto no novo modelo + chamadas e saída típicas do nível). Nunca segura um upgrade.
function keepWarmModel({ lastFam, next, level, context }) {
  if (!TIER[lastFam] || !TIER[next] || TIER[next] >= TIER[lastFam]) return false;
  const { calls, out } = TYPICAL[level] || TYPICAL.comum;
  const pl = FAMILY_PRICE[lastFam]; const pn = FAMILY_PRICE[next];
  const keep = calls * context * 0.1 * pl + out * 5 * pl;
  const change = context * 1.25 * pn + (calls - 1) * context * 0.1 * pn + out * 5 * pn;
  return keep <= change;
}

const SESSION_GONE = /No conversation found with session ID/i;

// Motivo em português claro e com saída. `kind` diz à interface qual botão oferecer.
function explainFailure(text, code, summary) {
  const t = redact(String(text || '')).trim();
  const is = (re) => re.test(t);
  if (is(/not logged in|please run \/login|log ?in again|authentication_error|unauthorized|\b401\b|invalid api key|oauth token/i)) return { kind: 'login', text: 'Sua conta do Claude não está conectada neste computador. Entre na conta e tente de novo.' };
  if (is(/rate limit|usage limit|limit reached|hit your .*limit|\b429\b/i)) return { kind: 'limite', text: 'O limite da sua assinatura foi atingido. Ele volta sozinho quando a janela reiniciar; a conversa fica guardada.' };
  if (is(/overloaded|\b529\b|internal server error|\b50[0234]\b/i)) return { kind: 'servidor', text: 'Os servidores do Claude estão sobrecarregados agora. Espere um minuto e tente de novo.' };
  if (is(/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|getaddrinfo|fetch failed|network|connection error/i)) return { kind: 'conexao', text: 'Sem conexão com o Claude. Confira sua internet e tente de novo.' };
  if (is(/prompt is too long|context (?:window|length)|too many tokens/i)) return { kind: 'conversa_longa', text: 'Esta conversa ficou longa demais para o Claude. Continue em uma nova: o resumo vai junto.' };
  if (is(/model.*(?:not (?:found|available|supported)|invalid)|(?:invalid|unknown) model/i)) return { kind: 'modelo', text: 'Sua conta não tem acesso a este modelo. Deixe em Automático e tente de novo.' };
  if (summary && summary.subtype === 'error_max_turns') return { kind: 'etapas', text: 'A tarefa era grande e parou no limite de etapas. Peça para continuar de onde parou.' };
  const lines = t.split(/\r?\n/).filter(Boolean).slice(-4).join('\n');
  return { kind: 'outro', text: lines ? `O Claude parou com este aviso: ${lines.slice(0, 900)}` : `O Claude terminou sem responder (código ${code}). Tente de novo.` };
}

// Se a tarefa não terminou esperando resposta, as perguntas entram no texto para não se perderem.
const questionsAsText = (qs) => qs.map((q) => `**${q.title}**${q.options.length ? '\n' + q.options.map((o) => `- ${o.label}`).join('\n') : ''}`).join('\n\n');

class Runner extends EventEmitter {
  constructor(deps) {
    super();
    Object.assign(this, deps); // db, settings, cli, projects, brain, skills, economy, usage, notify
    this.active = new Map(); // runId -> { proc, state, conversationId, cancelled }
  }

  isRunning(conversationId) {
    for (const r of this.active.values()) if (r.conversationId === conversationId) return true;
    return false;
  }

  activeList() {
    return [...this.active.entries()].map(([runId, r]) => ({ runId, conversationId: r.conversationId, projectId: r.projectId, phase: r.state.phase, detail: r.state.detail, startedAt: r.startedAt, scheduled: !!r.scheduleId }));
  }

  conversation(id) {
    const c = this.db.get(`SELECT c.*, (SELECT status FROM runs r WHERE r.conversation_id = c.id ORDER BY r.id DESC LIMIT 1) last_status FROM conversations c WHERE c.id = ?`, id);
    return c ? { ...c, sent_memory_ids: safeJson(c.sent_memory_ids, []) } : null;
  }

  createConversation(projectId, title, kind = 'chat') {
    const now = nowIso();
    const id = this.db.insert('INSERT INTO conversations(project_id, title, kind, created_at, updated_at) VALUES(?, ?, ?, ?, ?)',
      projectId, clampStr(title || 'Nova conversa', 120), kind, now, now);
    return this.conversation(id);
  }

  addMessage(conversationId, role, content, meta = {}, runId = null) {
    const id = this.db.insert('INSERT INTO messages(conversation_id, run_id, role, content, meta, created_at) VALUES(?, ?, ?, ?, ?, ?)',
      conversationId, runId, role, clampStr(content, 400000), JSON.stringify(meta), nowIso());
    this.db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', nowIso(), conversationId);
    return { id, conversation_id: conversationId, run_id: runId, role, content, meta, created_at: nowIso() };
  }

  // Perguntas ainda sem resposta: só valem se forem a última coisa dita na conversa.
  pendingQuestions(conversationId) {
    const last = this.db.get("SELECT role, meta FROM messages WHERE conversation_id = ? AND role != 'local' ORDER BY id DESC LIMIT 1", conversationId);
    const qs = last && last.role === 'assistant' ? safeJson(last.meta, {}).questions : null;
    return Array.isArray(qs) ? qs : [];
  }

  // Configuração da última tarefa. Respostas, autorizações e retomadas são a mesma tarefa: um texto curto como
  // "Respostas: …" não pode rebaixar o modelo nem trocar as ferramentas no meio do trabalho.
  lastRunOptions(conversationId) {
    const run = this.db.get('SELECT * FROM runs WHERE conversation_id = ? ORDER BY id DESC LIMIT 1', conversationId);
    if (!run) return {};
    const msg = this.db.get("SELECT meta FROM messages WHERE run_id = ? AND role IN ('user','system') ORDER BY id LIMIT 1", run.id);
    const skills = msg ? safeJson(msg.meta, {}).skills : null;
    return { model: run.model_requested, effort: run.effort, toolsProfile: run.tools_profile, permissionMode: run.permission_mode, skillMode: run.skill_mode,
      ...(run.skill_mode === 'selected' && Array.isArray(skills) && skills.length ? { skills } : {}),
      inherit: { source: run.route_source, level: run.level, reason: run.route_reason } };
  }

  // O que foi escolhido à mão na interface vence; o resto vem da última tarefa.
  inheritOptions(conversationId, options = {}) {
    const prev = this.lastRunOptions(conversationId);
    const chosen = Object.fromEntries(Object.entries(options).filter(([, v]) => v != null && v !== 'auto' && v !== 'inherit'));
    const { inherit, ...base } = prev;
    return { ...base, ...chosen, ...(inherit && !chosen.model ? { inherit } : {}) };
  }

  // Tarefas que ficaram "rodando" porque o app ou o PC caiu: viram pausadas e podem continuar na mesma sessão.
  recoverInterrupted() {
    for (const r of this.db.all("SELECT id, conversation_id, session_id FROM runs WHERE status = 'running'")) {
      this.db.run("UPDATE runs SET status = 'cancelled', error = 'O CLAUDIO foi fechado durante a tarefa.', finished_at = ? WHERE id = ?", nowIso(), r.id);
      if (r.conversation_id && r.session_id) this.db.run('UPDATE conversations SET claude_session_id = ? WHERE id = ? AND claude_session_id IS NULL', r.session_id, r.conversation_id);
      else if (r.conversation_id) this.db.run('UPDATE conversations SET carry = ? WHERE id = ? AND claude_session_id IS NULL AND carry IS NULL', this.buildCarry(r.conversation_id), r.conversation_id);
    }
  }

  // Estado ao vivo, para a tela reabrir no ponto certo depois de navegar.
  snapshot(conversationId) {
    const out = [];
    for (const [runId, r] of this.active) {
      if (r.conversationId !== conversationId) continue;
      r.flush();
      out.push({ runId, phase: r.state.phase, detail: r.state.detail, startedAt: r.startedAt, seen: [...r.state.seen], text: r.state.liveText, questions: r.state.questions,
        steps: r.state.steps.map(({ msgId, ...st }) => (st.kind === 'text' ? { ...st, text: stripTags(st.text) } : st)) });
    }
    return out;
  }

  // Resolve perfil, skills, ferramentas, permissão e modelo de uma tarefa (precedência: tarefa > projeto > perfil > padrão).
  resolveConfig(project, prompt, options, conversation) {
    const profileId = options.profileId || project.profile_id;
    const profile = profileId ? this.db.get('SELECT * FROM profiles WHERE id = ?', profileId) : null;
    let skillMode = options.skillMode && options.skillMode !== 'inherit' ? options.skillMode
      : project.skill_mode && project.skill_mode !== 'inherit' ? project.skill_mode
        : profile ? profile.skill_mode : this.settings.get('economy.defaultSkillMode');
    let selected = [];
    if (Array.isArray(options.skills) && options.skills.length) selected = options.skills;
    else if (project.skill_mode === 'selected' && project.skills.length) selected = project.skills;
    else if (profile && profile.pack_id) selected = this.skills.packSkills(profile.pack_id);
    if (skillMode === 'selected' && !selected.length) skillMode = 'default';
    const toolsProfile = TOOL_PROFILES[options.toolsProfile] ? options.toolsProfile : profile && TOOL_PROFILES[profile.tools_profile] ? profile.tools_profile : this.settings.get('economy.defaultTools');
    const permissionMode = PERMISSION_MODES[options.permissionMode] ? options.permissionMode : profile && PERMISSION_MODES[profile.permission_mode] ? profile.permission_mode : this.settings.get('economy.defaultPermission');

    const unavailable = new Set(this.db.all('SELECT alias FROM model_status WHERE last_error_at IS NOT NULL AND (last_ok_at IS NULL OR last_error_at > last_ok_at)').map((r) => r.alias));
    let escalate = !!options.escalate;
    if (!escalate && conversation) {
      const last = this.db.get('SELECT status FROM runs WHERE conversation_id = ? ORDER BY id DESC LIMIT 1', conversation.id);
      escalate = !!(last && last.status === 'error');
    }
    let r = route(prompt, { settings: this.settings, project, profile, override: { model: options.model, effort: options.effort }, escalate, unavailable });
    if (options.inherit && r.source === 'manual') r = { ...r, source: options.inherit.source, level: options.inherit.level, reason: options.inherit.reason || r.reason };
    let toolsOut = toolsProfile; let skillOut = skillMode; let cacheKeep = null;

    // Conversa com cache quente: trocar modelo, ferramentas ou skills recria o contexto inteiro.
    // Ex.: 60 mil tokens relidos no Sonnet custam ~0,1×3; recriados no Haiku custam ~1,25×1 — 4× mais.
    const warm = conversation && conversation.claude_session_id && conversation.updated_at
      && Date.now() - Date.parse(conversation.updated_at) < (conversation.cache_ttl_min || 5) * 60000;
    if (warm) {
      const last = this.db.get("SELECT model_requested, model_used, tools_profile, skill_mode FROM runs WHERE conversation_id = ? AND status != 'error' ORDER BY id DESC LIMIT 1", conversation.id);
      if (last) {
        const kept = [];
        if (!TOOL_PROFILES[options.toolsProfile] && last.tools_profile && last.tools_profile !== toolsOut) { toolsOut = last.tools_profile; kept.push('ferramentas'); }
        if ((!options.skillMode || options.skillMode === 'inherit') && ['none', 'default'].includes(last.skill_mode) && last.skill_mode !== skillOut && !(skillOut === 'selected')) { skillOut = last.skill_mode; kept.push('skills'); }
        const lastFam = family(last.model_used || last.model_requested);
        if (r.source === 'auto' && !options.inherit && !escalate && lastFam && lastFam !== r.model && !unavailable.has(lastFam)
          && keepWarmModel({ lastFam, next: r.model, level: r.level, context: conversation.last_context_tokens || 0 })) {
          cacheKeep = { from: r.model, to: lastFam, context: conversation.last_context_tokens || 0 };
          r = { ...r, model: lastFam, source: 'cache', reason: `${lastFam[0].toUpperCase()}${lastFam.slice(1)} mantido — a conversa tem cache quente; trocar para ${r.model} recriaria ~${(conversation.last_context_tokens || 0).toLocaleString('pt-BR')} tokens de contexto` };
          kept.push('modelo');
        } else if (kept.length) r = { ...r, reason: `${r.reason}; mantidas as ${kept.join(' e ')} da conversa para não perder o cache` };
      }
    }
    return { profile, skillMode: skillOut, selected, toolsProfile: toolsOut, permissionMode, route: r, cacheKeep, warm: !!warm,
      warmContext: warm ? (conversation.last_context_tokens || 0) : 0 };
  }

  buildArgs(cfg, { project, dirs, resumeId, systemPrompt, extraAllowed }) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose'];
    if (this.settings.get('claude.partialMessages')) args.push('--include-partial-messages');
    const allowed = [...new Set([...(project.allowed_tools || []), ...(extraAllowed || [])])].filter(Boolean);
    if (allowed.length) args.push('--allowedTools', ...allowed);
    const extra = dirs.filter((d) => d !== project.path);
    if (extra.length) args.push('--add-dir', ...extra);
    args.push('--model', cfg.route.model, '--effort', cfg.route.effort, '--permission-mode', cfg.permissionMode);
    const tp = TOOL_PROFILES[cfg.toolsProfile];
    let skillsOff = cfg.skillMode === 'none';
    if (tp.tools) {
      const list = [...tp.tools];
      if (!skillsOff && list.length) list.push('Skill'); else skillsOff = true;
      args.push('--tools', list.join(','));
    }
    const deny = [];
    if (skillsOff) args.push('--disable-slash-commands');
    else deny.push(...this.skills.denyRules(cfg.skillMode, cfg.selected));
    // Subagentes multiplicam o consumo: bloqueados, a menos que liberados em Configurações › Economia.
    if (!this.settings.get('economy.allowSubagents') && !(tp.tools && !tp.tools.includes('Agent'))) deny.push('Agent', 'Task');
    // Sem terminal interativo a pergunta fica sem resposta e vira um pedido de autorização inútil (medido).
    if (!tp.tools) deny.push('AskUserQuestion');
    if (cfg.permissionMode === 'bypassPermissions') deny.push(...IRREVERSIBLE);
    if (deny.length) args.push('--settings', JSON.stringify({ permissions: { deny } }));
    // Conectores MCP (inclusive os do claude.ai) conectam no meio de cada processo -p e mudam a lista de
    // ferramentas entre a 1ª e a 2ª chamada: o cache da conversa inteira é regravado (medido). Desligados por padrão.
    if (!this.settings.get('claude.loadMcp')) args.push('--strict-mcp-config');
    if (this.settings.get('claude.excludeDynamicSections')) args.push('--exclude-dynamic-system-prompt-sections');
    if (resumeId) args.push('--resume', resumeId);
    if (systemPrompt) args.push('--append-system-prompt', systemPrompt);
    return { args, skillsOff };
  }

  // Ponto de entrada. options: { model, effort, skillMode, skills, toolsProfile, permissionMode, profileId, escalate }
  // displayPrompt vira uma linha de sistema; displayText é o que o usuário vê no lugar do prompt enviado.
  // retryMessage: mensagem já gravada, reenviada porque a sessão antiga não existe mais.
  async start({ projectId, conversationId, prompt, options = {}, scheduleId = null, extraAllowed = [], displayPrompt = null, displayText = null, userMeta = null, kind = 'chat', fresh = false, retryMessage = null }) {
    const request = { projectId, prompt, options, scheduleId, extraAllowed, displayPrompt, displayText, kind };
    const project = this.projects.get(projectId);
    if (!project) throw new Error('Projeto não encontrado.');
    if (!project.exists) throw new Error(`A pasta do projeto não existe mais: ${project.path}`);
    if (!this.cli.launcher) await this.cli.check();
    if (!this.cli.launcher) throw new Error('O Claude Code não foi encontrado nesta máquina.');
    prompt = String(prompt || '').trim();
    if (!prompt) throw new Error('Escreva uma mensagem.');

    let conv = conversationId ? this.conversation(conversationId) : null;
    if (!conv) conv = this.createConversation(project.id, prompt.replace(/\s+/g, ' ').slice(0, 70), kind);
    if (conv.project_id !== project.id) throw new Error('A conversa pertence a outro projeto.');
    if (this.isRunning(conv.id)) throw new Error('Esta conversa já está executando uma tarefa.');

    // Vale para o clique nos botões e para quem responde escrevendo.
    const answering = !scheduleId && !retryMessage && this.pendingQuestions(conv.id).length > 0;
    if (answering) { options = this.inheritOptions(conv.id, options); request.options = options; }
    const cfg = this.resolveConfig(project, prompt, options, conv);
    const dirs = this.projects.authorizedDirs(project);
    const budget = Number(this.settings.get('economy.contextBudget')) || 1200;
    let resumeId = !fresh && conv.claude_session_id ? conv.claude_session_id : null;
    let coldFresh = null;
    if (shouldStartFresh({ resumeId, warm: cfg.warm, lastContext: conv.last_context_tokens, extraAllowed, settings: this.settings, answering })) {
      coldFresh = { context: conv.last_context_tokens, carry: this.buildCarry(conv.id) };
      resumeId = null;
    }

    let systemPrompt; let finalPrompt = prompt; let sentIds = conv.sent_memory_ids; let skippedMemoryTokens = 0; let contextInfo;
    const skillsHint = cfg.skillMode === 'selected' && cfg.selected.length ? `Skills liberadas para esta tarefa: ${cfg.selected.join(', ')}. As demais estão bloqueadas; não tente carregá-las.` : '';
    const staticPrompt = () => buildStaticPrompt({ language: this.settings.get('claude.responseLanguage'), autoLearn: this.settings.get('economy.autoLearn'), lean: this.settings.get('claude.leanReplies') });
    if (resumeId && conv.system_prompt) {
      // Cache quente: mudar o system prompt invalidaria a conversa inteira. Frio, não há o que preservar e as
      // conversas antigas passam a usar as instruções atuais.
      systemPrompt = cfg.warm ? conv.system_prompt : staticPrompt();
      const newNotes = this.brain.retrieve(project.id, prompt, Math.round(budget / 2), sentIds);
      const already = this.brain.retrieve(project.id, prompt, budget, [], false).items.filter((m) => sentIds.includes(m.id));
      skippedMemoryTokens = already.reduce((n, m) => n + estTokens(m.title.length + Math.min(m.content.length, 700) + 24), 0);
      if (newNotes.items.length) {
        finalPrompt = `[Contexto novo do projeto]\n${this.brain.format(newNotes.items)}\n\n[Pedido]\n${prompt}`;
        sentIds = [...sentIds, ...newNotes.items.map((m) => m.id)];
      }
      contextInfo = { reused: true, notes: newNotes.items.map((m) => ({ id: m.id, title: m.title, category: m.category, why: m.why })), tokens: newNotes.tokens, skippedTokens: skippedMemoryTokens };
    } else {
      const picked = this.brain.retrieve(project.id, prompt, budget, []);
      systemPrompt = staticPrompt();
      const general = project.general ? { others: this.projects.list().filter((x) => !x.general), newRoot: this.projects.newProjectRoot() } : {};
      const context = buildContext({ project, dirs, memories: picked.items, brainText: this.brain.format(picked.items), skillsHint, ...general });
      const carry = coldFresh ? coldFresh.carry : conv.carry;
      finalPrompt = `${context}${carry ? `\n\n[Resumo da conversa anterior]\n${carry}` : ''}\n\n[Pedido]\n${prompt}`;
      sentIds = picked.items.map((m) => m.id);
      contextInfo = { reused: false, coldFresh: !!coldFresh, notes: picked.items.map((m) => ({ id: m.id, title: m.title, category: m.category, why: m.why })), tokens: picked.tokens, systemTokens: estTokens(systemPrompt.length + context.length) };
    }
    if (scheduleId) finalPrompt += '\n\n[Tarefa agendada: não há ninguém para responder. Não faça perguntas; decida o razoável e diga no final o que assumiu.]';
    if (coldFresh) {
      this.addMessage(conv.id, 'local', 'Esta conversa estava parada há um tempo. Para gastar menos, o Claude continuou com um resumo do que já foi feito.', { coldFresh: true });
    }

    const { args, skillsOff } = this.buildArgs(cfg, { project, dirs, resumeId, systemPrompt, extraAllowed });
    const startedAt = nowIso();
    const runId = this.db.insert(`INSERT INTO runs(conversation_id, project_id, schedule_id, prompt, level, model_requested, effort, route_reason, route_source, skill_mode, tools_profile, permission_mode, status, started_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)`, conv.id, project.id, scheduleId, clampStr(displayPrompt || displayText || prompt, 4000), cfg.route.level, cfg.route.model, cfg.route.effort,
      cfg.route.reason, cfg.route.source, skillsOff ? 'none' : cfg.skillMode, cfg.toolsProfile, cfg.permissionMode, startedAt);
    const userMsg = retryMessage || this.addMessage(conv.id, displayPrompt ? 'system' : 'user', displayPrompt || displayText || prompt, {
      ...(userMeta || {}),
      route: cfg.route, toolsProfile: cfg.toolsProfile, permissionMode: cfg.permissionMode, skillMode: skillsOff ? 'none' : cfg.skillMode,
      skills: cfg.selected, context: contextInfo, resumed: !!resumeId,
    }, runId);
    this.db.run('UPDATE conversations SET system_prompt = ?, sent_memory_ids = ?, carry = CASE WHEN ? THEN carry ELSE NULL END WHERE id = ?',
      systemPrompt, JSON.stringify(sentIds), resumeId ? 1 : 0, conv.id);

    const state = new RunState({ root: project.path });
    let proc;
    // A memória automática do Claude Code carrega o índice de memórias da pasta (3 a 6 mil tokens por chamada,
    // medido); o CLAUDIO já entrega a memória do projeto pelo cérebro.
    try { proc = this.cli.spawn(args, { cwd: project.path, env: this.settings.get('claude.autoMemory') ? {} : { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } }); }
    catch (e) {
      this.db.run("UPDATE runs SET status = 'error', error = ?, finished_at = ? WHERE id = ?", String(e.message), nowIso(), runId);
      throw e;
    }
    const entry = { proc, state, conversationId: conv.id, projectId: project.id, scheduleId, startedAt, cancelled: false, stderr: '', blocked: null, flush: () => {} };
    this.active.set(runId, entry);
    const send = (type, data = {}) => this.emit('event', { runId, conversationId: conv.id, projectId: project.id, scheduled: !!scheduleId, type, ...data });
    send('start', { userMessage: userMsg, route: cfg.route, config: { toolsProfile: cfg.toolsProfile, permissionMode: cfg.permissionMode, skillMode: skillsOff ? 'none' : cfg.skillMode }, conversation: this.conversation(conv.id) });

    // O texto chega em dezenas de pedaços por segundo: juntar o que cabe em ~45 ms poupa a interface.
    let pending = ''; let timer = null;
    entry.flush = () => { clearTimeout(timer); timer = null; if (pending) { const text = pending; pending = ''; send('delta', { text }); } };

    const splitter = new LineSplitter((line) => {
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      for (const u of state.push(ev)) {
        if (u.type === 'delta') { pending += u.text; if (!timer) timer = setTimeout(entry.flush, 45); continue; }
        entry.flush();
        if (u.type === 'init') this.onInit(entry, runId, ev, cfg);
        if (u.type === 'rate_limit') {
          const w = this.usage.recordRateLimit(u.info);
          this.emit('event', { type: 'usage-window', runId });
          if (w && w.status && w.status !== 'allowed') {
            this.notify.add('limite', { level: w.status === 'rejected' ? 'error' : 'warn', title: w.status === 'rejected' ? 'Limite da assinatura atingido' : 'Limite da assinatura próximo',
              body: w.resetsAt ? `Informado pelo Claude Code. A janela reinicia às ${new Date(w.resetsAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : 'Informado pelo Claude Code.', onceKey: `limite-${w.status}-${w.resetsAt}`, link: { view: 'consumo' } });
          }
        }
        send(u.type, u);
      }
    });
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => splitter.feed(d));
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => { entry.stderr = (entry.stderr + d).slice(-6000); });
    proc.on('error', (e) => { entry.stderr += `\n${e.message}`; });
    proc.on('close', (code) => { splitter.flush(); entry.flush(); this.finish(runId, entry, code, { project, dirs, cfg, conv, request, userMsg, resumeId, prompt: displayPrompt || displayText || prompt, skippedMemoryTokens, skillMode: skillsOff ? 'none' : cfg.skillMode, warmContext: resumeId ? cfg.warmContext : 0, coldFresh }); });
    proc.stdin.on('error', () => { /* processo pode fechar antes */ });
    proc.stdin.end(finalPrompt, 'utf8');
    return { runId, conversationId: conv.id };
  }

  onInit(entry, runId, ev, cfg) {
    const s = entry.state;
    if (this.settings.get('claude.blockPaidApi') && s.apiKeySource && s.apiKeySource !== 'none') {
      entry.blocked = `Execução interrompida: o Claude Code informou cobrança por chave de API (${s.apiKeySource}). O bloqueio de API paga está ativo em Configurações.`;
      entry.cancelled = true;
      killTree(entry.proc.pid);
      return;
    }
    try { this.skills.reconcile(s.initSkills, s.initPlugins); } catch { /* lista opcional */ }
    if (s.model) {
      this.db.run(`INSERT INTO model_status(alias, resolved, last_ok_at) VALUES(?, ?, ?) ON CONFLICT(alias) DO UPDATE SET resolved = excluded.resolved`, cfg.route.model, s.model, null);
      this.db.run('UPDATE runs SET model_used = ?, session_id = ?, api_key_source = ? WHERE id = ?', s.model, s.sessionId, s.apiKeySource, runId);
    }
  }

  finish(runId, entry, code, ctx) {
    this.active.delete(runId);
    if (!this.db.db) return; // app encerrando: o banco já fechou
    const { state } = entry;
    const s = state.summary();
    const failure = [s.resultText, s.errors, entry.stderr].filter(Boolean).join('\n');
    if (ctx.resumeId && !entry.cancelled && !s.numTurns && SESSION_GONE.test(failure)) { this.restartLostSession(runId, entry, ctx); return; }
    const { project, dirs, cfg, conv, prompt, skippedMemoryTokens } = ctx;
    const denials = state.denials().map(describeDenial);
    const mem = extractMemories(state.finalText() || s.resultText);
    const { items } = mem;
    const moved = extractHandoff(mem.clean);
    const { clean, questions } = extractQuestions(moved.clean);
    const handoff = project.general && !questions.length ? this.checkHandoff(moved.handoff) : null;
    let status; let error = null; let errorKind = null;
    const fail = (f) => { status = 'error'; error = f.text; errorKind = f.kind; };
    if (entry.blocked) fail({ kind: 'cobranca', text: entry.blocked });
    else if (entry.cancelled) status = 'cancelled';
    else if (!state.result) fail(explainFailure(entry.stderr, code));
    else if (s.isError) fail(explainFailure(failure, code, s));
    else if (questions.length) status = 'waiting_answer';
    else if (denials.length) status = 'waiting_permission';
    else status = 'success';

    const u = s.usage;
    const last = state.lastUsage || {};
    const contextTokens = (last.input_tokens || 0) + (last.cache_creation_input_tokens || 0) + (last.cache_read_input_tokens || 0);
    const model = state.model || cfg.route.model;
    this.db.run(`UPDATE runs SET status = ?, finished_at = ?, duration_ms = ?, model_used = ?, input_tokens = ?, output_tokens = ?, cache_create_tokens = ?, cache_read_tokens = ?,
      base_context = ?, cost_usd = ?, num_turns = ?, session_id = ?, error = ?, denials = ?, tool_counts = ?, files_read = ?, files_edited = ?, commands = ?, skills_used = ? WHERE id = ?`,
    status, nowIso(), s.durationMs || Date.now() - Date.parse(entry.startedAt), model, u.input, u.output, u.cacheCreate, u.cacheRead, state.baseContext,
    s.costUsd, s.numTurns, state.sessionId, error ? redact(error).slice(0, 2000) : null, JSON.stringify(denials), JSON.stringify(s.toolCounts),
    JSON.stringify(s.filesRead.slice(0, 200)), JSON.stringify(s.filesEdited.slice(0, 200)), JSON.stringify(s.commands.slice(0, 50)), JSON.stringify(s.skills), runId);

    if (state.sessionId && state.result && !(s.isError && !s.numTurns)) {
      this.db.run('UPDATE conversations SET claude_session_id = ?, last_model = ?, last_context_tokens = ?, cache_ttl_min = ?, updated_at = ? WHERE id = ?',
        state.sessionId, model, contextTokens, u.ttl1h ? 60 : 5, nowIso(), conv.id);
    } else if (entry.cancelled && !entry.blocked) {
      // Pausada no meio: a sessão continua gravada pelo Claude Code e dá para retomar de onde parou.
      if (state.sessionId && state.steps.length) {
        const ttl = last.cache_creation && last.cache_creation.ephemeral_1h_input_tokens ? 60 : conv.cache_ttl_min || 5;
        this.db.run('UPDATE conversations SET claude_session_id = ?, last_model = ?, last_context_tokens = ?, cache_ttl_min = ?, updated_at = ? WHERE id = ?', state.sessionId, model, contextTokens, ttl, nowIso(), conv.id);
      } else if (!conv.claude_session_id) this.db.run('UPDATE conversations SET carry = ? WHERE id = ?', this.buildCarry(conv.id), conv.id);
    }
    if (state.model && status !== 'error') this.db.run('UPDATE model_status SET last_ok_at = ? WHERE alias = ?', nowIso(), cfg.route.model);
    if (errorKind === 'modelo') {
      this.db.run(`INSERT INTO model_status(alias, last_error_at, last_error) VALUES(?, ?, ?) ON CONFLICT(alias) DO UPDATE SET last_error_at = excluded.last_error_at, last_error = excluded.last_error`, cfg.route.model, nowIso(), error.slice(0, 300));
    }
    if (s.modelUsage) this.economy.learnPrices(s.modelUsage);

    // Cérebro: resumo local de alterações + aprendizados sugeridos.
    let suggested = [];
    try {
      if (s.filesEdited.length && status !== 'error') this.brain.addSessionSummary(project.id, { prompt, filesEdited: s.filesEdited, commands: s.commands, resultText: clean, runId });
      if (items.length && this.settings.get('economy.autoLearn')) suggested = this.brain.addSuggestions(project.id, items);
    } catch (e) { /* memória é complementar; não derruba a execução */ }

    let econ = { waste: [], savings: [] };
    try {
      const packSkills = cfg.selected || [];
      const skillTokens = (name) => { const r = this.db.get('SELECT body_tokens FROM skills WHERE official_name = ? OR name = ?', name, name); return r ? r.body_tokens : 0; };
      econ = this.economy.recordRun({ id: runId, project_id: project.id, model_requested: cfg.route.model, route_source: cfg.route.source, skill_mode: ctx.skillMode, tools_profile: cfg.toolsProfile },
        state, { root: project.path, dirs, packSkills, skillTokens, contextTokens, skippedMemoryTokens, warmContext: ctx.warmContext });
      const keep = cfg.cacheKeep;
      // Só conta a economia se a 1ª chamada realmente releu o contexto do cache (medido).
      const first = state.calls[0];
      if (keep && keep.context > 0 && status !== 'error' && first && first.cr >= keep.context * 0.6) {
        const saved = ((this.economy.priceIn(keep.from) * 1.25 - this.economy.priceIn(keep.to) * 0.1) * keep.context) / 1e6;
        if (saved > 0) this.economy.add('saving', 'cache_preservado', { runId, projectId: project.id, tokens: keep.context, cost: saved, basis: 'estimado',
          detail: `O seletor escolheria ${keep.from}, mas a conversa estava com cache quente em ${keep.to}. Reler ${keep.context.toLocaleString('pt-BR')} tokens do cache em vez de recriá-los em outro modelo.` });
      }
      const cold = ctx.coldFresh;
      const avoided = cold && state.baseContext ? cold.context - state.baseContext : 0;
      if (avoided > 0 && status !== 'error') {
        this.economy.add('saving', 'sessao_nova_fria', { runId, projectId: project.id, tokens: avoided, cost: (this.economy.priceIn(model) * 1.25 * avoided) / 1e6, basis: 'estimado',
          detail: `Cache expirado com ${cold.context.toLocaleString('pt-BR')} tokens de conversa. A sessão nova começou com ${state.baseContext.toLocaleString('pt-BR')} (medido) em vez de regravar tudo.` });
      }
    } catch (e) { /* idem */ }

    const content = questions.length && status !== 'waiting_answer' ? [clean, questionsAsText(questions)].filter(Boolean).join('\n\n') : clean;
    const msg = this.addMessage(conv.id, 'assistant', content, {
      status, error, errorKind, model, steps: state.steps.filter((x) => x.kind === 'tool'), usage: u, costUsd: s.costUsd, durationMs: s.durationMs, numTurns: s.numTurns,
      denials, suggested: suggested.map((m) => ({ id: m.id, title: m.title, category: m.category })), waste: econ.waste.length, contextTokens, baseContext: state.baseContext,
      filesEdited: s.filesEdited, cacheTtl: u.ttl1h ? 60 : 5, questions: status === 'waiting_answer' ? questions : [],
      ...(handoff && status === 'success' ? { handoff } : {}),
    }, runId);

    // Notificações
    const total = u.input + u.output + u.cacheCreate + u.cacheRead;
    const title = conv.title.slice(0, 60);
    if (status === 'success') this.notify.add(entry.scheduleId ? 'agendamento' : 'tarefa', { title: entry.scheduleId ? `Agendamento concluído: ${title}` : handoff ? `Pronto para seguir no projeto ${handoff.name}` : 'Tarefa concluída', body: entry.scheduleId ? clean.slice(0, 180) : title, level: 'success', link: { view: 'chat', conversationId: conv.id } });
    else if (status === 'waiting_answer') this.notify.add('tarefa', { title: questions.length === 1 ? 'O Claude tem uma pergunta para você' : `O Claude tem ${questions.length} perguntas para você`, body: questions.map((q) => q.title).join(' · ').slice(0, 200), level: 'warn', link: { view: 'chat', conversationId: conv.id } });
    else if (status === 'waiting_permission') this.notify.add('tarefa', { title: 'O Claude aguarda sua autorização', body: denials.map((d) => `${d.tool} ${d.target}`).join(' · ').slice(0, 200), level: 'warn', link: { view: 'chat', conversationId: conv.id } });
    else if (status === 'error') {
      const kind = ['conexao', 'servidor', 'login'].includes(errorKind) ? 'conexao' : 'erro';
      this.notify.add(kind, { title: kind === 'conexao' ? 'O Claude não respondeu' : 'A tarefa parou com erro', body: (error || '').slice(0, 240), level: 'error', link: { view: 'chat', conversationId: conv.id } });
    }
    if (total > this.settings.get('alerts.runTokens')) this.notify.add('consumo', { title: 'Tarefa com consumo alto', body: `${total.toLocaleString('pt-BR')} tokens em "${title}".`, level: 'warn', link: { view: 'consumo' } });

    this.emit('event', { runId, conversationId: conv.id, projectId: project.id, scheduled: !!entry.scheduleId, type: 'done', status, message: msg, conversation: this.conversation(conv.id) });
    this.emit('finished', { runId, status, conversationId: conv.id, scheduleId: entry.scheduleId, text: clean, error });
    Promise.all([this.usage.scan(), this.usage.refreshAccount()]).then(() => {
      const cost = this.usage.todayCost();
      const limit = this.settings.get('alerts.dailyCost');
      if (limit > 0 && cost > limit) this.notify.add('consumo', { title: 'Consumo do dia acima do alerta', body: `Equivalente em API hoje: US$ ${cost.toFixed(2)} (estimado; não é cobrança da assinatura).`, level: 'warn', onceKey: 'daily-cost', link: { view: 'consumo' } });
      this.emit('event', { type: 'usage-updated' });
    }).catch(() => {});
  }

  // A sessão guardada pelo Claude Code não existe mais (ele apaga as de ~30 dias): refaz o pedido numa sessão
  // nova com o resumo local, sem o usuário precisar fazer nada.
  restartLostSession(runId, entry, { conv, request, userMsg }) {
    this.db.run("UPDATE runs SET status = 'cancelled', error = 'Sessão antiga indisponível; refeita com resumo.', finished_at = ? WHERE id = ?", nowIso(), runId);
    this.db.run('UPDATE conversations SET claude_session_id = NULL, carry = ? WHERE id = ?', this.buildCarry(conv.id, userMsg.id), conv.id);
    const note = this.addMessage(conv.id, 'local', 'O histórico antigo desta conversa não estava mais guardado no Claude. Ele continuou com um resumo do que já foi feito.', { restarted: true });
    this.emit('event', { runId, conversationId: conv.id, projectId: request.projectId, scheduled: !!entry.scheduleId, type: 'done', status: 'restarted', message: note, conversation: this.conversation(conv.id) });
    this.start({ ...request, conversationId: conv.id, retryMessage: userMsg }).catch((e) => {
      const msg = this.addMessage(conv.id, 'assistant', '', { status: 'error', error: e.message, errorKind: 'outro' }, runId);
      this.emit('event', { runId, conversationId: conv.id, projectId: request.projectId, type: 'done', status: 'error', message: msg, conversation: this.conversation(conv.id) });
    });
  }

  async cancel(runId) {
    const entry = this.active.get(runId);
    if (!entry) return false;
    entry.cancelled = true;
    await killTree(entry.proc.pid);
    return true;
  }

  cancelAll() { for (const id of this.active.keys()) this.cancel(id); }

  // Autoriza o que foi negado e continua a mesma sessão.
  async authorize(conversationId, { rules, always }) {
    const conv = this.conversation(conversationId);
    if (!conv) throw new Error('Conversa não encontrada');
    const clean = [...new Set((rules || []).map(String).filter((r) => r && r.length < 500))];
    if (!clean.length) throw new Error('Nada para autorizar.');
    if (always) {
      const p = this.projects.get(conv.project_id);
      this.projects.update(p.id, { allowed_tools: [...new Set([...p.allowed_tools, ...clean])] });
    }
    return this.start({ projectId: conv.project_id, conversationId, prompt: `Autorizei: ${clean.join(', ')}. Continue a tarefa de onde parou, sem refazer o que já foi feito.`,
      displayPrompt: `Autorização ${always ? 'permanente' : 'para esta tarefa'}: ${clean.join(', ')}`, options: this.lastRunOptions(conversationId), extraAllowed: clean });
  }

  // Respostas clicadas nas perguntas. `answers` segue a ordem das perguntas; null = o Claude decide.
  async answer(conversationId, { answers = [], note = '', options = {} } = {}) {
    const conv = this.conversation(conversationId);
    if (!conv) throw new Error('Conversa não encontrada');
    const questions = this.pendingQuestions(conversationId);
    if (!questions.length) throw new Error('Essas perguntas já foram respondidas.');
    const list = questions.map((q, i) => ({ title: q.title, answer: typeof answers[i] === 'string' ? answers[i].trim().slice(0, 2000) : '' }));
    const line = (a) => `- ${a.title} → ${a.answer || 'Decida você'}`;
    const extra = String(note || '').trim();
    const own = !!extra && !list.some((a) => a.answer); // respondeu escrevendo, sem clicar em nada
    return this.start({ projectId: conv.project_id, conversationId, options, userMeta: { answers: own ? [] : list, note: extra },
      prompt: [...(own ? [`Respostas às suas perguntas, com as minhas palavras:\n${extra}`] : ['Respostas às suas perguntas:', ...list.map(line), extra ? `\nTambém considere:\n${extra}` : '']), '\nAgora construa até o fim, sem novas perguntas. O que ainda faltar, decida e diga no final.'].filter(Boolean).join('\n'),
      displayText: own ? extra : [...list.map(line), extra].filter(Boolean).join('\n') });
  }

  // Retoma a tarefa pausada na mesma sessão, com a mesma configuração.
  async resume(conversationId) {
    const conv = this.conversation(conversationId);
    if (!conv) throw new Error('Conversa não encontrada');
    return this.start({ projectId: conv.project_id, conversationId, options: this.lastRunOptions(conversationId), displayPrompt: 'Continuar de onde parou',
      prompt: 'A tarefa foi pausada. Continue de onde parou, sem refazer o que já foi feito.' });
  }

  // Resumo local (sem IA) do que a conversa pediu, respondeu e tocou.
  buildCarry(conversationId, beforeId = null) {
    const msgs = this.db.all("SELECT role, content FROM messages WHERE conversation_id = ? AND role IN ('user','assistant') AND id < ? ORDER BY id DESC LIMIT 12", conversationId, beforeId || Number.MAX_SAFE_INTEGER).reverse();
    const runs = this.db.all('SELECT files_edited, files_read FROM runs WHERE conversation_id = ?', conversationId);
    const edited = [...new Set(runs.flatMap((r) => safeJson(r.files_edited, [])))].slice(0, 25);
    const read = [...new Set(runs.flatMap((r) => safeJson(r.files_read, [])))].filter((f) => !edited.includes(f)).slice(0, 15);
    const lines = [];
    const users = msgs.filter((m) => m.role === 'user');
    // Os dois últimos pedidos costumam ser a tarefa em andamento (pedido + respostas): vão quase inteiros.
    const asks = users.map((m, i) => m.content.replace(/\s+/g, ' ').slice(0, i >= users.length - 2 ? 900 : 220));
    if (asks.length) lines.push('Pedidos anteriores:\n' + asks.map((a) => `- ${a}`).join('\n'));
    const lastAnswer = [...msgs].reverse().find((m) => m.role === 'assistant' && m.content);
    if (lastAnswer) lines.push('Última resposta (resumo):\n' + lastAnswer.content.replace(/\s+/g, ' ').slice(0, 1500));
    if (edited.length) lines.push('Arquivos alterados: ' + edited.join(', '));
    if (read.length) lines.push('Arquivos consultados: ' + read.join(', '));
    return lines.join('\n\n').slice(0, 5000);
  }

  // Abre conversa nova levando um resumo local (sem IA) da anterior; com `projectId`, num outro projeto.
  continueFresh(conversationId, projectId = null) {
    const conv = this.conversation(conversationId);
    if (!conv) throw new Error('Conversa não encontrada');
    const carry = this.buildCarry(conversationId);
    const moving = projectId && projectId !== conv.project_id;
    const base = conv.title.replace(/ \(continuação\)$/, '');
    const fresh = this.createConversation(moving ? projectId : conv.project_id, moving ? base : `${base} (continuação)`);
    this.db.run('UPDATE conversations SET carry = ? WHERE id = ?', carry, fresh.id);
    this.addMessage(fresh.id, 'local', `${moving ? 'Veio da conversa livre' : 'Continuação de'} "${conv.title}". O resumo abaixo vai junto com a primeira mensagem (montado localmente, sem custo).\n\n${carry}`, { carry: true, from: conversationId });
    return this.conversation(fresh.id);
  }

  // Proposta de projeto vinda da conversa livre: "continuar" só vale para um projeto que existe.
  checkHandoff(plan) {
    if (!plan) return null;
    if (plan.action === 'novo') return plan;
    const target = this.projects.get(plan.projectId);
    return target && !target.general ? { ...plan, name: target.name } : null;
  }

  // Leva a conversa livre para um projeto e continua lá, com o resumo dela. O destino vem da proposta do Claude
  // (messageId), de um projeto escolhido (projectId) ou de uma pasta escolhida no diálogo do Windows (dir).
  async handoff(conversationId, { messageId = null, projectId = null, dir = null } = {}) {
    const conv = this.conversation(conversationId);
    if (!conv) throw new Error('Conversa não encontrada');
    const from = this.projects.get(conv.project_id);
    if (!from || !from.general) throw new Error('Só a conversa livre vai para um projeto.');
    if (this.isRunning(conv.id)) throw new Error('Espere o Claude terminar para levar a conversa.');
    let msg = null; let plan = null;
    if (messageId) {
      msg = this.db.get("SELECT id, meta FROM messages WHERE id = ? AND conversation_id = ? AND role = 'assistant'", messageId, conv.id);
      plan = msg && safeJson(msg.meta, {}).handoff;
      if (!plan) throw new Error('Esta sugestão de projeto não existe mais.');
      if (plan.done) return { ...plan.done, already: true };
    }
    let target; let created = false;
    if (projectId) target = this.projects.get(projectId);
    else if (dir) ({ project: target, created } = this.projects.openAt(dir, plan && plan.action === 'novo' ? plan.name : null));
    else if (plan && plan.action === 'continuar') target = this.projects.get(plan.projectId);
    else if (plan && plan.action === 'novo') ({ project: target, created } = this.projects.openAt(this.projects.checkNewPath(plan.path), plan.name));
    if (!target || target.general) throw new Error('Projeto não encontrado.');
    if (!target.exists) throw new Error(`A pasta do projeto não existe mais: ${target.path}`);

    const fresh = this.continueFresh(conv.id, target.id);
    const done = { projectId: target.id, conversationId: fresh.id, name: target.name };
    if (msg) { const meta = safeJson(msg.meta, {}); this.db.run('UPDATE messages SET meta = ? WHERE id = ?', JSON.stringify({ ...meta, handoff: { ...meta.handoff, done } }), msg.id); }
    this.addMessage(conv.id, 'local', `Continua no projeto **${target.name}**, com o resumo desta conversa.`, { handoff: done });
    this.projects.setActive(target.id);
    // O pedido escrito também escolhe o modelo: vai o resumo combinado (ou o último pedido), não só "continue".
    const lastAsk = this.db.get("SELECT content FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY id DESC LIMIT 1", conv.id);
    const what = (plan && plan.summary) || (lastAsk ? lastAsk.content.replace(/\s+/g, ' ').slice(0, 600) : '');
    try {
      const started = await this.start({ projectId: target.id, conversationId: fresh.id, displayPrompt: 'Continuar o que foi combinado na conversa livre',
        prompt: `Continue neste projeto o que combinamos na conversa livre (resumo acima)${what ? `: ${what}` : '.'}\nNão repita perguntas já respondidas lá.` });
      return { ...done, runId: started.runId, created };
    } catch (e) {
      return { ...done, created, error: e.message }; // a conversa já está no projeto: dá para seguir escrevendo lá
    }
  }
}

module.exports = { Runner, explainFailure, buildStaticPrompt, buildContext, buildGeneralContext, shouldStartFresh, keepWarmModel, ruleForDenial, describeDenial, TOOL_PROFILES, PERMISSION_MODES };
