// Copia o instalador gerado fora da Área de Trabalho (evita travas de sincronização/antivírus) para dist/.
const fs = require('fs');
const path = require('path');
const { version } = require('../package.json');
const name = `CLAUDIO-Setup-${version}.exe`;
const src = path.join(process.env.LOCALAPPDATA, 'claudio-build', name);
const dest = path.join(__dirname, '..', 'dist', name);
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.copyFileSync(src, dest);
console.log('instalador:', dest);
