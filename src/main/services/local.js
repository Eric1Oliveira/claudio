'use strict';
// Ações locais que dispensam IA (0 tokens): abrir pasta/VS Code e consultas somente leitura do git.

const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || (err && err.message) || '').trim() });
    });
  });
}

async function findVSCode() {
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
  ];
  const where = await run('where.exe', ['code'], undefined);
  if (where.ok) for (const line of where.out.split(/\r?\n/)) candidates.push(path.join(path.dirname(line.trim()), '..', 'Code.exe'));
  return candidates.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
}

class LocalActions {
  constructor({ shell }) { this.shell = shell; }

  async openFolder(p) {
    const err = await this.shell.openPath(p);
    if (err) throw new Error(err);
    return { title: 'Pasta aberta no Explorer', output: p };
  }

  async openVSCode(p) {
    const exe = await findVSCode();
    if (exe) {
      const child = spawn(exe, [p], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
    } else {
      await this.shell.openExternal('vscode://file/' + p.replace(/\\/g, '/'));
    }
    return { title: 'Projeto aberto no VS Code', output: p };
  }

  async git(p, kind) {
    const args = kind === 'log' ? ['-C', p, 'log', '--oneline', '--decorate', '-n', '15', '--', '.'] : ['-C', p, 'status', '--short', '--branch', '--', '.'];
    const r = await run('git', args, p);
    if (!r.ok) return { title: kind === 'log' ? 'Últimos commits' : 'Alterações (git status)', output: /not a git repository/i.test(r.err) ? 'Esta pasta não é um repositório git.' : r.err || 'git não encontrado.' };
    return { title: kind === 'log' ? 'Últimos commits' : 'Alterações (git status)', output: r.out || 'Nada pendente: a árvore está limpa.' };
  }
}

module.exports = { LocalActions };
