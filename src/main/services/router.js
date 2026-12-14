'use strict';
// Seletor de modelo por regras locais (sem IA): o mais econômico que dá conta, com motivo visível.
// Usa apenas os apelidos oficiais do Claude Code (haiku, sonnet, opus); o modelo exato vem do próprio CLI.

const { normalize } = require('../util');

const MODELS = [
  { alias: 'haiku', label: 'Haiku', tier: 1, note: 'Rápido e econômico: perguntas, leituras e ajustes pequenos.' },
  { alias: 'sonnet', label: 'Sonnet', tier: 2, note: 'Equilíbrio para implementar e corrigir código.' },
  { alias: 'opus', label: 'Opus', tier: 3, note: 'Mais capaz: arquitetura, problemas difíceis, mudanças amplas.' },
];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_LABEL = { low: 'baixo', medium: 'médio', high: 'alto', xhigh: 'muito alto', max: 'máximo' };
const LEVEL_LABEL = { simples: 'simples', comum: 'comum', complexo: 'complexo' };

const SIGNALS = {
  simples: [
    [/^(o que|oque|qual|quais|onde|quando|por que|porque|como funciona|me explica|explique|explica|resuma|resume|liste|listar|mostre|mostra|traduz|traduza)\b/, 'pergunta ou explicação'],
    [/\b(corrig\w* (o )?texto|ortografia|typo|renomei\w*|troqu\w* (a |o )?(cor|texto|titulo|label|nome)|mud\w* (a |o )?(cor|texto|titulo|label))\b/, 'ajuste pequeno de texto ou estilo'],
    [/\b(comentario|comente|docstring|readme)\b/, 'documentação curta'],
  ],
  comum: [
    [/\b(cri\w*|adicion\w*|implement\w*|corrij\w*|corrig\w*|ajust\w*|alter\w*|atualiz\w*|remov\w*|faz\w*|faca|faça|inclu\w*|integr\w*|conect\w*|escrev\w*|test\w*)\b/, 'pedido de alteração no código'],
    [/\b(quero|queria|preciso|gostaria|bora|vamos)\b.{0,24}\b(sistema|app|aplicativo|site|landing|plataforma|projeto|ferramenta|jogo|loja|painel|dashboard|pagina|tela|modulo|funcionalidade|integracao)\b/, 'criação de algo novo'],
    [/\b(bug|erro|falha|quebr\w*|nao funciona|não funciona)\b/, 'correção de defeito'],
    [/\b(componente|tela|pagina|página|botao|botão|formulario|formulário|funcao|função|endpoint|rota)\b/, 'mudança localizada'],
  ],
  complexo: [
    [/\b(arquitetura|arquitetural|redesenh\w*|reestrutur\w*|do zero|migr\w*|reescrev\w*)\b/, 'arquitetura ou reestruturação'],
    [/\brefator\w* (o |a )?(sistema|projeto|modulo|módulo|aplicativo|app|tudo|inteir\w*)/, 'refatoração ampla'],
    [/\b(seguranca|segurança|vulnerabilidade|criptograf\w*|autentica\w*|permiss\w*)\b/, 'segurança'],
    [/\b(desempenho|performance|concorrencia|concorrência|race condition|deadlock|vazamento de memoria|memory leak)\b/, 'desempenho ou concorrência'],
    [/\b(projeto inteiro|todo o projeto|varios arquivos|vários arquivos|todas as telas|sistema completo|plano de implementa\w*)\b/, 'muitas partes envolvidas'],
    [/\b(dificil|difícil|complex\w*|nao consigo resolver|não consigo resolver|ja tentei|já tentei)\b/, 'problema difícil'],
  ],
};

function detect(text) {
  const t = normalize(text);
  const hits = { simples: [], comum: [], complexo: [] };
  for (const [level, rules] of Object.entries(SIGNALS)) for (const [re, why] of rules) if (re.test(t)) hits[level].push(why);
  const fileMentions = (String(text).match(/[\w-]+\.(js|ts|tsx|jsx|css|html|py|json|sql|md|go|rs|vue|svelte)\b/g) || []).length;
  return { hits, length: String(text).length, fileMentions };
}

function classify(text) {
  const { hits, length, fileMentions } = detect(text);
  const reasons = [];
  let level;
  if (hits.complexo.length || length > 1500 || fileMentions > 4) {
    level = 'complexo';
    reasons.push(...hits.complexo);
    if (length > 1500) reasons.push('pedido longo e detalhado');
    if (fileMentions > 4) reasons.push(`${fileMentions} arquivos citados`);
  } else if (hits.comum.length && !(hits.simples.length && length < 160 && !hits.comum.some((w) => w === 'correção de defeito'))) {
    level = 'comum';
    reasons.push(...hits.comum.slice(0, 2));
  } else if (hits.simples.length || length < 120) {
    level = 'simples';
    reasons.push(...(hits.simples.length ? hits.simples : ['pedido curto sem sinais de alteração']));
  } else {
    level = 'comum';
    reasons.push('sem sinais claros; nível intermediário por segurança');
  }
  return { level, reasons: [...new Set(reasons)] };
}

function tierOf(alias) { const m = MODELS.find((x) => x.alias === alias); return m ? m.tier : 2; }

// Decide modelo e esforço. ctx: { settings, project, profile, override, escalate, unavailable:Set }
function route(text, ctx) {
  const { settings, project, profile, override = {}, escalate = false, unavailable = new Set() } = ctx;
  const map = settings.get('models.map');
  const why = [];
  let model; let effort; let level = null; let source;

  const manualModel = override.model && override.model !== 'auto' ? override.model : null;
  const manualEffort = override.effort && override.effort !== 'auto' ? override.effort : null;

  if (manualModel) { model = manualModel; source = 'manual'; why.push('escolha manual nesta tarefa'); }

  // Regras do projeto: { pattern, model, effort }
  if (!model && project && Array.isArray(project.model_rules)) {
    const t = normalize(text);
    for (const r of project.model_rules) {
      if (!r || !r.pattern) continue;
      let ok = false;
      try { ok = new RegExp(r.pattern, 'i').test(t); } catch { ok = t.includes(normalize(r.pattern)); }
      if (ok) { model = r.model; effort = r.effort && r.effort !== 'auto' ? r.effort : null; source = 'regra'; why.push(`regra do projeto "${r.pattern}"`); break; }
    }
  }
  if (!model && project && project.default_model && project.default_model !== 'auto') { model = project.default_model; source = 'projeto'; why.push('modelo padrão do projeto'); }
  if (!model && profile && profile.model && profile.model !== 'auto') { model = profile.model; source = 'perfil'; why.push(`perfil "${profile.name}"`); }
  const globalDefault = settings.get('models.defaultModel');
  if (!model && globalDefault && globalDefault !== 'auto') { model = globalDefault; source = 'padrao'; why.push('modelo padrão das configurações'); }

  if (!model) {
    const c = classify(text);
    level = c.level;
    source = 'auto';
    let pick = map[level] || map.comum;
    model = pick.model; effort = pick.effort;
    why.push(`tarefa ${LEVEL_LABEL[level]}: ${c.reasons.join(', ')}`);
    if (escalate && settings.get('models.escalate')) {
      const next = level === 'simples' ? 'comum' : 'complexo';
      if (next !== level) { pick = map[next]; model = pick.model; effort = pick.effort; level = next; why.push('subiu um nível porque a última tentativa falhou'); }
    }
  }

  // Respeita modelos que o Claude Code recusou nesta conta (não inventa alternativa: desce para o mais próximo).
  if (unavailable.has(model)) {
    const alt = MODELS.filter((m) => !unavailable.has(m.alias)).sort((a, b) => Math.abs(a.tier - tierOf(model)) - Math.abs(b.tier - tierOf(model)) || b.tier - a.tier)[0];
    if (alt) { why.push(`${model} indisponível nesta conta; usando ${alt.alias}`); model = alt.alias; }
  }

  if (manualEffort) effort = manualEffort;
  if (!effort && project && project.default_effort && project.default_effort !== 'auto') effort = project.default_effort;
  if (!effort && profile && profile.effort && profile.effort !== 'auto') effort = profile.effort;
  const ge = settings.get('models.defaultEffort');
  if (!effort && ge && ge !== 'auto') effort = ge;
  if (!effort) effort = tierOf(model) === 1 ? 'low' : tierOf(model) === 3 ? 'high' : 'medium';

  const label = (MODELS.find((m) => m.alias === model) || { label: model }).label;
  return { model, effort, level, source, reason: `${label} · esforço ${EFFORT_LABEL[effort] || effort} — ${why.join('; ')}` };
}

// Atalhos que não precisam de IA (0 tokens).
const LOCAL_ACTIONS = [
  { id: 'open-folder', label: 'Abrir pasta do projeto', re: /\b(abr\w*|mostr\w*) (a )?pasta\b/ },
  { id: 'open-vscode', label: 'Abrir no VS Code', re: /\b(abr\w*) .*(vs ?code|vscode|editor)\b/ },
  { id: 'git-status', label: 'Ver alterações (git status)', re: /\b(git status|status do git|o que (foi )?mud\w*|alteracoes pendentes|alterações pendentes|nao commitad\w*|não commitad\w*)\b/ },
  { id: 'git-log', label: 'Últimos commits (git log)', re: /\b(git log|ultimos commits|últimos commits|historico de commits|histórico de commits)\b/ },
  { id: 'limits', label: 'Ver limite da assinatura', re: /\b(de limite|limite (da|de|do) (janela|sessao|semana|assinatura|uso|conta|plano)|limite semanal|janela de 5 ?h|uso da (semana|janela|assinatura|conta)|quanto (falta|resta|sobrou))\b/ },
  { id: 'tree', label: 'Ver estrutura de pastas', re: /\b(estrutura (de pastas|do projeto)|arvore de (pastas|arquivos)|árvore de (pastas|arquivos)|liste? (os )?arquivos|quais arquivos)\b/ },
];
function localSuggestions(text) {
  const t = normalize(text);
  if (t.length > 160) return [];
  return LOCAL_ACTIONS.filter((a) => a.re.test(t)).map(({ id, label }) => ({ id, label }));
}

module.exports = { route, classify, localSuggestions, MODELS, EFFORTS, EFFORT_LABEL, tierOf };
