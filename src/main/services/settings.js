'use strict';
// Configurações persistentes (tabela settings, valores em JSON) com padrões seguros e econômicos.

const { safeJson } = require('../util');

const DEFAULTS = {
  'general.startWithWindows': false,
  'general.startHidden': true,
  'general.closeToTray': true,
  'ui.theme': 'grafite',
  'ui.reduceMotion': false,
  'ui.sidebarCollapsed': false,
  'ui.focusMode': false,
  'ui.navMore': false,
  'ui.onboarded': false,
  'island.enabled': true,
  'island.hover': true,
  'island.position': null,
  'claude.path': '',
  'claude.blockPaidApi': true,
  'claude.responseLanguage': 'pt-BR',
  'claude.excludeDynamicSections': true,
  'claude.loadMcp': false,
  'claude.autoMemory': false,
  'claude.partialMessages': true,
  'claude.leanReplies': true,
  'claude.globalDirs': [],
  'claude.lastVersion': '',
  'models.defaultModel': 'auto',
  'models.defaultEffort': 'auto',
  'models.map': {
    simples: { model: 'haiku', effort: 'low' },
    comum: { model: 'sonnet', effort: 'medium' },
    complexo: { model: 'opus', effort: 'high' },
  },
  'models.escalate': true,
  'economy.contextBudget': 1200,
  'economy.autoLearn': true,
  'economy.defaultTools': 'dev',
  'economy.defaultSkillMode': 'default',
  'economy.defaultPermission': 'bypassPermissions',
  'economy.baselineModel': 'sonnet',
  'economy.warnContextTokens': 120000,
  'economy.localShortcuts': true,
  'economy.allowSubagents': false,
  'economy.freshWhenCold': true,
  'economy.freshColdTokens': 40000,
  'economy.previousProfile': {},
  'alerts.runTokens': 400000,
  'alerts.dailyCost': 5,
  'notify.kinds': {
    tarefa: { app: true, os: true },
    erro: { app: true, os: true },
    limite: { app: true, os: true },
    consumo: { app: true, os: false },
    agendamento: { app: true, os: true },
    atualizacao: { app: true, os: false },
    conexao: { app: true, os: true },
    robo: { app: true, os: true },
  },
  'mascot.enabled': true,
  'mascot.size': 'm',
  'mascot.position': 'sidebar',
  'mascot.muted': false,
  'mascot.behaviors': { andar: true, ferramentas: true, descansar: true, aleatorio: true, reagir: true },
  'mascot.name': 'CLAUDIO',
  'mascot.festive': true, // se veste e decora conforme as datas do Brasil
  'mascot.island': true, // aparece na ilha
  'mascot.sounds': false,
  'mascot.birthday': '', // DD-MM
  'mascot.skin': 'latao',
  'mascot.wear': { hat: '', face: '', neck: '', back: '' },
  'pet.state': {},
  'backup.auto': true,
  'backup.keep': 10,
  'backup.lastAt': null,
  'update.autoCheck': true,
  'update.repoOwner': 'Eric1Oliveira',
  'update.repoName': 'claudio',
  'update.repoToken': '',
  'update.lastRoute': null,
  'app.activeProjectId': null,
  'usage.calibration': null,
  'usage.accountOfficial': true,
};

// Chaves que a interface pode alterar diretamente (as demais são internas).
const EDITABLE = new Set(Object.keys(DEFAULTS).filter((k) => !['backup.lastAt', 'claude.lastVersion', 'usage.calibration', 'update.lastRoute', 'economy.previousProfile', 'island.position', 'pet.state'].includes(k)));

class Settings {
  constructor(db) {
    this.db = db;
    this.cache = new Map();
    for (const row of db.all('SELECT key, value FROM settings')) this.cache.set(row.key, safeJson(row.value, null));
  }

  get(key) {
    if (this.cache.has(key)) {
      const v = this.cache.get(key);
      const d = DEFAULTS[key];
      // Objetos de padrão ganham chaves novas sem perder as do usuário.
      if (d && typeof d === 'object' && !Array.isArray(d) && v && typeof v === 'object') return { ...d, ...v };
      return v;
    }
    const d = DEFAULTS[key];
    return d && typeof d === 'object' ? JSON.parse(JSON.stringify(d)) : d;
  }

  set(key, value) {
    this.cache.set(key, value);
    this.db.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
    return value;
  }

  all() {
    const out = {};
    for (const key of Object.keys(DEFAULTS)) out[key] = this.get(key);
    return out;
  }

  isEditable(key) { return EDITABLE.has(key); }
}

module.exports = { Settings, DEFAULTS };
