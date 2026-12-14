// Cabeça do robô: o que vestir, o que dizer e o que fazer, conforme data, hora, nível e o que está acontecendo.
// Sem DOM e sem IA: só regras, iguais na janela e na ilha.
import { eventOn, upcoming, moment, whenLabel, WEEKDAY, THEMES } from './dates.js';

// ---------- guarda-roupa ----------
export const WARDROBE = [
  { slot: 'hat', id: 'bone', name: 'Boné', level: 1 }, { slot: 'face', id: 'nerd', name: 'Óculos nerd', level: 1 }, { slot: 'face', id: 'sol', name: 'Óculos escuros', level: 2 }, { slot: 'neck', id: 'borboleta', name: 'Gravata borboleta', level: 2 },
  { slot: 'hat', id: 'fone', name: 'Fone de ouvido', level: 3 }, { slot: 'neck', id: 'cachecol', name: 'Cachecol', level: 3 }, { slot: 'neck', id: 'gravata', name: 'Gravata', level: 4 }, { slot: 'hat', id: 'capacete', name: 'Capacete', level: 4 },
  { slot: 'back', id: 'capa', name: 'Capa de herói', level: 5 }, { slot: 'hat', id: 'cangaceiro', name: 'Chapéu de couro', level: 6 }, { slot: 'neck', id: 'medalha', name: 'Medalha', level: 7 }, { slot: 'back', id: 'jato', name: 'Mochila a jato', level: 8 }, { slot: 'hat', id: 'coroa', name: 'Coroa', level: 10 },
];
export const SKINS = [{ id: 'latao', name: 'Latão', level: 1 }, { id: 'grafite', name: 'Grafite', level: 1 }, { id: 'azul', name: 'Azul', level: 2 }, { id: 'verde', name: 'Verde', level: 3 }, { id: 'rosa', name: 'Rosa', level: 4 }, { id: 'roxo', name: 'Roxo', level: 5 }, { id: 'vermelho', name: 'Vermelho', level: 7 }, { id: 'ouro', name: 'Ouro', level: 10 }];
const TITLES = [[1, 'Protótipo'], [3, 'Aprendiz'], [5, 'Assistente'], [8, 'Parceiro de bancada'], [12, 'Mestre de oficina'], [18, 'Lenda']];
export const titleOf = (level) => TITLES.filter(([l]) => level >= l).pop()[1];
export const unlockedAt = (level) => [...WARDROBE, ...SKINS].filter((x) => x.level === level).map((x) => x.name);
export const tierOf = (level) => (level >= 10 ? 3 : level >= 5 ? 2 : 1); // ganha ombreiras e depois antenas

export const config = (s) => ({ name: s['mascot.name'] || 'CLAUDIO', festive: s['mascot.festive'] !== false, birthday: s['mascot.birthday'] || '', skin: s['mascot.skin'] || 'latao', wear: s['mascot.wear'] || {}, muted: !!s['mascot.muted'], sounds: !!s['mascot.sounds'],
  b: { andar: true, ferramentas: true, descansar: true, aleatorio: true, reagir: true, ...(s['mascot.behaviors'] || {}) } });

export const today = (cfg, now = new Date()) => (cfg.festive ? eventOn(now, cfg.birthday) : null);

// A data manda; depois o que você escolheu; sem nada escolhido, ele se veste pela estação.
export function outfit(cfg, { now = new Date(), event = today(cfg, now), level = 1, focus = false } = {}) {
  const own = Object.fromEntries(Object.entries(cfg.wear || {}).filter(([, v]) => v));
  const m = moment(now); let w = { ...own };
  if (event && event.wear) w = { ...w, ...event.wear };
  else if (!Object.keys(own).length) { if (m.season === 'inverno') w.neck = 'cachecol'; else if (m.season === 'verao' && m.weekend && !m.late) w.face = 'sol'; }
  if (focus) w.hat = 'fone';
  return { hat: '', face: '', neck: '', back: '', ...w, skin: cfg.skin, tier: tierOf(level) };
}

// ---------- falas ----------
const HELLO = {
  madrugada: ['Ainda por aqui? Não esqueça de dormir.', 'Madrugada produtiva. Só não vire regra!'], manha: ['Bom dia! O que vamos construir hoje?', 'Bom dia! Já passei o café.'],
  almoco: ['Boa tarde! Já almoçou?', 'Hora do almoço. Eu fico de olho aqui.'], tarde: ['Boa tarde! Seguimos de onde paramos?', 'Boa tarde! Bora adiantar isso.'], noite: ['Boa noite! Vamos com calma.', 'Boa noite! Só mais uma coisinha?'],
};
const SHORT = { madrugada: 'Oi', manha: 'Bom dia', almoco: 'Boa tarde', tarde: 'Boa tarde', noite: 'Boa noite' };
const IDLE = ['Organizei os parafusos por tamanho.', 'Se precisar de mim, é só clicar.', 'Contei seus projetos de novo. Continuam todos aqui.', 'Já salvou o que estava fazendo?', 'Estou só observando. Com carinho.', 'Minha antena pegou rádio AM de novo.', 'Sonhei que era uma cafeteira.', 'Beba água. Eu não posso, você pode.', 'Que tal esticar as costas um minuto?', 'Varri a bancada. Achei um ponto e vírgula.', 'Uma coisa de cada vez. Funciona até para robô.'];
const TIPS = ['Ctrl+K troca de projeto ou acha uma conversa.', 'Esc pausa o Claude. Dá para retomar depois.', 'Responda logo em seguida: sai bem mais barato.', 'Assunto novo? Comece outra conversa.', 'Ctrl+Shift+F deixa só a conversa na tela.', 'Me peça um foco de 25 minutos. Eu marco o tempo.', 'Posso guardar um lembrete para você.', 'Arraste a ilha no topo se ela atrapalhar.'];
const CARE = { carinho: ['Que carinho bom!', 'Minha lataria até esquentou.', 'Mais um pouco… aí, aí mesmo.', 'Você é gente boa.'], coffee: ['Cafezinho passado na hora!', 'Esse ficou forte. Adorei.', 'Recarregado. Obrigado!'], eat: ['Hum, pão de queijo quentinho!', 'Que fome de robô!', 'Recarregado. Obrigado!'], water: ['Água fresquinha! Bebe uma também.', 'Refrigeração em dia.', 'Agora é a sua vez de beber água.'], danca: ['Segura esse passo!', 'Dois pra lá, dois pra cá.', 'Aprendi vendo vídeo.'] };
const last = new Map();
// Sorteia sem repetir a última.
export function pick(list, key = 'x') { const pool = list.length > 1 ? list.filter((x) => x !== last.get(key)) : list; const v = pool[Math.floor(Math.random() * pool.length)]; last.set(key, v); return v; }

export function greeting(cfg, { now = new Date(), first = true, streak = 0 } = {}) {
  const ev = today(cfg, now); const m = moment(now); const hi = pick(HELLO[m.part], 'hi');
  if (ev && ev.isDay) return pick(ev.dayLines || ev.lines, 'ev');
  if (first && ev && !ev.quiet && Math.random() < 0.6) return pick(ev.lines, 'ev');
  if (first && m.friday && m.part !== 'madrugada') return `${SHORT[m.part]}! Sextou.`;
  if (first && m.monday) return `${SHORT[m.part]}! Segunda a gente pega leve.`;
  if (first && m.weekend) return 'Trabalhando no fim de semana? Estou junto.';
  if (first && streak > 2) return `${hi} Já são ${streak} dias seguidos juntos.`;
  return hi;
}
export function smallTalk(cfg, now = new Date()) {
  const ev = today(cfg, now); const r = Math.random();
  if (ev && r < 0.35) return pick(ev.lines, 'ev');
  if (r < 0.5) return countdown(cfg, now);
  return r < 0.75 ? pick(TIPS, 'tip') : pick(IDLE, 'idle');
}
// Em dia de respeito (Finados, Sexta-feira Santa) ele não acena sorrindo.
export const helloPose = (ev) => (ev && ev.act) || (ev && ev.quiet ? 'look' : 'wave');
export const tip = () => pick(TIPS, 'tip');
export const careLine = (kind) => pick(CARE[kind] || IDLE, kind);
export function countdown(cfg, now = new Date()) {
  const x = upcoming(now, 1, cfg.birthday)[0];
  if (x.days === 0) return `Hoje: ${x.name}${x.holiday ? ', feriado nacional' : ''}.`;
  return `${x.name} ${whenLabel(x)}, ${x.days < 2 ? '' : 'numa '}${WEEKDAY[x.date.getDay()]}${x.holiday ? ' de feriado' : ''}.`.replace('numa domingo', 'num domingo').replace('numa sábado', 'num sábado');
}
export function reportLine(r) {
  if (!r.total) return 'Hoje ainda não rodamos nenhuma tarefa. Bora?';
  const parts = [`${r.done} ${r.done === 1 ? 'tarefa pronta' : 'tarefas prontas'}`]; if (r.files) parts.push(`${r.files} ${r.files === 1 ? 'arquivo mexido' : 'arquivos mexidos'}`);
  if (r.errors) parts.push(`${r.errors} ${r.errors === 1 ? 'parou com erro' : 'pararam com erro'}`);
  return `Hoje: ${parts.join(', ')}.${r.reused > 0.5 ? ` ${Math.round(r.reused * 100)}% do contexto foi reaproveitado.` : ''}`;
}
export function energyLine(e) { return e == null ? null : e < 0.1 ? 'Bateria no fim: o limite está quase acabando.' : e < 0.3 ? 'Bateria baixa. Melhor guardar para o que importa.' : null; }

// ---------- o que fazer quando ninguém está pedindo nada ----------
// Cada item: [pose, duração ms, peso]
export function idleActs(cfg, { now = new Date(), level = 1, energy = null, canWalk = true, reduce = false } = {}) {
  const { b } = cfg; const m = moment(now); const ev = today(cfg, now); const out = []; const add = (...x) => out.push(x);
  if (b.andar && canWalk && !reduce) add('walk', 0, 5);
  if (b.ferramentas) { add('tinker', 5200, 2); add('sweep', 4800, 1.500); }
  if (b.descansar) { add('sit', 7000, m.late ? 3 : 2); add('sleep', 11000, m.late ? 6 : energy != null && energy < 0.15 ? 4 : 0.800); }
  if (b.aleatorio) {
    add('look', 2600, 3); add('hop', 900, 1.500); add('wave', 1800, 1); add('read', 7000, 1.500); add('stretch', 2400, 1); add('think', 3000, 1); add('guitar', 6000, m.friday || m.weekend ? 2 : 0.700); add('ball', 5200, 1.200);
    if (m.part === 'manha' || m.part === 'tarde') add('coffee', 5200, m.monday ? 3 : 1.600);
    if (m.part === 'almoco') add('eat', 4200, 3);
    if (level >= 8) add('fly', 3200, 1);
  }
  if (ev && !ev.quiet && ev.act) add(ev.act, 4200, 5);
  return out;
}
export function choose(list) { let r = Math.random() * list.reduce((n, x) => n + x[2], 0); for (const x of list) { r -= x[2]; if (r <= 0) return x; } return list[0] || null; }

// O que o Claude está fazendo vira pose.
export const PHASE_POSE = { editando: 'tinker', executando: 'work', lendo: 'read', pesquisando: 'scan', pensando: 'think', perguntando: 'think' };
export { THEMES };
