'use strict';
// Conversa com o Tailscale instalado neste PC: estado, ligar e o endereço seguro (HTTPS) do CLAUDIO.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const EXE = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
const installed = () => fs.existsSync(EXE);

// Alguns comandos ficam esperando a pessoa abrir um link: `until` encerra assim que ele aparece.
function run(args, { timeout = 15000, until = null } = {}) {
  return new Promise((resolve) => {
    let out = ''; let done = false;
    const proc = spawn(EXE, args, { windowsHide: true });
    const finish = (ok) => { if (done) return; done = true; clearTimeout(timer); proc.kill(); resolve({ ok, out: out.trim() }); };
    const timer = setTimeout(() => finish(false), timeout);
    const feed = (d) => { out += d; if (until && until.test(out)) finish(false); };
    proc.stdout.on('data', feed); proc.stderr.on('data', feed);
    proc.on('error', () => finish(false)); proc.on('close', (code) => finish(code === 0));
  });
}
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

// Para onde o endereço seguro aponta hoje: null se ninguém usa, ou o destino.
function servedAt(serve) {
  const web = (serve && serve.Web) || {};
  const key = Object.keys(web).find((k) => k.endsWith(':443'));
  const root = key && web[key].Handlers && web[key].Handlers['/'];
  return root ? root.Proxy || 'outro' : null;
}

async function status(port) {
  if (!installed()) return { installed: false };
  const [s, p, v] = await Promise.all([run(['status', '--json']), run(['debug', 'prefs']), run(['serve', 'status', '--json'])]);
  const st = json(s.out) || {}; const prefs = json(p.out) || {}; const target = servedAt(json(v.out));
  const host = String((st.Self && st.Self.DNSName) || '').replace(/\.$/, '');
  return { installed: true, state: st.BackendState || 'desconhecido', connected: st.BackendState === 'Running', host, unattended: !!prefs.ForceDaemon,
    served: target === `http://127.0.0.1:${port}`, busy: !!target && target !== `http://127.0.0.1:${port}`,
    phones: Object.values(st.Peer || {}).filter((x) => /^(android|ios)$/i.test(x.OS || '')).map((x) => ({ name: x.HostName, online: !!x.Online })) };
}

const LINK = /https:\/\/login\.tailscale\.com\/\S+/;

// Liga e mantém ligado mesmo sem ninguém logado no Windows.
async function connect() {
  const up = await run(['up'], { timeout: 25000, until: LINK });
  const link = (LINK.exec(up.out) || [])[0] || null;
  if (link) return { link };
  if (!up.ok) throw new Error(up.out || 'O Tailscale não conectou. Abra o programa dele e tente de novo.');
  const keep = await run(['set', '--unattended=true']);
  if (!keep.ok) throw new Error(`O Tailscale conectou, mas não aceitou ficar ligado sem ninguém logado: ${keep.out}`);
  return { link: null };
}

// Se o HTTPS ainda não foi liberado na conta, o próprio Tailscale devolve o link para liberar.
async function serve(port) {
  const now = await status(port);
  if (now.served) return { link: null };
  if (now.busy) throw new Error('O endereço seguro deste PC no Tailscale já está em uso por outro programa.');
  const r = await run(['serve', '--bg', '--https=443', `http://127.0.0.1:${port}`], { timeout: 40000, until: LINK });
  const link = (LINK.exec(r.out) || [])[0] || null;
  if (link) return { link };
  if (!r.ok) throw new Error(r.out || 'O Tailscale não criou o endereço seguro.');
  return { link: null };
}

const unserve = () => run(['serve', '--https=443', 'off']);

module.exports = { status, connect, serve, unserve, servedAt };
