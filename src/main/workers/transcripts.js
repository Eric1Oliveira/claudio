'use strict';
// Worker: lê de forma incremental os transcripts locais do Claude Code (~/.claude/projects/**.jsonl)
// e extrai só os números de uso de cada resposta. Nenhum texto de conversa sai daqui.

const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');

function listFiles(root) {
  const out = [];
  function walk(dir, depth) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth < 4) walk(full, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(full);
    }
  }
  walk(root, 0);
  return out;
}

function readFrom(file, offset, size) {
  const len = size - offset;
  if (len <= 0) return { text: '', consumed: 0 };
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(Math.min(len, 64 * 1024 * 1024));
    const n = fs.readSync(fd, buf, 0, buf.length, offset);
    const slice = buf.subarray(0, n);
    const last = slice.lastIndexOf(0x0a);
    if (last < 0) return { text: '', consumed: 0 };
    return { text: slice.subarray(0, last).toString('utf8'), consumed: last + 1 };
  } finally { fs.closeSync(fd); }
}

function run() {
  const { root, known } = workerData; // known: { [path]: { size, mtime, offset } }
  const files = listFiles(root);
  const rows = []; const offsets = [];
  for (const file of files) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    const prev = known[file];
    let offset = prev ? prev.offset : 0;
    if (prev && st.size < prev.offset) offset = 0; // arquivo reescrito
    if (prev && prev.size === st.size && prev.mtime === st.mtimeMs) continue;
    const { text, consumed } = readFrom(file, offset, st.size);
    for (const line of text.split('\n')) {
      if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      if (j.type !== 'assistant' || !j.message || !j.message.usage) continue;
      const m = j.message;
      if (!m.id || m.model === '<synthetic>') continue;
      const u = m.usage;
      rows.push([m.id, j.timestamp || new Date(st.mtimeMs).toISOString(), j.sessionId || null, j.cwd || null, m.model || null,
        u.input_tokens || 0, u.output_tokens || 0, u.cache_creation_input_tokens || 0, u.cache_read_input_tokens || 0]);
    }
    offsets.push([file, st.size, st.mtimeMs, offset + consumed]);
    if (rows.length > 20000) { parentPort.postMessage({ type: 'batch', rows: rows.splice(0), offsets: offsets.splice(0) }); }
  }
  parentPort.postMessage({ type: 'batch', rows, offsets });
  parentPort.postMessage({ type: 'done', files: files.length });
}

try { run(); } catch (e) { parentPort.postMessage({ type: 'error', message: String(e && e.message || e) }); }
