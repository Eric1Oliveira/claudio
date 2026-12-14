'use strict';
// Central de notificações: grava no banco, avisa a interface e (se configurado) mostra a notificação do Windows.

const { nowIso, safeJson, clampStr } = require('../util');

const KINDS = {
  tarefa: 'Tarefas concluídas',
  erro: 'Erros',
  limite: 'Limites próximos',
  consumo: 'Consumo elevado',
  agendamento: 'Agendamentos',
  atualizacao: 'Atualizações',
  conexao: 'Problemas de conexão',
  robo: 'Foco e lembretes do robô',
};

class Notify {
  constructor(db, settings, { emit, showOs }) {
    this.db = db; this.settings = settings; this.emit = emit; this.showOs = showOs;
    this.onceKeys = new Map();
  }

  add(kind, { title, body = '', level = 'info', link = null, onceKey = null }) {
    if (onceKey) { // evita repetir o mesmo alerta no mesmo dia
      const day = new Date().toDateString();
      if (this.onceKeys.get(onceKey) === day) return null;
      this.onceKeys.set(onceKey, day);
    }
    const prefs = (this.settings.get('notify.kinds') || {})[kind] || { app: true, os: false };
    if (!prefs.app && !prefs.os) return null;
    let id = null;
    if (prefs.app) {
      id = this.db.insert('INSERT INTO notifications(kind, level, title, body, link, created_at) VALUES(?, ?, ?, ?, ?, ?)',
        kind, level, clampStr(title, 200), clampStr(body, 2000), link ? JSON.stringify(link) : null, nowIso());
      this.db.run('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 500)');
      this.emit('notification', { id, kind, level, title, body, link, created_at: nowIso(), read: 0 });
    }
    if (prefs.os) this.showOs({ title, body, link });
    return id;
  }

  list(limit = 200) { return this.db.all('SELECT * FROM notifications ORDER BY id DESC LIMIT ?', limit).map((n) => ({ ...n, link: safeJson(n.link, null) })); }
  unread() { return this.db.get('SELECT COUNT(*) n FROM notifications WHERE read = 0').n; }
  markRead(id) { if (id) this.db.run('UPDATE notifications SET read = 1 WHERE id = ?', id); else this.db.run('UPDATE notifications SET read = 1'); }
  remove(id) { this.db.run('DELETE FROM notifications WHERE id = ?', id); }
  clear() { this.db.run('DELETE FROM notifications'); }
}

module.exports = { Notify, KINDS };
