'use strict';
// Economia inteligente: detecta desperdício nas execuções e registra economias estimadas,
// sempre com a base declarada (medido x estimado). Nada é afirmado sem dado que sustente.

const { nowIso, estTokens } = require('../util');
const { isInside } = require('./projects');

// Preço de referência por milhão de tokens de entrada (saída = 5x), só para estimativas.
// Quando o Claude Code informa o custo de uma execução, o preço real do modelo é aprendido dele.
const FAMILY_PRICE = { haiku: 1, sonnet: 3, opus: 5 };
function family(model) {
  const m = String(model || '').toLowerCase();
  if (m.includes('haiku')) return 'haiku';
  if (m.includes('opus')) return 'opus';
  return 'sonnet';
}
const weighted = (u) => (u.input || 0) + 1.25 * (u.cacheCreate || 0) + 0.1 * (u.cacheRead || 0) + 5 * (u.output || 0);

const KIND_LABEL = {
  leitura_repetida: 'Leitura repetida do mesmo arquivo',
  busca_duplicada: 'Busca duplicada',
  verificacao_repetida: 'Verificação repetida sem alteração',
  fora_do_projeto: 'Acesso fora do diretório do projeto',
  contexto_grande: 'Contexto inicial grande',
  conversa_longa: 'Conversa longa (contexto acumulado)',
  skill_fora_do_pacote: 'Skill fora do pacote do projeto',
  modelo_economico: 'Modelo mais econômico que o de referência',
  sem_skills: 'Sessão sem lista de skills',
  atalho_local: 'Resolvido sem IA (atalho local)',
  memoria_nao_repetida: 'Contexto do cérebro não repetido',
  cache: 'Cache de contexto do Claude Code',
  cache_preservado: 'Modelo mantido para aproveitar o cache',
  cache_perdido: 'Cache perdido (contexto regravado)',
  sessao_nova_fria: 'Conversa fria continuada em sessão nova',
};

class Economy {
  constructor(db, settings) { this.db = db; this.settings = settings; }

  priceIn(model) {
    const learned = this.settings.get('economy.learnedPrices') || {};
    if (model && learned[model]) return learned[model];
    return FAMILY_PRICE[family(model)];
  }

  learnPrices(modelUsage) {
    if (!modelUsage || typeof modelUsage !== 'object') return;
    const learned = { ...(this.settings.get('economy.learnedPrices') || {}) };
    for (const [model, u] of Object.entries(modelUsage)) {
      const w = weighted({ input: u.inputTokens, cacheCreate: u.cacheCreationInputTokens, cacheRead: u.cacheReadInputTokens, output: u.outputTokens });
      if (w > 2000 && u.costUSD > 0) learned[model] = Math.round((u.costUSD / w) * 1e6 * 1000) / 1000;
    }
    this.settings.set('economy.learnedPrices', learned);
  }

  estimateCost(model, usage) { return (this.priceIn(model) * weighted(usage)) / 1e6; }

  add(type, kind, { runId = null, projectId = null, title, detail = '', tokens = 0, cost = 0, basis = 'estimado' }) {
    if (!tokens && !cost && type === 'saving') return null;
    return this.db.insert(`INSERT INTO economy_events(type, kind, run_id, project_id, title, detail, tokens, cost, basis, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, type, kind, runId, projectId, title || KIND_LABEL[kind] || kind, detail, Math.round(tokens), cost, basis, nowIso());
  }

  // Analisa a sequência de ferramentas de uma execução.
  analyzeTools(tools, { root, dirs = [] }) {
    const waste = [];
    const reads = new Map(); const searches = new Map(); const commands = new Map();
    let editsSinceStart = 0;
    for (const t of tools) {
      const i = t.input || {};
      const p = i.file_path || i.notebook_path || i.path;
      if (p && /^[a-zA-Z]:[\\/]|^\//.test(String(p)) && dirs.length && !dirs.some((d) => isInside(p, d))) {
        waste.push({ kind: 'fora_do_projeto', detail: `${t.name}: ${p}`, tokens: estTokens(t.chars) });
      }
      if (t.name === 'Edit' || t.name === 'Write' || t.name === 'MultiEdit' || t.name === 'NotebookEdit') {
        editsSinceStart++;
        const key = String(i.file_path || i.notebook_path || '').toLowerCase();
        for (const k of [...reads.keys()]) if (k.startsWith(key + '|')) reads.delete(k);
        commands.clear();
        continue;
      }
      if (t.name === 'Read') {
        const key = `${String(i.file_path || '').toLowerCase()}|${i.offset || ''}|${i.limit || ''}`;
        if (reads.has(key)) waste.push({ kind: 'leitura_repetida', detail: t.target || i.file_path, tokens: estTokens(t.chars) });
        else reads.set(key, true);
      } else if (t.name === 'Grep' || t.name === 'Glob') {
        const key = [t.name, i.pattern, i.path, i.glob, i.type, i.output_mode].join('|');
        if (searches.has(key)) waste.push({ kind: 'busca_duplicada', detail: `${t.name} "${i.pattern}"`, tokens: estTokens(t.chars) });
        else searches.set(key, true);
      } else if (t.name === 'Bash' || t.name === 'PowerShell') {
        const key = String(i.command || '').trim();
        if (key && commands.has(key)) waste.push({ kind: 'verificacao_repetida', detail: key.slice(0, 140), tokens: estTokens(t.chars) });
        else if (key) commands.set(key, true);
      }
    }
    return waste;
  }

  medianBase(where, ...params) {
    const rows = this.db.all(`SELECT base_context b FROM runs WHERE base_context > 0 AND ${where} ORDER BY started_at DESC LIMIT 25`, ...params);
    if (rows.length < 1) return null;
    const v = rows.map((r) => r.b).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  }

  // Registra desperdícios e economias de uma execução concluída.
  recordRun(run, state, ctx) {
    const s = state.summary();
    const out = { waste: [], savings: [] };
    const model = state.model || run.model_requested;
    const tools = [...state.tools.values()];
    for (const w of this.analyzeTools(tools, { root: ctx.root, dirs: ctx.dirs })) {
      this.add('waste', w.kind, { runId: run.id, projectId: run.project_id, detail: w.detail, tokens: w.tokens, cost: this.estimateCost(model, { input: w.tokens }), basis: 'estimado' });
      out.waste.push(w);
    }
    for (const skill of s.skills) {
      if (ctx.packSkills && ctx.packSkills.length && run.skill_mode === 'default' && !ctx.packSkills.includes(skill)) {
        this.add('waste', 'skill_fora_do_pacote', { runId: run.id, projectId: run.project_id, detail: skill, tokens: ctx.skillTokens(skill), basis: 'estimado' });
      }
    }
    const base = state.baseContext || 0;
    if (base > 45000 && run.skill_mode === 'default') {
      const lean = this.medianBase("skill_mode = 'none'");
      this.add('waste', 'contexto_grande', { runId: run.id, projectId: run.project_id, tokens: lean ? Math.max(0, base - lean) : 0,
        detail: lean ? `Início com ${base.toLocaleString('pt-BR')} tokens; sessões sem skills começaram com ${lean.toLocaleString('pt-BR')} (medido).`
          : `Início com ${base.toLocaleString('pt-BR')} tokens. Rode uma tarefa com o perfil Econômico para medir a diferença.`, basis: lean ? 'medido' : 'estimado' });
    }
    if (ctx.contextTokens && ctx.contextTokens > this.settings.get('economy.warnContextTokens')) {
      this.add('waste', 'conversa_longa', { runId: run.id, projectId: run.project_id, tokens: 0,
        detail: `A conversa já envia ${ctx.contextTokens.toLocaleString('pt-BR')} tokens por chamada. Continue em uma nova conversa com resumo.`, basis: 'medido' });
    }

    // Cache perdido: com o cache funcionando, cada chamada relê tudo o que a anterior enviou.
    // O que ela deixou de reler e precisou regravar custou 1,25× em vez de 0,1× (dados do Claude Code).
    const calls = state.calls || [];
    let lost = 0; let misses = 0;
    calls.forEach((c, i) => {
      const prev = i ? calls[i - 1].ctx : (ctx.warmContext || 0);
      const miss = Math.min(prev, c.ctx) - c.cr;
      if (prev > 0 && miss > 10000 && c.cr < prev * 0.6) { lost += Math.min(miss, c.cc); misses++; }
    });
    if (lost > 0) {
      this.add('waste', 'cache_perdido', { runId: run.id, projectId: run.project_id, tokens: lost, cost: (this.priceIn(model) * 1.15 * lost) / 1e6, basis: 'medido',
        detail: `${misses} chamada(s) regravaram ${lost.toLocaleString('pt-BR')} tokens que deveriam ser relidos do cache. Causas comuns: trocar de modelo, de ferramentas ou de skills no meio da conversa, ou conectores MCP ligados.` });
      out.waste.push({ kind: 'cache_perdido' });
    }

    // Economias
    const usage = s.usage;
    const actualCost = s.costUsd != null ? s.costUsd : this.estimateCost(model, usage);
    const baseline = this.settings.get('economy.baselineModel');
    if (run.route_source === 'auto' && family(model) !== family(baseline)) {
      const pa = this.priceIn(model); const pb = FAMILY_PRICE[family(baseline)];
      if (pb > pa) {
        const saved = actualCost * (pb / pa - 1);
        this.add('saving', 'modelo_economico', { runId: run.id, projectId: run.project_id, cost: saved, tokens: 0,
          detail: `${family(model)} no lugar de ${family(baseline)} (referência). Custo equivalente real ${fmtUsd(actualCost)}; em ${family(baseline)} seria ~${fmtUsd(actualCost + saved)}.`, basis: 'estimado' });
        out.savings.push('modelo_economico');
      }
    }
    if (run.skill_mode === 'none' && base > 0) {
      const full = this.medianBase("skill_mode = 'default' AND tools_profile = ?", run.tools_profile || 'completo');
      if (full && full > base) {
        const diff = full - base; const turns = Math.max(1, s.numTurns || 1);
        const cost = (this.priceIn(model) * (1.25 * diff + 0.1 * diff * (turns - 1))) / 1e6;
        this.add('saving', 'sem_skills', { runId: run.id, projectId: run.project_id, tokens: diff * turns, cost,
          detail: `Contexto inicial de ${base.toLocaleString('pt-BR')} tokens contra ${full.toLocaleString('pt-BR')} nas sessões com todas as skills (mediana medida), em ${turns} chamada(s).`, basis: 'medido' });
      }
    }
    if (ctx.skippedMemoryTokens > 0) {
      this.add('saving', 'memoria_nao_repetida', { runId: run.id, projectId: run.project_id, tokens: ctx.skippedMemoryTokens,
        cost: this.estimateCost(model, { input: ctx.skippedMemoryTokens }), detail: 'Notas do cérebro que já estavam nesta conversa não foram enviadas de novo.', basis: 'estimado' });
    }
    if (usage.cacheRead > 0) {
      const cost = (this.priceIn(model) * 0.9 * usage.cacheRead) / 1e6;
      this.add('saving', 'cache', { runId: run.id, projectId: run.project_id, tokens: usage.cacheRead, cost,
        detail: 'Tokens relidos do cache custam 10% do preço normal (dado do Claude Code). Mérito do Claude Code; o CLAUDIO só preserva o cache ao manter o mesmo contexto ao continuar.', basis: 'medido' });
    }
    return out;
  }

  recordLocalAction(projectId, label) {
    const base = this.medianBase('1 = 1');
    if (!base) return;
    this.add('saving', 'atalho_local', { projectId, tokens: base, cost: this.estimateCost('sonnet', { cacheCreate: base }), basis: 'estimado',
      detail: `"${label}" feito localmente. Uma sessão nova começaria com ~${base.toLocaleString('pt-BR')} tokens (mediana das suas execuções).` });
  }

  summary(days = 30) {
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const observed = this.db.get(`SELECT COALESCE(SUM(input),0) input, COALESCE(SUM(output),0) output, COALESCE(SUM(cache_create),0) cc, COALESCE(SUM(cache_read),0) cr, COUNT(*) calls FROM usage_events WHERE ts >= ?`, since);
    const byModel = this.db.all('SELECT model, SUM(input) input, SUM(output) output, SUM(cache_create) cc, SUM(cache_read) cr FROM usage_events WHERE ts >= ? GROUP BY model', since);
    let observedCost = 0;
    for (const m of byModel) observedCost += this.estimateCost(m.model, { input: m.input, output: m.output, cacheCreate: m.cc, cacheRead: m.cr });
    const agg = (type) => this.db.all(`SELECT kind, COUNT(*) n, SUM(tokens) tokens, SUM(cost) cost, MAX(basis) basis FROM economy_events WHERE type = ? AND created_at >= ? GROUP BY kind ORDER BY cost DESC, tokens DESC`, type, since)
      .map((r) => ({ ...r, label: KIND_LABEL[r.kind] || r.kind }));
    const savings = agg('saving'); const waste = agg('waste');
    const savedApp = savings.filter((s) => s.kind !== 'cache').reduce((n, s) => n + (s.cost || 0), 0);
    const cacheSaved = savings.filter((s) => s.kind === 'cache').reduce((n, s) => n + (s.cost || 0), 0);
    const observedTokens = observed.input + observed.output + observed.cc + observed.cr;
    return {
      days,
      observed: { ...observed, tokens: observedTokens, cost: observedCost },
      savedCost: savedApp,
      cacheSaved,
      percent: observedCost + savedApp > 0 ? savedApp / (observedCost + savedApp) : null,
      savings, waste,
      enough: observed.calls > 0 && savings.length > 0,
    };
  }

  history(limit = 80) {
    return this.db.all(`SELECT e.*, p.name project_name FROM economy_events e LEFT JOIN projects p ON p.id = e.project_id ORDER BY e.id DESC LIMIT ?`, limit)
      .map((r) => ({ ...r, label: KIND_LABEL[r.kind] || r.kind }));
  }

  // Recomendações baseadas nos dados (sem IA).
  recommendations(skillsListingTokens) {
    const recs = [];
    const s = this.summary(14);
    const top = s.waste[0];
    if (top) recs.push({ title: `Principal desperdício: ${top.label.toLowerCase()}`, detail: `${top.n} ocorrência(s) em 14 dias, ~${Math.round(top.tokens || 0).toLocaleString('pt-BR')} tokens.` });
    const heavy = this.db.get("SELECT COUNT(*) n FROM runs WHERE started_at >= ? AND model_used LIKE '%opus%' AND level = 'simples'", new Date(Date.now() - 14 * 86400000).toISOString());
    if (heavy && heavy.n) recs.push({ title: 'Tarefas simples rodaram no Opus', detail: `${heavy.n} vez(es). Deixe o modelo em Automático para elas irem ao Haiku.` });
    const full = this.medianBase("skill_mode = 'default'"); const lean = this.medianBase("skill_mode = 'none'");
    if (full && lean && full > lean) recs.push({ title: 'Skills custam contexto em toda sessão nova', detail: `Medido: ${full.toLocaleString('pt-BR')} tokens com todas as skills contra ${lean.toLocaleString('pt-BR')} sem. Use pacotes por projeto.` });
    else if (skillsListingTokens > 1500) recs.push({ title: 'Lista de skills grande', detail: `As descrições das skills ativas somam ~${skillsListingTokens.toLocaleString('pt-BR')} tokens (estimado pelo tamanho do texto) em cada sessão nova.` });
    const long = this.db.get('SELECT COUNT(*) n FROM conversations WHERE last_context_tokens > ?', this.settings.get('economy.warnContextTokens'));
    if (long && long.n) recs.push({ title: 'Conversas longas', detail: `${long.n} conversa(s) já passaram do limite de contexto que você definiu. Continue em nova conversa com resumo.` });
    return recs;
  }
}

function fmtUsd(v) { return 'US$ ' + (v || 0).toFixed(v < 0.1 ? 4 : 2); }

module.exports = { Economy, family, weighted, KIND_LABEL, FAMILY_PRICE };
