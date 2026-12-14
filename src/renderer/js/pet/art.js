// Desenhos do robô (SVG fixo do próprio app). Corpo em 64×80: cabeça y 11–43, ombros y 47, pés y 74.

export const BODY = `
<ellipse class="b-shadow" cx="32" cy="77" rx="15" ry="2.6"/>
<g class="b-all">
  <g class="s-back"></g>
  <g class="b-leg b-leg-l"><rect class="b-limb" x="22.5" y="59" width="7" height="12" rx="3.5"/><rect class="b-foot" x="20.5" y="68.5" width="11" height="5.5" rx="2.7"/></g>
  <g class="b-leg b-leg-r"><rect class="b-limb" x="34.5" y="59" width="7" height="12" rx="3.5"/><rect class="b-foot" x="32.5" y="68.5" width="11" height="5.5" rx="2.7"/></g>
  <rect class="b-torso" x="17" y="42.5" width="30" height="19" rx="7"/><path class="b-shade" d="M17 54v.5a7 7 0 0 0 7 7h16a7 7 0 0 0 7-7V54a7 7 0 0 1-7 5H24a7 7 0 0 1-7-5z"/>
  <rect class="b-plate" x="22" y="47" width="20" height="10" rx="3"/>
  <g class="b-batt"><rect x="24.5" y="49.6" width="13" height="4.8" rx="1.4"/><rect class="b-cap" x="38" y="51" width="1.4" height="2" rx=".6"/><rect class="b-charge" x="25.4" y="50.5" width="11.2" height="3" rx=".8"/></g>
  <g class="s-neck"></g>
  <g class="s-front"></g>
  <g class="b-arm b-arm-l"><rect class="b-limb" x="10" y="45" width="6" height="12" rx="3"/><circle class="b-hand" cx="13" cy="58" r="3.6"/></g>
  <g class="b-arm b-arm-r"><g class="s-hand"></g><rect class="b-limb" x="48" y="45" width="6" height="12" rx="3"/><circle class="b-hand" cx="51" cy="58" r="3.6"/></g>
  <g class="b-head">__HEAD__</g>
</g>
<g class="s-over"></g>`;

export const HEAD = `
    <line class="b-ant" x1="32" y1="11.5" x2="32" y2="5.5"/><circle class="b-bulb" cx="32" cy="4.2" r="3"/>
    <rect class="b-ear" x="4" y="22" width="5" height="11" rx="2"/><rect class="b-ear" x="55" y="22" width="5" height="11" rx="2"/>
    <rect class="b-shell" x="8" y="11" width="48" height="32" rx="13"/><path class="b-shine" d="M14 20.5C15 16 18 13.6 23 13.4h9"/>
    <rect class="b-screen" x="13" y="16" width="38" height="22" rx="8"/>
    <g class="b-gaze"><g class="b-eyes"><rect class="b-eye" x="21" y="20" width="6" height="10.5" rx="3"/><rect class="b-eye" x="37" y="20" width="6" height="10.5" rx="3"/></g>
      <g class="s-eyes"></g><path class="b-mouth" d="M28.6 33.4q3.4 2.4 6.8 0"/></g>
    <g class="b-brows"><path d="M20 18.8l6.5 2.2"/><path d="M44 18.8l-6.5 2.2"/></g>
    <g class="s-face"></g><g class="s-hat"></g>`;

const heart = (x, y, s, f) => `<path d="M0 2.6C-1.4-.4-5-.2-5 3c0 2.8 3 4.6 5 6.6 2-2 5-3.8 5-6.6 0-3.2-3.6-3.4-5-.4z" transform="translate(${x} ${y}) scale(${s})" fill="${f}"/>`;
const flower = (x, y, r, f) => `<g transform="translate(${x} ${y})">${[0, 72, 144, 216, 288].map((a) => `<circle cx="0" cy="${-r}" r="${r * .85}" fill="${f}" transform="rotate(${a})"/>`).join('')}<circle r="${r * .7}" fill="#f7d774"/></g>`;
const star = (x, y, s, f) => `<path d="M0-5l1.5 3.3 3.5.4-2.6 2.4.7 3.5L0 2.8l-3.1 1.8.7-3.5L-5-1.3l3.5-.4z" transform="translate(${x} ${y}) scale(${s})" fill="${f}"/>`;

// Olhos especiais no visor (os normais somem quando há um destes).
export const EYES = {
  happy: '<path class="e-line" d="M20.5 28q3.5-5.4 7 0M36.5 28q3.5-5.4 7 0"/>',
  sleep: '<path class="e-line" d="M20.5 26q3.5 2.6 7 0M36.5 26q3.5 2.6 7 0"/>',
  wink: '<rect class="b-eye" x="21" y="20" width="6" height="10.5" rx="3"/><path class="e-line" d="M36.5 26.5q3.5-4 7 0"/>',
  love: heart(24, 20.4, .95, '#ff7d8f') + heart(40, 20.4, .95, '#ff7d8f'),
  star: star(24, 25.4, 1.05, '#ffd76a') + star(40, 25.4, 1.05, '#ffd76a'),
  dizzy: '<path class="e-line" d="M21 22l6 7M27 22l-6 7M37 22l6 7M43 22l-6 7"/>',
};

const pom = (x, y) => `<circle cx="${x}" cy="${y}" r="4.2" fill="#f6f2ea"/>`;
const cap = (a, b) => `<path d="M13 14C13 3 21-2 32-2s19 5 19 16z" fill="${a}"/><path d="M32-2v16" stroke="rgba(0,0,0,.16)" stroke-width="1.2"/><path d="M42 11.5c10-.8 17 .8 18.5 4.2-6 .8-12 .6-19-.2z" fill="${b}"/><circle cx="32" cy="-2" r="1.8" fill="${b}"/>`;
export const HATS = {
  noel: `<path d="M12 12C14 0 25-9 39-8c9 .7 14 6 15.500 13l-5.500 1.500c-1-2.500-3-3.500-5-3.300 3 3.400 4.700 6 5.500 9.300z" fill="#d8433f"/><path d="M20 4c4-6 10-9 18-9" stroke="#ef6a62" stroke-width="2" fill="none" stroke-linecap="round"/><rect x="8.500" y="9" width="47" height="7.500" rx="3.700" fill="#f6f2ea"/>${pom(52.500, 7)}`,
  festa: `<path d="M20.500 13L32-11l11.500 24z" fill="#5fa8e6"/><path d="M24 5.500l11-3.500M22 10.500l17-5.500M27.500-1.500l6-2" stroke="#ffd76a" stroke-width="2"/><ellipse cx="32" cy="13" rx="12" ry="2.600" fill="#3f86c6"/>${star(32, -12, 1.05, '#ffd76a')}`,
  penas: `${[[-62, '#2fa8a0'], [62, '#2fa8a0'], [-42, '#e2557f'], [42, '#e2557f'], [-21, '#f0b43c'], [21, '#f0b43c'], [0, '#7a5bd0']].map(([a, c]) => `<g transform="rotate(${a} 32 17)"><path d="M32 12c-5.500-6-5.500-17 0-25 5.500 8 5.500 19 0 25z" fill="${c}"/><path d="M32 10V-7" stroke="rgba(255,255,255,.45)" stroke-width="1"/></g>`).join('')}<path d="M11 15.500C17 8.500 47 8.500 53 15.500l-3 2.500C43 13 21 13 14 18z" fill="#f2c14e"/><circle cx="32" cy="12.300" r="2.500" fill="#e2557f"/><circle cx="22" cy="13.600" r="1.600" fill="#2fa8a0"/><circle cx="42" cy="13.600" r="1.600" fill="#2fa8a0"/>`,
  coelho: '<g class="ear-l"><path d="M18 13c-6-9-7-22-2-24s9 10 9.500 23z" fill="#f3eee6"/><path d="M19.500 9c-3.500-6-4.500-15-2.500-16s4.500 7 5 15z" fill="#f2a7b5"/></g><g class="ear-r"><path d="M46 13c6-9 7-22 2-24s-9 10-9.500 23z" fill="#f3eee6"/><path d="M44.500 9c3.500-6 4.500-15 2.500-16s-4.500 7-5 15z" fill="#f2a7b5"/></g>',
  palha: '<ellipse cx="32" cy="12.500" rx="29" ry="5.400" fill="#d9ab52"/><path d="M17 11.500C16 0 21-5 32-5s16 5 15 16.500c-6 2.600-24 2.600-30 0z" fill="#eec56f"/><path d="M16.800 8.200c7 3 23.400 3 30.400 0l.2 3.400c-7 3-23.800 3-30.800 0z" fill="#c8433d"/><path d="M4 12l-2.500-2M60 12l2.500-2.200M9 15.500L6.500 18M55 15.500l2.500 2.500M23-2l2 8M32-4v9M41-2l-2 8" stroke="#c0923c" stroke-width="1.100" stroke-linecap="round"/>',
  capacete: '<path d="M12 13C12 1 20-4 32-4S52 1 52 13z" fill="#f0b93a"/><path d="M27.500-4h9v17h-9z" fill="#ffd269"/><rect x="7.500" y="11" width="49" height="5" rx="2.500" fill="#d99c22"/>',
  flores: `<path d="M9 16C14 6 50 6 55 16" fill="none" stroke="#5f9e58" stroke-width="3.200" stroke-linecap="round"/>${flower(12, 14, 2.500, '#f29bb0')}${flower(21.500, 9.500, 2.800, '#f6f2ea')}${flower(32, 8, 3.200, '#f07f93')}${flower(42.500, 9.500, 2.800, '#f6f2ea')}${flower(52, 14, 2.500, '#b79be8')}`,
  boneBr: cap('#f2c737', '#2f9e57'), bone: cap('#3f6fb5', '#2b4f86'),
  helice: '<path d="M14 14C14 4 21-1 32-1s18 5 18 15z" fill="#e25b4c"/><path d="M26-.3C22 3 21 8 21.500 14h7C28 8 28 3 32-1zM38-.3C42 3 43 8 42.500 14H50C50 5 45 .5 38-.3z" fill="#4f9be0"/><path d="M32-1v-6" stroke="#d9d4c8" stroke-width="2"/><g class="prop-spin"><ellipse cx="25" cy="-7.500" rx="7" ry="2.200" fill="#f2c737"/><ellipse cx="39" cy="-7.500" rx="7" ry="2.200" fill="#5bb974"/></g><circle cx="32" cy="-7.500" r="1.900" fill="#d9d4c8"/>',
  formatura: '<path d="M18 6h28v8c-8 3-20 3-28 0z" fill="#2b3550"/><path d="M32-8l29 10-29 10L3 2z" fill="#3b4a70"/><path d="M32 2l21 4v9" fill="none" stroke="#f2c14e" stroke-width="1.600"/><path d="M51 14h4l.8 6h-5.600z" fill="#f2c14e"/>',
  saci: '<path d="M11.500 14C12-2 25-9 38-6c9 2 13 8 12.500 13-3.500-3.500-8-3.500-10-1.500 6 1.500 10 4.500 12 8.500z" fill="#cf3a34"/><path d="M11 12.500c10-3 32-3 42 0v4c-10-2.600-32-2.600-42 0z" fill="#b02c28"/>',
  bobo: '<path d="M12 14C8 6 4 2-1 3c1-9 13-11 20-2C22-6 27-9 32-12c5 3 10 6 13 13 7-9 19-7 20 2-5-1-9 3-13 11z" fill="#7a5bd0"/><path d="M19 1c3-7 8-10 13-13v26H12C17 11 19 6 19 1z" fill="#f0b43c"/><circle cx="-1" cy="3.500" r="2.500" fill="#f2c14e"/><circle cx="32" cy="-12" r="2.500" fill="#f2c14e"/><circle cx="65" cy="3.500" r="2.500" fill="#f2c14e"/>',
  coracoes: `<path d="M13 15C18 8.500 46 8.500 51 15" fill="none" stroke="#e2557f" stroke-width="2.600" stroke-linecap="round"/><path class="spring" d="M22 10L18-1M42 10l4-11" stroke="#d9d4c8" stroke-width="1.500"/>${heart(17.500, -9, 1, '#ff6f86')}${heart(46.500, -9, 1, '#ff6f86')}`,
  dormir: `<path d="M12 12C15-1 27-8 40-5c8 2 14 9 17 18l-5 1c-3-5-6-7-9-7.500 3 2 5 4 6 6.500z" fill="#4a5f9e"/>${star(27, 1, .5, '#ffd76a')}${star(38, 0, .4, '#ffd76a')}${star(33, 7, .4, '#ffd76a')}<rect x="9" y="9.500" width="46" height="6.500" rx="3.200" fill="#dfe4f2"/><circle cx="55.500" cy="14.500" r="3.800" fill="#dfe4f2"/>`,
  fone: '<path d="M6 25C5 1 59 1 58 25" fill="none" stroke="#2b3036" stroke-width="4"/><path d="M8 20C10 4 54 4 56 20" fill="none" stroke="#59636d" stroke-width="1.200"/><rect x="0" y="19" width="9" height="17" rx="4.500" fill="#d24b48"/><rect x="55" y="19" width="9" height="17" rx="4.500" fill="#d24b48"/>',
  coroa: '<path d="M13 13L10-3l10.500 7L32-9 43.500 4 54-3l-3 16c-9 2.600-29 2.600-38 0z" fill="#f2c14e"/><path d="M13 13c9 2.600 29 2.600 38 0l-.7-4c-9 2.600-27.600 2.600-36.600 0z" fill="#d99c22"/><circle cx="32" cy="-9" r="2.200" fill="#e2557f"/><circle cx="10" cy="-3" r="1.900" fill="#5fa8e6"/><circle cx="54" cy="-3" r="1.900" fill="#5fa8e6"/>',
  cangaceiro: `<path d="M3 13C5-6 18-12 32-12S59-6 61 13c-8-6-18-8-29-8S11 7 3 13z" fill="#8a5a34"/><path d="M14 14C15 5 21 1 32 1s17 4 18 13c-8-2.500-28-2.500-36 0z" fill="#a8713f"/>${star(32, -3.500, .95, '#f2c14e')}${star(19, -.500, .6, '#e9dcc0')}${star(45, -.500, .6, '#e9dcc0')}<path d="M13 14.500c9-3 29-3 38 0" fill="none" stroke="#5d3a1f" stroke-width="1.800"/>`,
};

const lens = (x) => `<rect x="${x}" y="19.500" width="14.500" height="11" rx="4.500" fill="#25303c" stroke="#f0b43c" stroke-width="1.700"/><path d="M${x + 3} 27l4-5M${x + 6.500} 27.500l2.500-3.200" stroke="rgba(255,255,255,.5)" stroke-width="1.300" stroke-linecap="round"/>`;
export const FACES = {
  mascara: '<path fill-rule="evenodd" d="M11 20c7-4.500 14-3.500 21 .5 7-4 14-5 21-.5-.5 9-4.500 13-10.500 13-4.500 0-8-2-10.500-5.500C29.500 31 26 33 21.500 33 15.500 33 11.500 29 11 20zm13-.2c-3.200 0-4.800 2.400-4.800 5.400s1.600 5.200 4.800 5.200 4.800-2.200 4.800-5.200-1.600-5.400-4.800-5.400zm16 0c-3.200 0-4.800 2.400-4.800 5.400s1.600 5.200 4.800 5.200 4.800-2.200 4.800-5.200-1.600-5.400-4.800-5.400z" fill="#e2557f"/><path d="M11 20c7-4.500 14-3.500 21 .5 7-4 14-5 21-.5" fill="none" stroke="#f2c14e" stroke-width="1.600"/>',
  sol: `${lens(15.500)}${lens(34)}<path d="M30 23.500q2-1.600 4 0M15.500 23l-6-1.500M48.500 23l6-1.500" stroke="#f0b43c" stroke-width="1.700" fill="none"/>`,
  nerd: '<circle cx="24" cy="25.300" r="7.400" fill="rgba(142,227,200,.08)" stroke="#efe7d6" stroke-width="1.900"/><circle cx="40" cy="25.300" r="7.400" fill="rgba(142,227,200,.08)" stroke="#efe7d6" stroke-width="1.900"/><path d="M31 24.500h2M16.600 24l-7-1.500M47.400 24l7-1.500" stroke="#efe7d6" stroke-width="1.900"/><rect x="30.200" y="22.600" width="3.600" height="3.600" rx=".6" fill="#fff"/>',
  bigode: '<path d="M32 32.500c-2.500-2.600-7-2.400-9 .2-1.300 1.700-3.200 1.900-4.800.8.6 3.600 4 5.200 7.300 4.500 2.800-.5 5-1.900 6.500-3.600 1.500 1.700 3.700 3.100 6.500 3.600 3.300.7 6.700-.9 7.300-4.500-1.600 1.100-3.500.9-4.800-.8-2-2.600-6.500-2.800-9-.2z" fill="#5d3a1f" stroke="#e9dcc0" stroke-width=".6"/>',
};
export const NECKS = {
  cachecol: '<path d="M36 44h7.500v13.500H36z" fill="#b8403c"/><path d="M36 50.500h7.500v3H36z" fill="#f0e6d4"/><rect x="15" y="40.500" width="34" height="6.500" rx="3.200" fill="#cf4b46"/><path d="M22 40.500v6.500M29 40.500v6.500M43 40.500v6.500" stroke="#f0e6d4" stroke-width="2"/>',
  gravata: '<path d="M29.500 43h5l1.200 3.600L32 49l-3.700-2.400z" fill="#8f2f3d"/><path d="M30.400 48h3.200l2.400 9.500-4 3.500-4-3.500z" fill="#b23c4c"/><path d="M29.700 52.500l5 2.500M29 56l5.500 2.600" stroke="#e9b7a0" stroke-width="1"/>',
  borboleta: '<path d="M32 46l-8.500-4.200v8.400zM32 46l8.500-4.200v8.400z" fill="#c8433d"/><circle cx="32" cy="46" r="2.400" fill="#8f2f2b"/>',
  faixa: '<path d="M18 44.500l7-2L47 56v3.500l-4 2z" fill="#2f9e57"/><path d="M20.300 44l2.600-.8L46.400 57.600l-.9 1.900z" fill="#f2c737"/><circle cx="33" cy="51.600" r="3.300" fill="#2f5fa8"/><path d="M30 51.200q3-1 6 .9" stroke="#fff" stroke-width=".9" fill="none"/>',
  xadrez: '<path d="M18 43h28l-14 11z" fill="#c8433d"/><path d="M23 43l11.500 9M30 43l7.500 6M41 43L29.500 52M34 43l-7.500 6" stroke="#f0e6d4" stroke-width="1.300"/><circle cx="32" cy="45" r="2.200" fill="#f2c14e"/>',
  etiqueta: '<path d="M43 45l8-3" stroke="#d9d4c8" stroke-width="1.200"/><g transform="rotate(12 24 52)"><path d="M15 47h15l4 5-4 5H15z" fill="#f2c14e"/><circle cx="30" cy="52" r="1.300" fill="#1d2125"/><text x="21.500" y="54.700" text-anchor="middle" font-size="7.500" font-weight="800" fill="#1d2125">%</text></g>',
  medalha: '<path d="M25 42.500l7 8 7-8" fill="none" stroke="#4f9be0" stroke-width="2.600"/><circle cx="32" cy="53" r="4.400" fill="#f2c14e"/>' + star(32, 53.200, .55, '#a8741a'),
};
export const BACKS = {
  capa: '<path class="cape" d="M18 43.500h28c4 9 6 18 7 27-9 3.500-33 3.500-42 0 1-9 3-18 7-27z" fill="#b8323a"/><path class="cape" d="M20 45c-3 9-4.500 17-5 25M44 45c3 9 4.500 17 5 25" stroke="#8d2129" stroke-width="1.500" fill="none"/>',
  jato: '<rect x="11.500" y="43" width="9" height="17" rx="4" fill="#8c959e"/><rect x="43.500" y="43" width="9" height="17" rx="4" fill="#8c959e"/><path d="M11.500 47h9M43.500 47h9" stroke="#d24b48" stroke-width="2"/><g class="flame"><path d="M13 60h6l-3 11z" fill="#f2a33c"/><path d="M45 60h6l-3 11z" fill="#f2a33c"/><path d="M14.500 60h3l-1.500 6z" fill="#ffe08a"/><path d="M46.500 60h3l-1.500 6z" fill="#ffe08a"/></g>',
};

// Objetos. `hand`: gira com a mão direita; `front`: à frente do corpo; `over`: solto em volta.
export const PROPS = {
  chave: { hand: '<rect x="49.600" y="58" width="2.800" height="11" rx="1.200" fill="#c9ccd0"/><path d="M47.800 69a3.500 3.500 0 1 0 6.400 0L53 70.500h-4z" fill="#c9ccd0"/>' },
  lupa: { hand: '<path d="M51 60v6" stroke="#8a5a34" stroke-width="3" stroke-linecap="round"/><circle cx="51" cy="72" r="6" fill="rgba(160,220,240,.3)" stroke="#e9dcc0" stroke-width="2.200"/>' },
  cafe: { hand: '<g transform="rotate(118 51 60)"><path d="M46 55h10v8a3.500 3.500 0 0 1-3.500 3.500h-3A3.500 3.500 0 0 1 46 63z" fill="#f3eee6"/><path d="M56 57.500h1.500a2.500 2.500 0 0 1 0 5H56" fill="none" stroke="#f3eee6" stroke-width="1.700"/><ellipse cx="51" cy="55.300" rx="5" ry="1.400" fill="#6b4226"/></g>' },
  pao: { hand: '<g transform="translate(51 62)"><circle r="5.200" fill="#e8b45c"/><path d="M-3-1.500q1.500-1.500 3 0M0 2q1.500-1.500 3 0" stroke="#c98f35" stroke-width="1.100" fill="none"/></g>' },
  agua: { hand: '<g transform="rotate(118 51 60)"><path d="M46.500 54h9l-1.200 12h-6.600z" fill="rgba(140,205,240,.45)" stroke="#d7eef9" stroke-width="1.200"/><path d="M47 58.500h8l-.8 7h-6.400z" fill="#6cb5e8"/></g>' },
  vassoura: { hand: '<path d="M51 44v26" stroke="#b98445" stroke-width="2.400" stroke-linecap="round"/><path d="M46.500 69h9l2 8h-13z" fill="#e8c069"/><path d="M48 71v5M51 71v5M54 71v5" stroke="#b98445" stroke-width=".9"/>' },
  bandeira: { hand: '<path d="M51 60V82" stroke="#d9d4c8" stroke-width="2" stroke-linecap="round"/><g transform="rotate(180 51 74)"><rect x="33" y="66" width="18" height="12.500" rx="1" fill="#2f9e57"/><path d="M42 67.500l7.500 4.800-7.500 4.800-7.500-4.800z" fill="#f2c737"/><circle cx="42" cy="72.300" r="2.700" fill="#2f5fa8"/></g>' },
  laptop: { front: '<path d="M19 47.500h26a1.500 1.500 0 0 1 1.500 1.500v11h-29V49a1.500 1.500 0 0 1 1.500-1.500z" fill="#8c959e"/><rect x="14.500" y="60" width="35" height="3" rx="1.500" fill="#b6bec6"/><circle class="lap-led" cx="32" cy="54" r="2" fill="#8ee3c8"/>' },
  livro: { front: '<path d="M32 50c-4-2.500-9-3-13.500-2v13c4.500-1 9.500-.5 13.500 2z" fill="#4f84c4"/><path d="M32 50c4-2.500 9-3 13.500-2v13c-4.500-1-9.500-.5-13.500 2z" fill="#3d6aa3"/><path class="page" d="M32 50.500c3.500-2.200 8-2.700 12-2v11c-4-.8-8.500-.4-12 2z" fill="#f3eee6"/><path d="M34.500 53q4-1.700 7.500-1.400M34.500 56q4-1.700 7.500-1.400" stroke="#b9b1a2" stroke-width=".9" fill="none"/>' },
  presente: { front: '<g class="gift"><rect x="20" y="51" width="24" height="15" rx="1.500" fill="#2f9e57"/><path d="M30 51h4v15h-4z" fill="#f2c14e"/><g class="gift-lid"><rect x="18" y="46.500" width="28" height="5.500" rx="1.500" fill="#38b266"/><path d="M30 46.500h4V52h-4z" fill="#f2c14e"/><path d="M32 46.500c-7-1-8-7-3.500-6.500 2.500.3 3.500 3.500 3.500 6.500 0-3 1-6.200 3.500-6.500 4.500-.5 3.500 5.500-3.500 6.500z" fill="#f2c14e"/></g></g>' },
  violao: { front: '<g transform="rotate(-24 32 55)"><rect x="40" y="52.300" width="22" height="3.600" rx="1" fill="#6b4226"/><rect x="60" y="51" width="6" height="6" rx="1.500" fill="#8a5a34"/><path d="M41 54c0-4.500-3.500-6-7-5-2 .6-3.500.6-5 0-5.500-2-12 1-12 6s6.500 8 12 6c1.500-.6 3-.6 5 0 3.500 1 7-2.500 7-7z" fill="#d88f3f"/><circle cx="33" cy="54.300" r="2.700" fill="#4a2c16"/><path d="M22 53.300h40M22 55.300h40" stroke="#f0e6d4" stroke-width=".5"/></g>' },
  pandeiro: { hand: '<circle cx="51" cy="64" r="7.500" fill="#f3eee6" stroke="#c8433d" stroke-width="2.400"/><circle cx="44.500" cy="60" r="1.500" fill="#f2c14e"/><circle cx="57.500" cy="60" r="1.500" fill="#f2c14e"/><circle cx="51" cy="71.500" r="1.500" fill="#f2c14e"/>' },
  bola: { over: '<g class="ball"><circle cx="46" cy="70" r="5.600" fill="#f6f2ea"/><path d="M46 66.800l2.800 2-1 3.300h-3.600l-1-3.300z" fill="#2b3036"/><path d="M46 64.500v2.300M51.300 68.500l-2.500.3M49 75l-1.200-2.900M43 75l1.200-2.900M40.700 68.500l2.500.3" stroke="#2b3036" stroke-width="1"/></g>' },
  pergunta: { over: '<g class="b-q"><rect x="45" y="-5" width="19" height="16" rx="5.500" fill="#eb9458"/><path d="M50 10l-3 5 8-4z" fill="#eb9458"/><text x="54.500" y="7.500" text-anchor="middle" font-size="12" font-weight="800" fill="#1b1407">?</text></g>' },
  ideia: { over: '<g class="b-q"><circle cx="56" cy="1" r="6" fill="#ffe08a"/><path d="M53.500 7.500h5M54 9.500h4" stroke="#c9ccd0" stroke-width="1.500" stroke-linecap="round"/><path d="M56-8.500v-2.500M64.500-3l2-1M47.500-3l-2-1" stroke="#ffe08a" stroke-width="1.500" stroke-linecap="round"/></g>' },
  zzz: { over: '<g class="b-zzz"><text x="51" y="10">z</text><text x="57" y="3">z</text></g>' },
  gota: { over: '<path class="b-sweat" d="M57.500 14c2.600 3.600 2.600 6 0 7-2.600-1-2.600-3.400 0-7z" fill="#82abd9"/>' },
  timer: { hand: '<g transform="translate(51 63)"><circle r="6.500" fill="#f3eee6" stroke="#c8433d" stroke-width="2"/><path d="M0 0V-4M0 0l2.800 1.500" stroke="#2b3036" stroke-width="1.400" stroke-linecap="round"/></g>' },
};

// Cenários no chão (44×48, base em y=48).
export const SCENES = {
  arvore: '<rect x="19" y="40" width="6" height="8" fill="#6b4226"/><path d="M22 2l9 13h-4.500l8 11H30l9 14H5l9-14H9.500l8-11H13z" fill="#2f8a50"/><path d="M11 33q11 5 20-1M14.500 22q8 4 14-.5M17.500 12.500q5 2.500 9 0" stroke="#f2c14e" stroke-width="1.200" fill="none"/><g class="twk"><circle cx="14" cy="35" r="1.700" fill="#e2557f"/><circle cx="27" cy="33.500" r="1.700" fill="#6cb5e8"/><circle cx="19" cy="24" r="1.600" fill="#ffd76a"/></g><g class="twk b"><circle cx="21" cy="36.500" r="1.700" fill="#ffd76a"/><circle cx="26" cy="22.500" r="1.600" fill="#e2557f"/><circle cx="22" cy="14" r="1.500" fill="#6cb5e8"/></g>' + star(22, 3, .95, '#ffd76a') + '<rect x="30" y="39" width="10" height="9" rx="1" fill="#c8433d"/><path d="M34 39h2v9h-2z" fill="#f3eee6"/>',
  fogueira: '<g class="flame"><path d="M22 10c9 9 11 16 8 24-2 5-14 5-16 0-3-8 5-11 8-24z" fill="#ee8434"/><path d="M22.500 20c5 6 6 10 4 14-1.500 3-8 3-9 0-1.500-4.500 3-7 5-14z" fill="#ffd76a"/></g><g stroke-linecap="round" stroke-width="4.500"><path d="M8 45l28-8" stroke="#6b4226"/><path d="M36 45L8 37" stroke="#8a5a34"/></g>',
  ovos: '<path d="M6 34h32l-4 13H10z" fill="#c08a4a"/><path d="M8 38h28M9.500 42.500h25" stroke="#97672f" stroke-width="1.300"/><ellipse cx="14" cy="30" rx="5.500" ry="7.500" fill="#6cb5e8"/><path d="M9 30q5-3 10 0" stroke="#fff" stroke-width="1.500" fill="none"/><ellipse cx="30" cy="30" rx="5.500" ry="7.500" fill="#f2a7b5"/><path d="M25 31l2.500-2 2.500 2 2.500-2 2.500 2" stroke="#fff" stroke-width="1.400" fill="none"/><ellipse cx="22" cy="27" rx="6" ry="8.500" fill="#f2c737"/><circle cx="20" cy="25" r="1.200" fill="#e2557f"/><circle cx="24" cy="28" r="1.200" fill="#e2557f"/><path d="M6 34h32v2H6z" fill="#a87538"/>',
  bolo: '<rect x="6" y="32" width="32" height="15" rx="2.500" fill="#f2a7b5"/><path d="M6 37q4 4 8 0t8 0 8 0 8 0v-3a2.500 2.500 0 0 0-2.500-2.500h-27A2.500 2.500 0 0 0 6 34z" fill="#f6f2ea"/><rect x="12" y="22" width="20" height="10" rx="2" fill="#b79be8"/><path d="M17 22v-7M22 22v-8M27 22v-7" stroke="#f6f2ea" stroke-width="2"/><g class="flame"><path d="M17 8q3 4 0 6-3-2 0-6zM22 7q3 4 0 6-3-2 0-6zM27 8q3 4 0 6-3-2 0-6z" fill="#f2a33c"/></g>',
  champanhe: '<path d="M14 16h6v8c4 3 5 7 5 12v10a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V36c0-5 1-9 5-12z" fill="#2f6b45"/><rect x="10" y="33" width="14" height="8" fill="#f2c14e"/><path d="M14 12h6v5h-6z" fill="#f2c14e"/><g class="twk"><circle cx="17" cy="7" r="1.500" fill="#ffe08a"/><circle cx="12" cy="4" r="1" fill="#ffe08a"/><circle cx="23" cy="3" r="1.200" fill="#ffe08a"/></g><path d="M30 27h8c0 6-1 9-4 10-3-1-4-4-4-10z" fill="rgba(255,224,138,.75)"/><path d="M34 37v9M30.500 47.500h7" stroke="#e9e4d8" stroke-width="1.400"/>',
  tambor: '<path d="M6 24h32v18c-6 5-26 5-32 0z" fill="#2fa8a0"/><path d="M6 27l8 17 8-17 8 17 8-17" stroke="#f2c14e" stroke-width="1.700" fill="none"/><ellipse cx="22" cy="24" rx="16" ry="5" fill="#f3eee6" stroke="#f2c14e" stroke-width="1.700"/><path d="M9 14l11 9M36 12L25 22" stroke="#b98445" stroke-width="2.200" stroke-linecap="round"/>',
  bandeira: '<path d="M8 4v44" stroke="#c9ccd0" stroke-width="2.200" stroke-linecap="round"/><g class="wave"><rect x="9" y="6" width="30" height="21" rx="1" fill="#2f9e57"/><path d="M24 8.500l12 8-12 8-12-8z" fill="#f2c737"/><circle cx="24" cy="16.500" r="4.600" fill="#2f5fa8"/><path d="M19.800 15.500q4.500-1 8.400 2" stroke="#fff" stroke-width="1" fill="none"/></g>',
  vaso: `<path d="M13 35h18l-2.500 13h-13z" fill="#b8663c"/><rect x="11" y="32" width="22" height="4.500" rx="1.500" fill="#cf7a4b"/><path d="M22 32V18M22 30c-5-3-8-7-9-12M22 30c5-3 8-7 9-12" stroke="#5f9e58" stroke-width="1.900" fill="none"/>${flower(22, 13, 3.600, '#f07f93')}${flower(12, 17, 3, '#b79be8')}${flower(32, 17, 3, '#f2c14e')}`,
  balao: '<path d="M16 27q4 10 6 20M30 22q-5 12-8 25" stroke="#c9ccd0" stroke-width="1" fill="none"/><g class="sway"><ellipse cx="15" cy="16" rx="8" ry="10" fill="#e2557f"/><path d="M11 12q1-3 4-4" stroke="#fff" stroke-width="1.500" opacity=".6" fill="none" stroke-linecap="round"/><ellipse cx="31" cy="12" rx="8" ry="10" fill="#5fa8e6"/><path d="M27 8q1-3 4-4" stroke="#fff" stroke-width="1.500" opacity=".6" fill="none" stroke-linecap="round"/></g>',
  terminal: '<rect x="4" y="12" width="36" height="26" rx="3" fill="#59636d"/><rect x="6.500" y="14.500" width="31" height="20" rx="1.500" fill="#10151a"/><path d="M10 19.500l3 2.500-3 2.500M15.500 25h6" stroke="#8ee3c8" stroke-width="1.500" fill="none"/><path class="twk" d="M10 30h14" stroke="#8ee3c8" stroke-width="1.500"/><path d="M18 38h8l1.500 7h-11z" fill="#4b545d"/><rect x="11" y="45" width="22" height="3" rx="1.500" fill="#6f7a84"/>',
  livros: '<rect x="5" y="41" width="32" height="7" rx="1.500" fill="#b8403c"/><rect x="8" y="34" width="28" height="7" rx="1.500" fill="#3d6aa3"/><rect x="6" y="27" width="26" height="7" rx="1.500" fill="#2f9e57"/><path d="M9 44.500h20M12 37.500h16M10 30.500h14" stroke="rgba(255,255,255,.55)" stroke-width="1.200"/><circle cx="20" cy="21" r="5.500" fill="#d8433f"/><path d="M20 15.500q1-3 3.500-3" stroke="#5f9e58" stroke-width="1.700" fill="none"/>',
  abobora: '<path d="M22 16q0-5 4-6" stroke="#5f9e58" stroke-width="2.800" fill="none" stroke-linecap="round"/><ellipse cx="22" cy="32" rx="18" ry="15" fill="#e07f2e"/><ellipse cx="22" cy="32" rx="9" ry="15" fill="#ee9440"/><g class="twk glow" fill="#ffe08a"><path d="M12 29l4-5 4 5zM24 29l4-5 4 5zM11 35q11 10 22 0l-3.500 1-2.500-2-2.500 3-2.500-2.500-2.500 2.500-2.500-3-2.500 2z"/></g>',
  sacola: '<path d="M6 20h32l-2 28H8z" fill="#22262b" stroke="#f2c14e" stroke-width="1.300"/><path d="M14 24v-7a8 8 0 0 1 16 0v7" fill="none" stroke="#f2c14e" stroke-width="2"/><text x="22" y="41" text-anchor="middle" font-size="15" font-weight="800" fill="#f2c14e">%</text>',
  vela: '<rect x="17" y="24" width="10" height="23" rx="2" fill="#f3eee6"/><path d="M17 28q2 3 0 7" stroke="#d9d0bf" stroke-width="1.500" fill="none"/><g class="flame"><path d="M22 8q6 8 0 13-6-5 0-13z" fill="#f2a33c"/><path d="M22 13q3 4 0 7-3-3 0-7z" fill="#ffe08a"/></g><ellipse cx="22" cy="47" rx="11" ry="1.800" fill="#8c959e"/>',
  praia: '<ellipse cx="22" cy="46" rx="20" ry="3" fill="#ecd08a"/><path d="M24 14l-3 32" stroke="#e9e4d8" stroke-width="2"/><path d="M4 20C8 6 18 2 26 4s15 10 15 22c-5-3-8-3-11-1-4-4-9-5-13-2-4-4-8-5-13-3z" fill="#e25b4c"/><path d="M17 23C18 13 21 7 26 4c4 6 5 13 4 21-4-4-9-5-13-2z" fill="#f6f2ea"/><circle cx="36" cy="41" r="4.500" fill="#f2c737"/><path d="M33 38.500q3 3 6 0" stroke="#e25b4c" stroke-width="1.300" fill="none"/>',
};

// Enfeites do varal (um desenho 12×16 por item, pendurado em y=0).
const flag = (c) => `<path d="M1 0h10v13l-5-4-5 4z" fill="${c}"/>`;
const bulb = (c) => `<rect x="4.300" y="0" width="3.400" height="3" rx=".8" fill="#59636d"/><path class="lit" d="M6 2.500c3 1.500 3.600 4.500 2.600 7C8 11.500 6 13 6 13s-2-1.500-2.600-3.500c-1-2.500-.4-5.500 2.600-7z" fill="${c}"/>`;
const FEST = ['#e2557f', '#f2c14e', '#5fa8e6', '#5bb974', '#b079e0'];
export const GARLANDS = {
  luzes: FEST.map(bulb), bandeirinhas: ['#e25b4c', '#f2c737', '#4f9be0', '#5bb974', '#ef8a3c', '#b079e0'].map(flag), brasil: ['#2f9e57', '#f2c737', '#2f5fa8'].map(flag),
  serpentina: FEST.map((c) => `<path d="M6 0q5 2.500 0 5t0 5 0 5" fill="none" stroke="${c}" stroke-width="1.800" stroke-linecap="round"/>`),
  coracoes: ['#ff6f86', '#f6f2ea', '#e2557f'].map((c) => `<path d="M6 0v3" stroke="#8c959e" stroke-width=".8"/>${heart(6, 3, .95, c)}`),
  flores: ['#f07f93', '#f6f2ea', '#b79be8', '#f2c14e'].map((c) => flower(6, 5, 2.500, c)),
  ovos: ['#6cb5e8', '#f2a7b5', '#f2c737', '#8fd3a6'].map((c) => `<path d="M6 0v2" stroke="#8c959e" stroke-width=".8"/><ellipse cx="6" cy="8" rx="4.300" ry="6" fill="${c}"/><path d="M2 8q4-2.500 8 0" stroke="#fff" stroke-width="1.200" fill="none"/>`),
  baloes: FEST.map((c) => `<ellipse cx="6" cy="6" rx="4.600" ry="6" fill="${c}"/><path d="M6 12l-1.500 2h3z" fill="${c}"/>`),
  estrelas: ['#ffd76a', '#f6f2ea'].map((c) => `<path d="M6 0v3" stroke="#8c959e" stroke-width=".8"/><g class="lit">${star(6, 7.500, .95, c)}</g>`),
  codigo: ['0', '1'].map((c) => `<text class="lit" x="6" y="11" text-anchor="middle" font-size="12" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#8ee3c8">${c}</text>`),
  aboboras: ['<ellipse cx="6" cy="7" rx="5" ry="4.400" fill="#e07f2e"/><path d="M6 3V1" stroke="#5f9e58" stroke-width="1.400"/><path class="lit" d="M3.500 6.500l1-1.200 1 1.200zM6.500 6.500l1-1.200 1 1.200zM3.500 8.500q2.500 2 5 0z" fill="#ffe08a"/>', '<path d="M6 5c-1-2-2-2-2-2v1.500C2 3 0 4 0 7c2-1 3-.5 3.500 1C5 7 6 9 6 10c0-1 1-3 2.500-2 .5-1.500 1.500-2 3.500-1 0-3-2-4-4-2.500V3s-1 0-2 2z" fill="#7a5bd0"/>'],
  etiquetas: ['#f2c14e', '#e25b4c'].map((c) => `<path d="M6 0v2M2 4l4-2.500L10 4v10H2z" fill="${c}" stroke="${c}"/><text x="6" y="11.500" text-anchor="middle" font-size="7" font-weight="800" fill="#1d2125">%</text>`),
  cafe: ['<path d="M1.500 3h7v5A3 3 0 0 1 5.500 11h-1a3 3 0 0 1-3-3z" fill="#f3eee6"/><path d="M8.500 4.500h1a1.700 1.700 0 0 1 0 3.400h-1" stroke="#f3eee6" stroke-width="1.200" fill="none"/>', '<ellipse cx="6" cy="6.500" rx="3.600" ry="5" fill="#7a4a28" transform="rotate(18 6 6.500)"/><path d="M7.200 2.500q-3 4-1.400 8.200" stroke="#d9a86a" stroke-width="1" fill="none"/>'],
};

// Partículas dos efeitos.
const bit = (c) => `<rect x="2" y="3" width="6" height="4" rx="1" fill="${c}"/>`;
export const BITS = {
  neve: ['<circle cx="5" cy="5" r="2.600" fill="#f4f7fb"/>', '<path d="M5 1v8M1.500 3l7 4M8.500 3l-7 4" stroke="#dfeaf5" stroke-width="1.200" stroke-linecap="round"/>'],
  confete: FEST.map(bit), confeteBr: ['#2f9e57', '#f2c737', '#2f5fa8'].map(bit),
  coracoes: ['#ff6f86', '#e2557f', '#ffb3bf'].map((c) => heart(5, 1, .8, c)),
  petalas: ['#f29bb0', '#f6d5dc', '#b79be8'].map((c) => `<path d="M5 1c4 2 4 6 0 8-4-2-4-6 0-8z" fill="${c}"/>`),
  ovinhos: ['#6cb5e8', '#f2a7b5', '#f2c737'].map((c) => `<ellipse cx="5" cy="5" rx="3" ry="4" fill="${c}"/>`),
  codigo: ['0', '1'].map((c) => `<text x="5" y="9" text-anchor="middle" font-size="10" font-weight="700" font-family="ui-monospace, Consolas, monospace" fill="#8ee3c8">${c}</text>`),
  morcegos: [GARLANDS.aboboras[1]],
  faiscas: ['#f2a33c', '#ffd76a', '#ee8434'].map((c) => `<circle cx="5" cy="5" r="1.500" fill="${c}"/>`),
  brilho: ['#ffd76a', '#fff3cf'].map((c) => `<path d="M5 0l1.200 3.800L10 5 6.200 6.200 5 10 3.800 6.200 0 5l3.800-1.200z" fill="${c}"/>`),
  notas: ['#8ee3c8', '#ffd76a', '#ff9fb0'].map((c) => `<path d="M3.500 8V2l5-1v6" stroke="${c}" stroke-width="1.200" fill="none"/><ellipse cx="2.300" cy="8" rx="1.700" ry="1.300" fill="${c}"/><ellipse cx="7.300" cy="7" rx="1.700" ry="1.300" fill="${c}"/>`),
  fogos: FEST.map((c) => `<circle cx="5" cy="5" r="1.700" fill="${c}"/>`),
  fumaca: ['<circle cx="5" cy="5" r="3" fill="rgba(200,206,212,.55)"/>'],
};
