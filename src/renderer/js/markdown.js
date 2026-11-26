// Markdown → DOM seguro (sem innerHTML). Suporta o que o Claude costuma escrever.
import { h, icon, copyText } from './ui.js';

const INLINE = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?!\w)|(?<![\w_])_(?!\s)([^_\n]+?)_(?!\w)|~~([\s\S]+?)~~|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"`])/g;

function inline(text, onLink) {
  const out = [];
  let last = 0; let m;
  const re = new RegExp(INLINE.source, 'g'); // um por chamada: a função é recursiva
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[2] != null) out.push(h('code', m[2]));
    else if (m[3] != null || m[4] != null) out.push(h('strong', inline(m[3] ?? m[4], onLink)));
    else if (m[5] != null || m[6] != null) out.push(h('em', inline(m[5] ?? m[6], onLink)));
    else if (m[7] != null) out.push(h('del', inline(m[7], onLink)));
    else if (m[8] != null) out.push(link(m[8], m[9], onLink));
    else if (m[10] != null) out.push(link(m[10], m[10], onLink));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function link(label, href, onLink) {
  if (/^https?:\/\//i.test(href)) return h('a', { href: '#', title: href, onclick: (e) => { e.preventDefault(); onLink && onLink(href); } }, label);
  return h('code', { title: href }, label); // caminho de arquivo: só exibe
}

export function renderMarkdown(src, { onLink } = {}) {
  const root = h('div', { class: 'md' });
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  const para = [];
  const flushPara = () => { if (para.length) { root.append(h('p', inline(para.join('\n'), onLink).flatMap((n) => (typeof n === 'string' ? splitBreaks(n) : [n])))); para.length = 0; } };

  while (i < lines.length) {
    const line = lines[i];
    const fence = /^(\s*)(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      flushPara();
      const marker = fence[2]; const lang = fence[3]; const code = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) { code.push(lines[i]); i++; }
      i++;
      const text = code.join('\n');
      root.append(h('pre', lang ? h('span', { class: 'lang' }, lang) : null,
        h('button', { class: 'btn btn-ghost btn-sm btn-icon copy', title: 'Copiar', 'aria-label': 'Copiar código', onclick: () => copyText(text) }, icon('copy')),
        h('code', text)));
      continue;
    }
    if (!line.trim()) { flushPara(); i++; continue; }
    const head = /^(#{1,6})\s+(.*)$/.exec(line);
    if (head) { flushPara(); root.append(h('h' + Math.min(4, head[1].length), inline(head[2].replace(/\s+#+\s*$/, ''), onLink))); i++; continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { flushPara(); root.append(h('hr')); i++; continue; }
    if (/^\s*>/.test(line)) {
      flushPara(); const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      const bq = renderMarkdown(q.join('\n'), { onLink }); root.append(h('blockquote', [...bq.childNodes])); continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushPara();
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const header = cells(line); i += 2; const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(cells(lines[i])); i++; }
      root.append(h('table', h('thead', h('tr', header.map((c) => h('th', inline(c, onLink))))), h('tbody', rows.map((r) => h('tr', r.map((c) => h('td', inline(c, onLink))))))));
      continue;
    }
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      const ordered = /\d/.test(li[2]);
      const list = h(ordered ? 'ol' : 'ul');
      const baseIndent = li[1].length;
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m) {
          if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && list.lastChild) { list.lastChild.append(' ', ...inline(lines[i].trim(), onLink)); i++; continue; }
          break;
        }
        if (m[1].length > baseIndent + 1 && list.lastChild) {
          const sub = []; while (i < lines.length && /^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i]) && /^(\s*)/.exec(lines[i])[1].length > baseIndent + 1) { sub.push(lines[i].slice(baseIndent + 2)); i++; }
          const nested = renderMarkdown(sub.join('\n'), { onLink }); list.lastChild.append(...nested.childNodes); continue;
        }
        const task = /^\[( |x)\]\s+(.*)$/i.exec(m[3]);
        list.append(h('li', task ? [task[1].toLowerCase() === 'x' ? '☑ ' : '☐ ', ...inline(task[2], onLink)] : inline(m[3], onLink)));
        i++;
      }
      root.append(list); continue;
    }
    para.push(line); i++;
  }
  flushPara();
  return root;
}

function splitBreaks(s) {
  const parts = s.split('\n'); const out = [];
  parts.forEach((p, idx) => { if (idx) out.push(h('br')); out.push(p); });
  return out;
}
