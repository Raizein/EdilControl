/* eslint-disable @typescript-eslint/no-require-imports -- script CommonJS di sola manutenzione, usa Playwright installato a parte */
// Genera le icone PNG di public/brand/* dalle sorgenti SVG (vedi docs/marchio.md). Uso: node scripts/marchio/genera-icone.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const root = require('path').join(process.cwd(), 'public/brand');
const tmp = process.env.TMPDIR || '/tmp';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  async function render(svgFile, size, out, transparent) {
    const svg = fs.readFileSync(svgFile, 'utf8').replace(/ width="\d+" height="\d+"/, ` width="${size}" height="${size}"`);
    await p.setViewportSize({ width: size, height: size });
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await p.screenshot({ path: out, omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  }
  for (const k of ['attuale', 'generico']) {
    const d = `${root}/${k}`;
    await render(`${d}/_any.svg`, 192, `${d}/icon-192.png`, true);
    await render(`${d}/_any.svg`, 512, `${d}/icon-512.png`, true);
    await render(`${d}/_full.svg`, 512, `${d}/icon-512-maskable.png`, false);
    await render(`${d}/_full.svg`, 180, `${d}/apple-touch-icon.png`, false);
    if (k === 'generico') for (const s of [16, 32, 48]) await render(`${d}/_any.svg`, s, `${tmp}/fav-${s}.png`, true);
  }
  for (const k of ['attuale', 'generico']) for (const f of ['_any.svg', '_full.svg']) fs.unlinkSync(`${root}/${k}/${f}`);
  await b.close();
})();
