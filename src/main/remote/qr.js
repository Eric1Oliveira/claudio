'use strict';
// QR Code (modo byte, correção L, versões 1 a 10): o bastante para o link de conexão, sem dependência.

// [blocos, dados por bloco] por grupo e bytes de correção por bloco, nível L (ISO/IEC 18004, tabela 9).
const BLOCKS = [null, [7, [1, 19]], [10, [1, 34]], [15, [1, 55]], [20, [1, 80]], [26, [1, 108]], [18, [2, 68]], [20, [2, 78]], [24, [2, 97]], [30, [2, 116]], [18, [2, 68], [2, 69]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512); const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function errorBytes(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next = new Array(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const rest = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f); }); }
  return rest.slice(data.length);
}

function codewords(bytes, version) {
  const [ec, ...groups] = BLOCKS[version];
  const total = groups.reduce((n, [c, d]) => n + c * d, 0);
  const bits = [];
  const put = (value, len) => { for (let i = len - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad);
  const blocks = []; let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) { const d = data.slice(at, at + size); at += size; blocks.push({ d, e: errorBytes(d, ec) }); }
  const out = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.d.length)); i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

const MASKS = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2,
  (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];

// Resto da divisão polinomial: protege as informações de formato e de versão.
function bch(value, poly, bits) { let v = value << bits; const top = poly.toString(2).length; while (v.toString(2).length >= top && v) v ^= poly << (v.toString(2).length - top); return (value << bits) | v; }

function build(version, words, mask) {
  const n = version * 4 + 17;
  const m = Array.from({ length: n }, () => new Array(n).fill(0)); const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) { m[r][c] = v ? 1 : 0; fixed[r][c] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) { const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(r0 + r, c0 + c, d !== 2 && d !== 4); }
  }
  const pos = ALIGN[version]; const last = pos[pos.length - 1];
  for (const r0 of pos) for (const c0 of pos) {
    if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === last) || (r0 === last && c0 === 6)) continue;
    for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  const format = bch((1 << 3) | mask, 0x537, 10) ^ 0x5412; // 01 = correção L
  const bit = (v, i) => (v >> i) & 1;
  for (let i = 0; i <= 5; i++) set(i, 8, bit(format, i));
  set(7, 8, bit(format, 6)); set(8, 8, bit(format, 7)); set(8, 7, bit(format, 8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(format, i));
  for (let i = 0; i < 8; i++) set(8, n - 1 - i, bit(format, i));
  for (let i = 8; i < 15; i++) set(n - 15 + i, 8, bit(format, i));
  set(n - 8, 8, 1);
  if (version >= 7) { const v = bch(version, 0x1f25, 12); for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3); const b = Math.floor(i / 3); set(a, b, bit(v, i)); set(b, a, bit(v, i)); } }
  let i = 0; const bits = words.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
      const c = right - j; const r = ((right + 1) & 2) === 0 ? n - 1 - vert : vert;
      if (fixed[r][c]) continue;
      const v = i < bits ? (words[i >> 3] >> (7 - (i & 7))) & 1 : 0; i++;
      m[r][c] = v ^ (MASKS[mask](r, c) === 0 ? 1 : 0);
    }
  }
  return m;
}

// Quanto menor, mais fácil de ler pela câmera.
function penalty(m) {
  const n = m.length; let score = 0; let dark = 0;
  const line = (get) => {
    for (let a = 0; a < n; a++) {
      let run = 1; let text = String(get(a, 0));
      for (let b = 1; b < n; b++) { const v = get(a, b); text += v; if (v === get(a, b - 1)) { run++; if (run === 5) score += 3; else if (run > 5) score++; } else run = 1; }
      for (const p of ['10111010000', '00001011101']) for (let k = text.indexOf(p); k !== -1; k = text.indexOf(p, k + 1)) score += 40;
    }
  };
  line((a, b) => m[a][b]); line((a, b) => m[b][a]);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { dark += m[r][c]; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3; }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

// Matriz de 0 e 1 (linhas × colunas), sem a borda branca.
function qrMatrix(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  const version = BLOCKS.findIndex((b, v) => b && bytes.length + (v < 10 ? 2 : 3) <= b.slice(1).reduce((n, [c, d]) => n + c * d, 0));
  if (version < 1) throw new Error('Texto longo demais para o QR Code.');
  const words = codewords(bytes, version);
  return MASKS.map((_, k) => build(version, words, k)).reduce((best, m) => { const s = penalty(m); return !best || s < best.s ? { m, s } : best; }, null).m;
}

module.exports = { qrMatrix };
