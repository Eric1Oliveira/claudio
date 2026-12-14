'use strict';
// Troca de turno entre o CLAUDIO sem janela e o CLAUDIO com janela: nunca os dois ao mesmo tempo no mesmo banco,
// senão agendamentos rodariam em dobro. Quem está sem janela deixa aqui como ser chamado.

const fs = require('fs');
const path = require('path');

const fileOf = (dataDir) => path.join(dataDir, 'turno.json');
const read = (dataDir) => { try { return JSON.parse(fs.readFileSync(fileOf(dataDir), 'utf8')); } catch { return null; } };
const announce = (dataDir, info) => fs.writeFileSync(fileOf(dataDir), JSON.stringify(info), { encoding: 'utf8', mode: 0o600 });
const clear = (dataDir) => { try { fs.unlinkSync(fileOf(dataDir)); } catch { /* já saiu */ } };

// Pede o turno. Devolve as conversas que estavam em andamento, para continuarem na janela.
async function takeOver(dataDir) {
  const info = read(dataDir);
  if (!info) return [];
  try {
    const r = await fetch(`http://127.0.0.1:${info.port}/local/takeover`, { method: 'POST', headers: { 'X-Claudio-Local': info.secret }, signal: AbortSignal.timeout(20000) });
    const { resume } = r.ok ? await r.json() : { resume: [] };
    if (r.ok) await new Promise((done) => setTimeout(done, 300)); // o outro processo solta a porta e o banco
    return Array.isArray(resume) ? resume : [];
  } catch { return []; } // ninguém respondeu: sobrou de uma queda de energia
  finally { clear(dataDir); }
}

module.exports = { takeOver, announce, clear };
