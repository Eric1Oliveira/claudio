// Estado global da interface + acesso à ponte segura (window.claudio).
import { toast } from './ui.js';

// Aberto no celular: sem robô, sem diálogos do Windows e com uma tela por vez.
export const remote = !!window.claudio.remote;

const listeners = new Map();
export const state = {
  settings: {}, projects: [], activeProjectId: null, cli: null, unread: 0, activeRuns: [], window: null, todayTokens: 0,
  lists: {}, version: {}, update: null, route: { view: 'overview', params: {} },
};

export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt).delete(fn);
}
export function emit(evt, data) { for (const fn of listeners.get(evt) || []) { try { fn(data); } catch (e) { console.error(e); } } }

export async function call(channel, payload, { quiet = false } = {}) {
  try { return await window.claudio.invoke(channel, payload); }
  catch (e) {
    const msg = String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    if (!quiet) toast(msg, 'err', 5200);
    throw new Error(msg);
  }
}

export const activeProject = () => state.projects.find((p) => p.id === state.activeProjectId) || null;

export async function refreshProjects() {
  state.projects = await call('projects:list');
  if (!state.projects.some((p) => p.id === state.activeProjectId)) state.activeProjectId = state.projects[0] ? state.projects[0].id : null;
  emit('projects', state.projects);
}

export async function setSetting(key, value) {
  state.settings = await call('settings:set', { key, value });
  emit('settings', state.settings);
  return state.settings;
}

export function go(view, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString();
  const hash = `#/${view}${q ? '?' + q : ''}`;
  if (location.hash === hash) emit('route', parseHash()); else location.hash = hash;
}

export function parseHash() {
  const m = /^#\/([\w-]+)(?:\?(.*))?$/.exec(location.hash || '');
  if (!m) return { view: 'overview', params: {} };
  return { view: m[1], params: Object.fromEntries(new URLSearchParams(m[2] || '')) };
}
