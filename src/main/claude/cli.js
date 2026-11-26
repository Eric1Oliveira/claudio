'use strict';
// Localiza e conversa com o Claude Code instalado na máquina (nunca com a API paga diretamente).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

// Variáveis que fariam o Claude Code cobrar fora da assinatura (API paga ou nuvem de terceiros).
const PAID_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  'AWS_BEARER_TOKEN_BEDROCK',
];

function exists(p) { try { return !!p && fs.statSync(p).isFile(); } catch { return false; } }

function whereAll(cmd) {
  return new Promise((resolve) => {
    execFile('where.exe', [cmd], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
      if (err) return resolve([]);
      resolve(String(stdout).split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
    });
  });
}

// Converte um caminho encontrado em { command, prefixArgs, runAsNode } executável sem shell.
function launcherFor(found) {
  const lower = found.toLowerCase();
  if (lower.endsWith('.exe')) return { command: found, prefixArgs: [], runAsNode: false, origin: found };
  if (lower.endsWith('.cmd') || lower.endsWith('.ps1') || !path.extname(lower)) {
    // Instalação via npm: roda o pacote com o próprio Electron em modo Node (sem depender de shell).
    const pkg = path.join(path.dirname(found), 'node_modules', '@anthropic-ai', 'claude-code');
    for (const exe of ['bin/claude.exe', 'claude.exe']) {
      if (exists(path.join(pkg, exe))) return { command: path.join(pkg, exe), prefixArgs: [], runAsNode: false, origin: found };
    }
    for (const js of ['cli.js', 'cli.mjs']) {
      if (exists(path.join(pkg, js))) return { command: process.execPath, prefixArgs: [path.join(pkg, js)], runAsNode: true, origin: found };
    }
  }
  return null;
}

class ClaudeCli {
  constructor(settings) {
    this.settings = settings;
    this.launcher = null;
    this.info = { found: false, version: null, auth: null, checkedAt: null, error: null };
  }

  async locate() {
    const manual = this.settings.get('claude.path');
    const candidates = [];
    if (manual) candidates.push(manual);
    candidates.push(path.join(os.homedir(), '.local', 'bin', 'claude.exe'));
    candidates.push(...(await whereAll('claude')));
    for (const c of candidates) {
      if (!exists(c)) continue;
      const l = launcherFor(c);
      if (l) { this.launcher = l; return l; }
    }
    this.launcher = null;
    return null;
  }

  env() {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    if (this.settings.get('claude.blockPaidApi')) for (const k of PAID_ENV) delete env[k];
    if (this.launcher && this.launcher.runAsNode) env.ELECTRON_RUN_AS_NODE = '1';
    return env;
  }

  paidEnvPresent() { return PAID_ENV.filter((k) => !!process.env[k]); }

  exec(args, timeout = 20000) {
    return new Promise((resolve, reject) => {
      if (!this.launcher) return reject(new Error('Claude Code não encontrado'));
      execFile(this.launcher.command, [...this.launcher.prefixArgs, ...args], { windowsHide: true, timeout, env: this.env(), maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr: String(stderr || '') })) : resolve(String(stdout))));
    });
  }

  // Checagens sem custo: versão e estado do login (não fazem chamada de modelo).
  async check() {
    const info = { found: false, version: null, auth: null, path: null, checkedAt: new Date().toISOString(), error: null, paidEnv: this.paidEnvPresent() };
    try {
      const l = await this.locate();
      if (!l) { info.error = 'O Claude Code não foi encontrado. Instale-o e faça login com "claude" no terminal, ou informe o caminho em Configurações.'; this.info = info; return info; }
      info.found = true;
      info.path = l.origin;
      const v = await this.exec(['--version']);
      info.version = (v.match(/\d+\.\d+\.\d+/) || [v.trim()])[0];
      try {
        const raw = JSON.parse(await this.exec(['auth', 'status']));
        info.auth = {
          loggedIn: !!raw.loggedIn,
          method: raw.authMethod || null,
          provider: raw.apiProvider || null,
          plan: raw.subscriptionType || null,
          account: maskEmail(raw.email),
        };
      } catch (e) {
        info.auth = { loggedIn: false, method: null, plan: null, account: null, error: 'Não foi possível ler o estado do login.' };
      }
    } catch (e) {
      info.error = 'Falha ao executar o Claude Code: ' + (e.message || e);
    }
    this.info = info;
    return info;
  }

  spawn(args, opts) {
    if (!this.launcher) throw new Error('Claude Code não encontrado');
    return spawn(this.launcher.command, [...this.launcher.prefixArgs, ...args], {
      cwd: opts.cwd, env: { ...this.env(), ...(opts.env || {}) }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
  }
}

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) return null;
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`;
}

// Encerra o processo e todos os filhos (o Claude abre shells e subprocessos).
function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
  });
}

module.exports = { ClaudeCli, killTree, maskEmail, PAID_ENV };
