'use strict';
// O que o celular pode pedir. Tudo que não está aqui é recusado: diálogos do Windows, abrir programas,
// trocar executáveis, credenciais, restaurar dados e a configuração do próprio acesso remoto ficam só no PC.

const ALLOWED = new Set([
  'app:bootstrap', 'app:status', 'update:status', 'claude:check', 'settings:all', 'settings:set',
  'projects:list', 'projects:update', 'projects:remove', 'projects:removeDir', 'projects:toggleEconomy', 'projects:refresh', 'projects:removeTool', 'projects:addTool', 'projects:stats', 'local:action',
  'brain:list', 'brain:get', 'brain:create', 'brain:update', 'brain:remove', 'brain:versions', 'brain:restore', 'brain:merge', 'brain:similar', 'brain:stats', 'brain:backlinks', 'brain:preview',
  'conv:list', 'conv:recent', 'conv:get', 'conv:messages', 'conv:rename', 'conv:archive', 'conv:remove', 'conv:continueFresh', 'conv:create', 'conv:handoff',
  'run:preview', 'run:start', 'run:answer', 'run:resume', 'run:snapshot', 'run:cancel', 'run:authorize', 'run:active', 'run:get',
  'pet:state', 'pet:hello', 'pet:act', 'pet:focus', 'pet:remind', 'pet:forget', 'pet:report',
  'skills:list', 'skills:scan', 'skills:setEnabled', 'packs:list', 'packs:save', 'packs:remove', 'profiles:list', 'profiles:save', 'profiles:remove',
  'models:info', 'models:test', 'usage:overview', 'usage:scan', 'usage:window', 'usage:resetCalibration', 'economy:summary',
  'schedules:list', 'schedules:save', 'schedules:remove', 'schedules:toggle', 'schedules:runNow', 'schedules:runs', 'schedules:run',
  'notif:list', 'notif:markRead', 'notif:remove', 'notif:clear', 'notif:test', 'backup:list', 'backup:now',
  'system:shutdown',
]);
const EVENTS = new Set(['run', 'notification', 'settings', 'projects', 'cli', 'update', 'schedules-updated', 'phone']);
const LOCAL_ACTIONS = new Set(['git-status', 'git-log', 'tree', 'limits']);
const PC_ONLY = 'Isso só dá para fazer no computador.';

// Configurações que abririam programa, credencial ou cobrança no PC.
const blockedSetting = (key) => /^(update\.|claude\.(path|blockPaidApi|globalDirs)|general\.|island\.|app\.)/.test(String(key));
const cleanSettings = (s) => ({ ...s, 'update.repoToken': '', 'claude.path': '' });

function check(channel, payload) {
  if (!ALLOWED.has(channel)) throw new Error(PC_ONLY);
  if (channel === 'local:action' && !LOCAL_ACTIONS.has(payload.action)) throw new Error(PC_ONLY);
  if (channel === 'conv:handoff' && payload.choose) throw new Error(PC_ONLY); // escolher pasta abre diálogo no PC
  if (channel === 'settings:set' && blockedSetting(payload.key)) throw new Error(PC_ONLY);
}

function clean(channel, result) {
  if (channel === 'settings:all' || channel === 'settings:set') return cleanSettings(result);
  if (channel === 'app:bootstrap') return { ...result, settings: cleanSettings(result.settings) };
  if (channel === 'run:preview') return { ...result, local: result.local.filter((a) => LOCAL_ACTIONS.has(a.id)) };
  return result;
}

module.exports = { check, clean, cleanSettings, EVENTS, ALLOWED };
