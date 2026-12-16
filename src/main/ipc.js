'use strict';
// Canais permitidos entre a interface e o processo principal. Tudo que não está aqui é recusado.
// Caminhos de pasta nunca vêm da interface: são escolhidos em diálogos nativos abertos por aqui.

const { MODELS, EFFORTS, localSuggestions } = require('./services/router');
const { TOOL_PROFILES, PERMISSION_MODES } = require('./claude/runner');
const { KINDS } = require('./services/notify');
const { safeJson } = require('./util');
const { gitSummary } = require('./services/local');
const windows = require('./remote/windows');

const id = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new Error('Identificador inválido'); return n; };
const str = (v, max = 20000) => { if (v == null) return ''; if (typeof v !== 'string') throw new Error('Texto inválido'); return v.slice(0, max); };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function createHandlers(ctx) {
  const { app, db, settings, cli, projects, brain, skills, runner, usage, economy, scheduler, notify, backup, local, updater, pet, island, dialogs, shell, actions, phone, powerOff = windows.shutdown } = ctx;

  const requireProject = (pid) => { const p = projects.get(id(pid)); if (!p) throw new Error('Projeto não encontrado'); return p; };

  const CONV_FIELDS = `c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.role IN ('user','assistant')) msgs,
      (SELECT status FROM runs r WHERE r.conversation_id = c.id ORDER BY r.id DESC LIMIT 1) last_status`;

  return {
    'app:bootstrap': () => ({
      settings: settings.all(),
      projects: projects.list(),
      activeProjectId: (projects.active() || {}).id || null,
      cli: cli.info,
      unread: notify.unread(),
      activeRuns: runner.activeList(),
      window: usage.window(),
      todayTokens: usage.todayTokens(),
      ecoProfileId: projects.ecoProfileId(),
      lists: { models: MODELS, efforts: EFFORTS, tools: TOOL_PROFILES, permissions: PERMISSION_MODES, notifyKinds: KINDS, categories: brain.categories() },
      update: updater.snapshot(),
      version: { app: app.getVersion(), electron: process.versions.electron, node: process.versions.node, chrome: process.versions.chrome,
        sqlite: db.get('SELECT sqlite_version() v').v, dataDir: app.getPath('userData'), schema: db.get('PRAGMA user_version').user_version },
    }),
    'app:openExternal': ({ url }) => { const u = new URL(str(url, 2000)); if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Link não permitido'); return shell.openExternal(u.href); },
    'app:openDataDir': () => shell.openPath(app.getPath('userData')),
    'app:status': () => ({ activeRuns: runner.activeList(), window: usage.window(), todayTokens: usage.todayTokens(), unread: notify.unread(), cli: cli.info }),
    'app:rememberRoute': ({ hash }) => { settings.set('update.lastRoute', str(hash, 200)); return true; },

    // Atualizações do app
    'update:status': () => updater.snapshot(),
    'update:check': () => updater.check(),
    'update:download': () => updater.download(),
    'update:install': ({ route }) => { if (route) settings.set('update.lastRoute', str(route, 200)); return actions.installUpdate(); },

    // Configurações
    'settings:all': () => settings.all(),
    'settings:set': ({ key, value }) => {
      if (!settings.isEditable(key)) throw new Error('Configuração não editável');
      settings.set(key, value);
      actions.onSettingChanged(key, value);
      return settings.all();
    },
    'claude:check': async () => { const info = await cli.check(); actions.afterCliCheck(info); return info; },
    'claude:pickExecutable': async () => {
      const file = await dialogs.openFile({ title: 'Localizar o Claude Code', filters: [{ name: 'Executável', extensions: ['exe', 'cmd'] }] });
      if (!file) return null;
      settings.set('claude.path', file);
      return cli.check();
    },
    'claude:addGlobalDir': async () => {
      const dir = await dialogs.openDir('Autorizar diretório para todos os projetos');
      if (!dir) return settings.all();
      settings.set('claude.globalDirs', [...new Set([...(settings.get('claude.globalDirs') || []), dir])]);
      return settings.all();
    },
    'claude:removeGlobalDir': ({ dir }) => { settings.set('claude.globalDirs', (settings.get('claude.globalDirs') || []).filter((d) => d !== dir)); return settings.all(); },

    // Projetos
    'projects:list': () => projects.list(),
    'projects:add': async () => {
      const dir = await dialogs.openDir('Escolha a pasta principal do projeto');
      if (!dir) return null;
      const p = projects.add(dir);
      skills.scan(projects.list());
      return p;
    },
    'projects:update': ({ projectId, patch }) => projects.update(id(projectId), obj(patch)),
    'projects:remove': ({ projectId }) => { projects.remove(id(projectId)); return projects.list(); },
    'projects:setActive': ({ projectId }) => projects.setActive(id(projectId)),
    'projects:changePath': async ({ projectId }) => {
      const dir = await dialogs.openDir('Nova pasta principal do projeto');
      return dir ? projects.changePath(id(projectId), dir) : null;
    },
    'projects:addDir': async ({ projectId }) => {
      const dir = await dialogs.openDir('Autorizar diretório adicional para este projeto');
      return dir ? projects.addExtraDir(id(projectId), dir) : null;
    },
    'projects:removeDir': ({ projectId, dir }) => projects.removeExtraDir(id(projectId), str(dir, 1000)),
    'projects:toggleEconomy': ({ projectId }) => projects.toggleEconomy(id(projectId)),
    'projects:refresh': ({ projectId }) => projects.refreshStructure(id(projectId)),
    'projects:removeTool': ({ projectId, rule }) => { const p = requireProject(projectId); return projects.update(p.id, { allowed_tools: p.allowed_tools.filter((r) => r !== rule) }); },
    'projects:addTool': ({ projectId, rule }) => { const p = requireProject(projectId); const r = str(rule, 400).trim(); if (!r) throw new Error('Regra vazia'); return projects.update(p.id, { allowed_tools: [...new Set([...p.allowed_tools, r])] }); },
    'projects:stats': ({ projectId }) => {
      const pid = id(projectId);
      return db.get(`SELECT COUNT(*) runs, COALESCE(SUM(cost_usd),0) cost, COALESCE(SUM(input_tokens + output_tokens + cache_create_tokens + cache_read_tokens),0) tokens,
        SUM(status IN ('success', 'waiting_answer')) ok, SUM(status = 'error') errors, MAX(started_at) last FROM runs WHERE project_id = ?`, pid);
    },
    'local:action': async ({ projectId, conversationId, action }) => {
      const p = requireProject(projectId);
      let r;
      if (action === 'open-folder') r = await local.openFolder(p.path);
      else if (action === 'open-vscode') r = await local.openVSCode(p.path);
      else if (action === 'git-status') r = await local.git(p.path, 'status');
      else if (action === 'git-log') r = await local.git(p.path, 'log');
      else if (action === 'tree') { const fresh = projects.refreshStructure(p.id); r = { title: 'Estrutura de pastas', output: fresh.structure || '(vazia)' }; }
      else if (action === 'limits') { await usage.refreshAccount(); r = usage.limitsSummary(); }
      else throw new Error('Ação desconhecida');
      economy.recordLocalAction(p.id, r.title);
      let message = null;
      const body = r.plain ? r.output : `\`\`\`\n${r.output}\n\`\`\``;
      if (conversationId) message = runner.addMessage(id(conversationId), 'local', `**${r.title}** · feito localmente, sem IA\n\n${body}`, { local: action });
      return { ...r, message };
    },

    // Cérebro
    'brain:list': ({ projectId, category, status, q }) => brain.list(id(projectId), { category: category || null, status: status || null, q: q ? str(q, 300) : null }),
    'brain:get': ({ memoryId }) => brain.get(id(memoryId)),
    'brain:create': ({ projectId, data, force }) => brain.create(id(projectId), obj(data), { force: !!force }),
    'brain:update': ({ memoryId, patch }) => brain.update(id(memoryId), obj(patch)),
    'brain:remove': ({ memoryId }) => brain.remove(id(memoryId)),
    'brain:versions': ({ memoryId }) => brain.versions(id(memoryId)),
    'brain:restore': ({ versionId }) => brain.restoreVersion(id(versionId)),
    'brain:merge': ({ keepId, dropId }) => brain.merge(id(keepId), id(dropId)),
    'brain:similar': ({ memoryId }) => { const m = brain.get(id(memoryId)); return m && m.content.trim() ? brain.findDuplicate(m.project_id, m.category, m.title, m.content, m.id) : null; },
    'brain:stats': ({ projectId }) => brain.stats(id(projectId)),
    'brain:backlinks': ({ projectId, title }) => brain.backlinks(id(projectId), str(title, 200)),
    'brain:preview': ({ projectId, prompt, conversationId }) => {
      const budget = Number(settings.get('economy.contextBudget')) || 1200;
      const conv = conversationId ? runner.conversation(id(conversationId)) : null;
      const exclude = conv && conv.claude_session_id ? conv.sent_memory_ids : [];
      const r = brain.retrieve(id(projectId), str(prompt, 8000), conv && conv.claude_session_id ? Math.round(budget / 2) : budget, exclude, false);
      return { notes: r.items.map((m) => ({ id: m.id, title: m.title, category: m.category, why: m.why })), tokens: r.tokens, reused: !!(conv && conv.claude_session_id) };
    },
    'brain:export': async ({ projectId }) => {
      const dir = await dialogs.openDir('Pasta para exportar as notas (ex.: um cofre do Obsidian)');
      return dir ? brain.exportMarkdown(id(projectId), dir) : null;
    },

    // Conversas
    'conv:list': ({ projectId, archived }) => db.all(`SELECT ${CONV_FIELDS}
      FROM conversations c WHERE c.project_id = ? AND c.archived = ? ORDER BY c.updated_at DESC LIMIT 300`, id(projectId), archived ? 1 : 0),
    'conv:recent': ({ limit }) => db.all(`SELECT ${CONV_FIELDS}, p.name project_name FROM conversations c JOIN projects p ON p.id = c.project_id
      WHERE c.archived = 0 AND c.kind != 'agendada' ORDER BY c.updated_at DESC LIMIT ?`, Math.min(100, Math.max(1, Number(limit) || 30))),
    'conv:get': ({ conversationId }) => runner.conversation(id(conversationId)),
    'conv:messages': ({ conversationId }) => db.all('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id', id(conversationId)).map((m) => ({ ...m, meta: safeJson(m.meta, {}) })),
    'conv:rename': ({ conversationId, title }) => { db.run('UPDATE conversations SET title = ? WHERE id = ?', str(title, 120).trim() || 'Conversa', id(conversationId)); return runner.conversation(id(conversationId)); },
    'conv:archive': ({ conversationId, archived }) => { db.run('UPDATE conversations SET archived = ? WHERE id = ?', archived ? 1 : 0, id(conversationId)); return true; },
    'conv:remove': ({ conversationId }) => { if (runner.isRunning(id(conversationId))) throw new Error('Pare a tarefa antes de apagar a conversa.'); db.run('DELETE FROM conversations WHERE id = ?', id(conversationId)); return true; },
    'conv:continueFresh': ({ conversationId }) => runner.continueFresh(id(conversationId)),
    // Conversa livre → projeto. A pasta de um projeto novo vem da proposta guardada ou do diálogo do Windows, nunca da interface.
    'conv:handoff': async ({ conversationId, messageId, projectId, choose }) => {
      const dir = choose ? await dialogs.openDir('Pasta do projeto (pode ser uma pasta vazia)') : null;
      if (choose && !dir) return null;
      const r = await runner.handoff(id(conversationId), { messageId: messageId ? id(messageId) : null, projectId: projectId ? id(projectId) : null, dir });
      if (r.created) skills.scan(projects.list());
      return r;
    },
    'conv:create': ({ projectId }) => runner.createConversation(requireProject(projectId).id, 'Nova conversa'),

    // Execuções
    'run:preview': ({ projectId, prompt, options, conversationId }) => {
      const p = requireProject(projectId);
      const conv = conversationId ? runner.conversation(id(conversationId)) : null;
      const cfg = runner.resolveConfig(p, str(prompt, 20000), obj(options), conv);
      return { route: cfg.route, skillMode: cfg.skillMode, selected: cfg.selected, toolsProfile: cfg.toolsProfile, permissionMode: cfg.permissionMode, profile: cfg.profile,
        local: settings.get('economy.localShortcuts') ? localSuggestions(prompt || '') : [] };
    },
    'run:start': ({ projectId, conversationId, prompt, options, fresh }) => runner.start({ projectId: id(projectId), conversationId: conversationId ? id(conversationId) : null, prompt: str(prompt, 100000), options: obj(options), fresh: !!fresh }),
    'run:answer': ({ conversationId, answers, note, options }) => runner.answer(id(conversationId), { answers: Array.isArray(answers) ? answers.slice(0, 8).map((a) => (a == null ? null : str(a, 2000))) : [], note: str(note, 20000), options: obj(options) }),
    'run:resume': ({ conversationId }) => runner.resume(id(conversationId)),
    'run:snapshot': ({ conversationId }) => runner.snapshot(id(conversationId)),
    'run:cancel': ({ runId }) => runner.cancel(id(runId)),
    'run:authorize': ({ conversationId, rules, always }) => runner.authorize(id(conversationId), { rules: Array.isArray(rules) ? rules : [], always: !!always }),
    'run:active': () => runner.activeList(),
    'run:get': ({ runId }) => db.get('SELECT * FROM runs WHERE id = ?', id(runId)),

    // Robô: nível, foco e lembretes
    'pet:state': () => pet.state(),
    'pet:hello': () => pet.hello(),
    'pet:act': ({ kind, score }) => pet.act(str(kind, 20), { score: Number(score) }),
    'pet:focus': ({ minutes }) => (minutes ? pet.focusStart(minutes) : pet.focusStop()),
    'pet:remind': ({ text, at }) => pet.remind(str(text, 200), str(at, 40)),
    'pet:forget': ({ id: rid }) => pet.forget(id(rid)),
    'pet:report': () => pet.report(),

    // Acesso pelo celular. Só o PC configura; o celular não alcança estes canais.
    'remote:status': () => phone().status(),
    'remote:enable': ({ on }) => phone().setEnabled(!!on),
    'remote:connect': () => phone().connectTailscale(),
    'remote:address': () => phone().secureAddress(),
    'remote:pair': () => phone().startPairing(),
    'remote:forget': ({ deviceId }) => phone().forget(str(deviceId, 40)),
    'remote:setWake': ({ url }) => phone().setWakeUrl(str(url, 1000)),
    'remote:testWake': () => phone().testWake(),
    'remote:prepare': () => phone().prepare(),
    'remote:unprepare': () => phone().unprepare(),
    // Pedido pelo celular. As tarefas param antes do Windows fechar tudo, e a conversa continua quando o PC voltar.
    'system:shutdown': async () => {
      const seconds = await powerOff();
      if (actions.onShutdown) actions.onShutdown();
      runner.cancelAll();
      return seconds;
    },

    // Ilha (janela flutuante). Navegar, mover e esconder passam pelo processo principal.
    'island:state': () => island.state(),
    'island:open': ({ view, conversationId, newConversation, params }) => { actions.showWindow(view ? { view: str(view, 40), conversationId: conversationId ? id(conversationId) : null, newConversation: !!newConversation, params: obj(params) } : null); return true; },
    'island:interactive': ({ on }) => { island.setInteractive(!!on); return true; },
    'island:drag': ({ phase, dx, dy }) => { island.drag(str(phase, 10), Number(dx) || 0, Number(dy) || 0); return true; },
    'island:center': () => { island.center(); return true; },
    'island:hide': () => { settings.set('island.enabled', false); actions.onSettingChanged('island.enabled', false); return true; },
    'island:git': async () => { const p = projects.active(); if (!p) throw new Error('Nenhum projeto ativo.'); return gitSummary(await local.git(p.path, 'status')); },

    // Skills
    'skills:list': () => ({ skills: skills.list(), lastInit: skills.lastInit(), listingTokens: skills.listingTokens() }),
    'skills:scan': () => { skills.scan(projects.list()); return { skills: skills.list(), lastInit: skills.lastInit(), listingTokens: skills.listingTokens() }; },
    'skills:setEnabled': ({ key, enabled }) => { skills.setEnabled(str(key, 300), !!enabled); return skills.list(); },
    'packs:list': () => skills.packs(),
    'packs:save': ({ data }) => { skills.savePack(obj(data)); return skills.packs(); },
    'packs:remove': ({ packId }) => { skills.removePack(id(packId)); return skills.packs(); },
    'profiles:list': () => skills.profiles(),
    'profiles:save': ({ data }) => { skills.saveProfile(obj(data)); return skills.profiles(); },
    'profiles:remove': ({ profileId }) => { skills.removeProfile(id(profileId)); return skills.profiles(); },

    // Modelos
    'models:info': () => ({
      models: MODELS, efforts: EFFORTS,
      status: db.all('SELECT * FROM model_status'),
      stats: db.all(`SELECT model_used, COUNT(*) runs, SUM(status IN ('success', 'waiting_answer')) ok, SUM(status = 'error') errors, AVG(cost_usd) avg_cost, AVG(duration_ms) avg_ms,
        AVG(output_tokens) avg_out FROM runs WHERE model_used IS NOT NULL GROUP BY model_used ORDER BY runs DESC`),
      recent: db.all(`SELECT r.id, r.prompt, r.level, r.model_requested, r.model_used, r.effort, r.route_reason, r.route_source, r.status, r.started_at, p.name project
        FROM runs r LEFT JOIN projects p ON p.id = r.project_id ORDER BY r.id DESC LIMIT 25`),
    }),
    'models:test': ({ prompt, projectId }) => {
      const p = projectId ? requireProject(projectId) : null;
      return runner.resolveConfig(p || { model_rules: [], default_model: 'auto', default_effort: 'auto', skill_mode: 'inherit', skills: [] }, str(prompt, 8000), {}, null).route;
    },

    // Consumo e economia
    'usage:overview': ({ days }) => usage.overview(Math.min(365, Math.max(1, Number(days) || 30))),
    'usage:scan': async () => { const r = await usage.scan(); return r; },
    'usage:window': () => usage.window(),
    'usage:resetCalibration': () => { settings.set('usage.calibration', null); return usage.window(); },
    'economy:summary': ({ days }) => ({ summary: economy.summary(Math.min(365, Math.max(1, Number(days) || 30))), recommendations: economy.recommendations(skills.listingTokens()), history: economy.history(60) }),

    // Agendador
    'schedules:list': () => scheduler.list(),
    'schedules:save': ({ data }) => scheduler.save(obj(data)),
    'schedules:remove': ({ scheduleId }) => { scheduler.remove(id(scheduleId)); return scheduler.list(); },
    'schedules:toggle': ({ scheduleId, enabled }) => scheduler.toggle(id(scheduleId), !!enabled),
    'schedules:runNow': async ({ scheduleId }) => { await scheduler.runNow(id(scheduleId)); return scheduler.list(); },
    'schedules:runs': ({ scheduleId }) => scheduler.runs(scheduleId ? id(scheduleId) : null),
    'schedules:run': ({ scheduleRunId }) => db.get('SELECT r.*, s.name FROM schedule_runs r JOIN schedules s ON s.id = r.schedule_id WHERE r.id = ?', id(scheduleRunId)),

    // Notificações
    'notif:list': () => notify.list(),
    'notif:markRead': ({ notificationId }) => { notify.markRead(notificationId ? id(notificationId) : null); return notify.unread(); },
    'notif:remove': ({ notificationId }) => { notify.remove(id(notificationId)); return notify.unread(); },
    'notif:clear': () => { notify.clear(); return 0; },
    'notif:test': () => notify.add('tarefa', { title: 'Notificação de teste', body: 'É assim que os avisos do CLAUDIO aparecem.', level: 'info' }),

    // Backup e dados
    'backup:list': () => backup.list().map(({ path: _p, ...b }) => b),
    'backup:now': async () => { await backup.now('manual'); return backup.list().map(({ path: _p, ...b }) => b); },
    'backup:restore': ({ name }) => actions.restoreBackup(str(name, 200)),
    'backup:openFolder': () => shell.openPath(backup.dir),
    'data:export': async () => {
      const file = await dialogs.saveFile({ title: 'Exportar dados do CLAUDIO', defaultPath: `claudio-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
      return file ? backup.exportTo(file) : null;
    },
    'data:import': async () => {
      const file = await dialogs.openFile({ title: 'Importar dados do CLAUDIO', filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (!file) return null;
      const r = await backup.importFrom(file);
      actions.relaunchSoon();
      return r;
    },
  };
}

module.exports = { createHandlers };
