'use strict';
// Utilidades compartilhadas do processo principal (sem dependências).

const crypto = require('crypto');

const nowIso = () => new Date().toISOString();

function safeJson(text, fallback) {
  if (text == null || text === '') return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}

function sha1(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex');
}

// Estimativa grosseira usada só quando não há dado oficial: ~4 caracteres por token.
const estTokens = (chars) => Math.round((Number(chars) || 0) / 4);

// Remove qualquer coisa parecida com credencial antes de gravar texto vindo de processos.
const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_\-]{8,}/g,
  /(Bearer\s+)[A-Za-z0-9._\-]{16,}/gi,
  /("?(?:access|refresh|oauth|api)_?token"?\s*[:=]\s*"?)[^"\s,}]{8,}/gi,
  /(ANTHROPIC_API_KEY\s*=\s*)\S+/gi,
];
function redact(text) {
  let out = String(text == null ? '' : text);
  for (const re of SECRET_PATTERNS) out = out.replace(re, (m, p1) => (typeof p1 === 'string' ? p1 : '') + '[oculto]');
  return out;
}

function clampStr(value, max = 20000) {
  const s = String(value == null ? '' : value);
  return s.length > max ? s.slice(0, max) : s;
}

// Normaliza texto para comparação (sem acento, minúsculo, espaços simples).
function normalize(text) {
  return String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

const STOP = new Set('a o e de da do das dos em no na nos nas um uma para por com que se ao os as é ou mais como mas the and of to in for on is it this that sem sobre ja já nao não sim isso esse essa este esta'.split(' '));
function keywords(text, max = 12) {
  const words = normalize(text).replace(/[^a-z0-9_\-\s]/g, ' ').split(' ');
  const out = [];
  for (const w of words) {
    if (w.length < 3 || STOP.has(w) || out.includes(w)) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

function jaccard(a, b) {
  const A = new Set(keywords(a, 200)); const B = new Set(keywords(b, 200));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

// Erros do sistema operacional chegam em inglês e com código; traduz os que o usuário pode resolver.
const SYSTEM_ERRORS = {
  ENOENT: 'O arquivo ou a pasta não foi encontrado. Confira se ele ainda existe e tente de novo.',
  EACCES: 'O Windows não deu permissão para isso. Feche programas que estejam usando o arquivo ou escolha outra pasta.',
  EPERM: 'O Windows não deu permissão para isso. Feche programas que estejam usando o arquivo ou escolha outra pasta.',
  EBUSY: 'O arquivo está em uso por outro programa. Feche-o e tente de novo.',
  ENOSPC: 'O disco está cheio. Libere espaço e tente de novo.',
};
function friendlyError(e) {
  const msg = e && e.message ? e.message : String(e);
  if (e && SYSTEM_ERRORS[e.code]) return SYSTEM_ERRORS[e.code];
  if (/database is locked|SQLITE_BUSY/i.test(msg)) return 'Os dados do CLAUDIO estavam ocupados. Tente de novo em alguns segundos.';
  return msg;
}

module.exports = { friendlyError, nowIso, safeJson, sha1, estTokens, redact, clampStr, normalize, keywords, jaccard };
