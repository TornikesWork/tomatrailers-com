// Puts the current app.js and style.css into demo.html as one file, so it opens without a server.
import { readFileSync, writeFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
writeFileSync(new URL('./demo-built.html', import.meta.url), read('./demo.html')
  .replace('<link rel="stylesheet" href="../../public/finance/style.css">', () => `<style>${read('../../public/finance/style.css')}</style>`)
  .replace('<script src="../../public/finance/app.js"></script>', () => `<script>${read('../../public/finance/app.js')}</script>`));
