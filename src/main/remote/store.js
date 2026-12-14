'use strict';
// O que o acesso pelo celular guarda: celulares conectados, chaves de aviso e o link de ligar.
// Fica num arquivo próprio, fora do banco: não entra em exportação nem em backup, e restaurar dados não desconecta ninguém.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = 47615;
const MAX_DEVICES = 10;
const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
const randomId = (bytes) => crypto.randomBytes(bytes).toString('base64url');

class RemoteStore {
  constructor(dataDir) { this.file = path.join(dataDir, 'celular.json'); this.reload(); }

  reload() {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* primeira vez */ }
    this.data = { enabled: false, port: PORT, wakeUrl: '', devices: [], vapid: null, ...saved };
    return this;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`; // troca atômica: uma queda de energia não deixa o arquivo pela metade
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  set(patch) { Object.assign(this.data, patch); this.save(); }

  // O celular recebe o segredo uma única vez; aqui fica só o resumo dele.
  addDevice(name) {
    const token = randomId(32);
    const device = { id: randomId(6), name: String(name || 'Celular').trim().slice(0, 60) || 'Celular', hash: sha256(token), createdAt: new Date().toISOString(), lastSeenAt: new Date().toISOString(), push: null };
    this.data.devices = [...this.data.devices, device].slice(-MAX_DEVICES);
    this.save();
    return { token, device };
  }

  findByToken(token) {
    if (typeof token !== 'string' || token.length < 20) return null;
    const hash = Buffer.from(sha256(token), 'hex');
    return this.data.devices.find((d) => crypto.timingSafeEqual(Buffer.from(d.hash, 'hex'), hash)) || null;
  }

  removeDevice(id) { this.set({ devices: this.data.devices.filter((d) => d.id !== id) }); }
  seen(device) {
    if (Date.now() - Date.parse(device.lastSeenAt) < 60000) return;
    device.lastSeenAt = new Date().toISOString(); this.save();
  }
}

module.exports = { RemoteStore, randomId, sha256 };
