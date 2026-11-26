// Gera build/icon.ico, build/icon.png e src/renderer/assets/icon.png a partir do desenho do robô.
// Uso: npm run icon   (roda dentro do Electron, sem dependências)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d2226"/><stop offset="1" stop-color="#121518"/></linearGradient></defs>
  <rect x="8" y="8" width="240" height="240" rx="56" fill="url(#g)"/>
  <rect x="8.5" y="8.5" width="239" height="239" rx="55.5" fill="none" stroke="#2d343b" stroke-width="3"/>
  <path d="M128 72V44" stroke="#d6a24a" stroke-width="12" stroke-linecap="round"/>
  <circle cx="128" cy="38" r="15" fill="#e7b965"/>
  <rect x="30" y="112" width="20" height="50" rx="9" fill="#b48733"/>
  <rect x="206" y="112" width="20" height="50" rx="9" fill="#b48733"/>
  <rect x="44" y="70" width="168" height="134" rx="52" fill="#d6a24a"/>
  <rect x="66" y="92" width="124" height="90" rx="32" fill="#13161a"/>
  <rect x="94" y="114" width="20" height="44" rx="10" fill="#8ee3c8"/>
  <rect x="142" y="114" width="20" height="44" rx="10" fill="#8ee3c8"/>
</svg>`;

function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4);
  const entries = []; const datas = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, buf } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0); e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2); e.writeUInt8(0, 3); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(offset, 12);
    offset += buf.length; entries.push(e); datas.push(buf);
  }
  return Buffer.concat([header, ...entries, ...datas]);
}

app.whenReady().then(async () => {
  const sizes = [256, 128, 64, 48, 32, 24, 16];
  const out = [];
  const win = new BrowserWindow({ width: 256, height: 256, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden"><img id="i" src="data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}" style="width:256px;height:256px;display:block"></body></html>`;
  const tmp = path.join(app.getPath('temp'), 'claudio-icon.html');
  fs.writeFileSync(tmp, html);
  await win.loadFile(tmp);
  for (const size of sizes) {
    await win.webContents.executeJavaScript(`document.getElementById('i').style.width='${size}px';document.getElementById('i').style.height='${size}px';`);
    await new Promise((r) => setTimeout(r, 300));
    let img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    if (img.getSize().width !== size) img = img.resize({ width: size, height: size, quality: 'best' });
    out.push({ size, buf: img.toPNG() });
  }
  win.destroy();
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src', 'renderer', 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), ico(out));
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), out[0].buf);
  fs.writeFileSync(path.join(root, 'src', 'renderer', 'assets', 'icon.png'), out[0].buf);
  console.log('ícones gerados:', sizes.join(', '));
  app.quit();
});
