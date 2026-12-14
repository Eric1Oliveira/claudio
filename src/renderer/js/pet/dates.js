// Calendário brasileiro do robô: feriados nacionais, datas móveis (calculadas, não tabeladas) e estações do
// hemisfério sul. Usa o relógio do PC. Só funções puras: dá para testar com qualquer data.

const day = (y, m, d) => new Date(y, m - 1, d);
const plus = (dt, n) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n);
const serial = (dt) => Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate()) / 864e5; // imune a horário de verão
export const daysBetween = (a, b) => serial(b) - serial(a);
export const dayKey = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

// Domingo de Páscoa (calendário gregoriano, algoritmo de Meeus).
export function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100; const d = Math.floor(b / 4); const e = b % 4;
  const g = Math.floor((8 * b + 13) / 25); const k = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const l = (32 + 2 * e + 2 * i - k - (c % 4)) % 7; const m = Math.floor((a + 11 * k + 22 * l) / 451);
  const n = k + l - 7 * m + 114;
  return day(y, Math.floor(n / 31), (n % 31) + 1);
}
// Equinócios e solstícios no horário de Brasília (fórmula de Meeus, erro de minutos): março, junho, setembro, dezembro.
const TURN = [[2451623.80984, 365.24237404], [2451716.56767, 365.24162603], [2451810.21715, 365.24201767], [2451900.05952, 365.24274049]];
function turn(y, k) { const t = new Date((TURN[k][0] + TURN[k][1] * (y - 2000) - 2440587.5) * 864e5 - 3 * 36e5); return day(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
// n-ésimo dia da semana do mês (0 = domingo).
function nth(y, m, weekday, n) { const first = day(y, m, 1); return plus(first, ((weekday - first.getDay() + 7) % 7) + 7 * (n - 1)); }

// Aparência e falas de cada data. `quiet`: dia de respeito ou só informativo, sem festa.
export const THEMES = {
  anonovo: { name: 'Ano Novo', holiday: true, wear: { hat: 'festa' }, garland: 'estrelas', scene: 'champanhe', fx: 'fogos', act: 'celebrate', lines: ['Feliz Ano Novo! Que venham projetos bons.', 'Pulei sete ondinhas aqui na bancada.', 'Ano novo, código novo. Bora!'] },
  carnaval: { name: 'Carnaval', wear: { hat: 'penas', face: 'mascara' }, garland: 'serpentina', scene: 'tambor', fx: 'confete', act: 'dance', lines: ['É Carnaval! Hoje eu trabalho sambando.', 'Meu bloco é o de notas.', 'Confete liberado. Bug, não.'] },
  mulher: { name: 'Dia da Mulher', wear: { hat: 'flores' }, garland: 'flores', scene: 'vaso', fx: 'petalas', act: 'wave', lines: ['Hoje é o Dia Internacional da Mulher. Respeito e reconhecimento, todo dia.'] },
  mentira: { name: 'Dia da Mentira', wear: { hat: 'bobo' }, garland: 'estrelas', fx: 'confete', act: 'flip', lines: ['Apaguei tudo! Primeiro de abril. Está tudo aqui.', 'Hoje não acredite em mim. Nem nessa frase.'] },
  sextasanta: { name: 'Sexta-feira Santa', holiday: true, quiet: true, lines: ['Hoje é Sexta-feira Santa, feriado nacional.'] },
  pascoa: { name: 'Páscoa', wear: { hat: 'coelho' }, garland: 'ovos', scene: 'ovos', fx: 'ovinhos', act: 'hop', lines: ['Feliz Páscoa! Escondi um ovo na bancada.', 'Orelhas novas. Agora escuto até bug.', 'Chocolate também é combustível.'] },
  tiradentes: { name: 'Tiradentes', holiday: true, wear: { neck: 'faixa' }, garland: 'brasil', scene: 'bandeira', act: 'wave', lines: ['Feriado de Tiradentes. Dá para descansar um pouco.'] },
  trabalhador: { name: 'Dia do Trabalhador', holiday: true, wear: { hat: 'capacete' }, garland: 'brasil', act: 'sit', lines: ['Dia do Trabalhador: hoje quem trabalha sou eu.', 'Capacete posto. Mas o dia é de descanso.'] },
  maes: { name: 'Dia das Mães', wear: { hat: 'flores' }, garland: 'coracoes', scene: 'vaso', fx: 'petalas', act: 'love', lines: ['Feliz Dia das Mães! Já ligou para a sua?', 'Flores para todas as mães.'] },
  cafe: { name: 'Dia Nacional do Café', garland: 'cafe', act: 'coffee', lines: ['Dia Nacional do Café! Meu feriado preferido.', 'Hoje o café é por minha conta.'] },
  namorados: { name: 'Dia dos Namorados', wear: { hat: 'coracoes' }, garland: 'coracoes', scene: 'balao', fx: 'coracoes', act: 'love', lines: ['Feliz Dia dos Namorados! Não vire a noite aqui.', 'Meu par perfeito é uma tomada 220.'] },
  junina: { name: 'Festa Junina', wear: { hat: 'palha', neck: 'xadrez' }, garland: 'bandeirinhas', scene: 'fogueira', fx: 'faiscas', act: 'dance', lines: ['Olha a chuva! É mentira!', 'Pamonha, canjica e deploy.', 'Anarriê! Cada um com o seu par.', 'Fogueira acesa. Cuidado com os cabos.'] },
  corpus: { name: 'Corpus Christi', quiet: true, lines: ['Hoje é Corpus Christi, ponto facultativo em boa parte do país.'] },
  amigo: { name: 'Dia do Amigo', garland: 'coracoes', fx: 'coracoes', act: 'love', lines: ['Feliz Dia do Amigo! Você é o meu.', 'Mande um oi para alguém que faz falta.'] },
  pais: { name: 'Dia dos Pais', wear: { face: 'bigode', neck: 'gravata' }, garland: 'estrelas', act: 'wave', lines: ['Feliz Dia dos Pais! Caprichei no bigode.', 'Hoje estou liberado para piada de tiozão.'] },
  independencia: { name: 'Independência do Brasil', holiday: true, wear: { hat: 'boneBr', neck: 'faixa' }, garland: 'brasil', scene: 'bandeira', fx: 'confeteBr', act: 'wave', lines: ['Sete de setembro, feriado nacional. Viva o Brasil!'] },
  programador: { name: 'Dia do Programador', wear: { face: 'nerd' }, garland: 'codigo', scene: 'terminal', fx: 'codigo', act: 'work', lines: ['Dia 256 do ano: é o Dia do Programador!', 'Existem 10 tipos de robô: os que sabem binário e os outros.', 'Na minha máquina funciona.'] },
  primavera: { name: 'Início da primavera', wear: { hat: 'flores' }, garland: 'flores', scene: 'vaso', fx: 'petalas', act: 'dance', lines: ['A primavera chegou por aqui. Plantei flores na bancada.'] },
  criancas: { name: 'Dia das Crianças e de N. Sra. Aparecida', holiday: true, wear: { hat: 'helice' }, garland: 'baloes', scene: 'balao', fx: 'confete', act: 'ball', lines: ['Feliz Dia das Crianças! Hoje é dia de brincar.', 'Vamos bater uma bola?'] },
  professor: { name: 'Dia do Professor', wear: { hat: 'formatura' }, garland: 'estrelas', scene: 'livros', act: 'read', lines: ['Feliz Dia do Professor! Quem ensinou você a programar?'] },
  saci: { name: 'Dia do Saci e Halloween', wear: { hat: 'saci' }, garland: 'aboboras', scene: 'abobora', fx: 'morcegos', act: 'saci', lines: ['Aqui no Brasil, 31 de outubro é do Saci!', 'Doces ou bugs?', 'Se algo sumir da bancada, foi o Saci.'] },
  finados: { name: 'Finados', holiday: true, quiet: true, scene: 'vela', lines: ['Hoje é Finados, feriado nacional. Dia de lembrar com carinho.'] },
  republica: { name: 'Proclamação da República', holiday: true, wear: { neck: 'faixa' }, garland: 'brasil', scene: 'bandeira', act: 'wave', lines: ['Proclamação da República, feriado nacional.'] },
  consciencia: { name: 'Dia da Consciência Negra', holiday: true, quiet: true, lines: ['Dia da Consciência Negra, feriado nacional. Dia de memória, de Zumbi e de Dandara.'] },
  blackfriday: { name: 'Black Friday', wear: { neck: 'etiqueta' }, garland: 'etiquetas', scene: 'sacola', act: 'look', lines: ['Black Friday: confira o preço de antes, hein.', 'Tudo pela metade do dobro. Cuidado!'] },
  natal: { name: 'Natal', holiday: true, wear: { hat: 'noel' }, garland: 'luzes', scene: 'arvore', fx: 'neve', act: 'gift', lines: ['Ho ho ho! Já fez sua lista?', 'Montei a árvore aqui na bancada.', 'Neve aqui só de mentira: no Brasil é verão.', 'Pisca-pisca testado. Todas as lâmpadas passaram.'], dayLines: ['Feliz Natal! Hoje o melhor commit é um abraço.'] },
  fimdeano: { name: 'Fim de ano', wear: { face: 'sol' }, garland: 'estrelas', scene: 'praia', act: 'sit', lines: ['Modo praia ligado.', 'O ano está acabando. Bom momento para um backup.'] },
  aniversario: { name: 'Seu aniversário', wear: { hat: 'festa' }, garland: 'baloes', scene: 'bolo', fx: 'confete', act: 'celebrate', lines: ['Feliz aniversário! Hoje quem manda é você. Como sempre.', 'Parabéns! Fiz um bolo de 64 bits.'] },
};

// Datas de um ano. A ordem é a prioridade quando duas caem no mesmo dia.
export function eventsOf(y, birthday = '') {
  const e = easter(y); const ev = (id, date, from = date, to = date) => ({ id, date, from, to, name: THEMES[id].name, holiday: !!THEMES[id].holiday });
  const out = [];
  const b = /^(\d{2})-(\d{2})$/.exec(birthday || ''); // DD-MM
  if (b) { const d = day(y, Number(b[2]), Number(b[1])); out.push(ev('aniversario', d.getMonth() + 1 === Number(b[2]) ? d : day(y, 2, 28))); } // 29/02 em ano comum
  out.push(
    ev('anonovo', day(y, 1, 1), day(y - 1, 12, 31)), ev('carnaval', plus(e, -47), plus(e, -51)), ev('mulher', day(y, 3, 8)), ev('mentira', day(y, 4, 1)),
    ev('sextasanta', plus(e, -2)), ev('tiradentes', day(y, 4, 21)), ev('pascoa', e, plus(e, -6)), ev('trabalhador', day(y, 5, 1)), ev('maes', nth(y, 5, 0, 2)), ev('cafe', day(y, 5, 24)),
    ev('namorados', day(y, 6, 12)), ev('junina', day(y, 6, 24), day(y, 6, 13), day(y, 6, 30)), ev('corpus', plus(e, 60)), ev('amigo', day(y, 7, 20)), ev('pais', nth(y, 8, 0, 2)),
    ev('independencia', day(y, 9, 7)), ev('programador', plus(day(y, 1, 1), 255)), ev('primavera', turn(y, 2), turn(y, 2), plus(turn(y, 2), 2)), ev('criancas', day(y, 10, 12)), ev('professor', day(y, 10, 15)),
    ev('saci', day(y, 10, 31), day(y, 10, 29)), ev('finados', day(y, 11, 2)), ev('republica', day(y, 11, 15)), ev('consciencia', day(y, 11, 20)), ev('blackfriday', plus(nth(y, 11, 4, 4), 1)),
    ev('natal', day(y, 12, 25), day(y, 12, 1)), ev('fimdeano', day(y, 12, 26), day(y, 12, 26), day(y, 12, 30)));
  return out;
}

// O que está valendo agora (ou null). `isDay`: é o dia em si, não a temporada. Carnaval é a folia inteira, de sexta a terça.
export function eventOn(now = new Date(), birthday = '') {
  const s = serial(now); const list = [...eventsOf(now.getFullYear(), birthday), ...eventsOf(now.getFullYear() + 1, birthday)].filter((x) => s >= serial(x.from) && s <= serial(x.to));
  // No próprio dia, a data vence uma temporada (ex.: Dia das Crianças dentro de outra janela).
  const hit = list.find((x) => serial(x.date) === s) || list[0];
  if (!hit) return null;
  const isDay = serial(hit.date) === s || hit.id === 'carnaval';
  return { ...hit, ...THEMES[hit.id], isDay, daysLeft: isDay ? 0 : Math.max(0, serial(hit.date) - s) };
}

export function upcoming(now = new Date(), n = 8, birthday = '') {
  return [...eventsOf(now.getFullYear(), birthday), ...eventsOf(now.getFullYear() + 1, birthday)].map((x) => ({ ...x, days: daysBetween(now, x.date) }))
    .filter((x) => x.days >= 0 && x.id !== 'fimdeano').sort((a, b) => a.days - b.days).slice(0, n);
}
export const nextHoliday = (now = new Date()) => upcoming(now, 99).find((x) => x.holiday && x.days > 0);

export function season(now = new Date()) { const past = TURN.filter((_, k) => serial(now) >= serial(turn(now.getFullYear(), k))).length; return ['verao', 'outono', 'inverno', 'primavera', 'verao'][past]; }
export function moment(now = new Date()) {
  const h = now.getHours(); const w = now.getDay();
  return { part: h < 5 ? 'madrugada' : h < 11 ? 'manha' : h < 14 ? 'almoco' : h < 18 ? 'tarde' : 'noite', late: h >= 22 || h < 5, weekend: w === 0 || w === 6, friday: w === 5, monday: w === 1, season: season(now) };
}
export const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const whenLabel = (x) => (x.days === 0 ? 'hoje' : x.days === 1 ? 'amanhã' : `em ${x.days} dias`);
