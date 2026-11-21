import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Cloud } from '@sketchyicons/svelte/icons/cloud';
import { chromium } from 'playwright';

// The static preview image shared by every page: the app's cloud, wordmark and font.
// No app server or live data needed.
const kitRequire = createRequire(import.meta.resolve('@atmo-dev/kit'));
const font = await readFile(
	kitRequire.resolve('@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2')
);

const paths = Cloud.map(
	([tag, attributes]) =>
		`<${tag} ${Object.entries(attributes)
			.map(
				([name, value]) =>
					`${name}="${String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`
			)
			.join(' ')} />`
).join('');
// Stroke widths are in the icon's 24-unit grid, so large clouds keep a pen-like line.
const cloud = (className, width) =>
	`<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const browser = await chromium.launch({
	executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
});
try {
	const page = await browser.newPage({
		viewport: { width: 1200, height: 630 },
		deviceScaleFactor: 1
	});
	await page.setContent(`<!doctype html>
<html lang="en">
<meta charset="utf-8" />
<title>atmo.social</title>
<style>
	@font-face {
		font-family: Figtree;
		src: url(data:font/woff2;base64,${font.toString('base64')}) format('woff2');
		font-weight: 300 900;
	}
	* { box-sizing: border-box; }
	body { margin: 0; overflow: hidden; background: #111113; color: #fafafa; font-family: Figtree, sans-serif; }
	svg { position: absolute; }
	.logo { position: absolute; left: 76px; top: 100px; display: flex; align-items: center; gap: 14px; }
	.mark { position: relative; width: 48px; height: 48px; border-radius: 11px; background: #155dfc; }
	.mark svg { inset: 8px; width: 32px; height: 32px; }
	.wordmark { font-size: 42px; font-weight: 600; letter-spacing: -1.05px; line-height: 1; }
	.wordmark span { color: #a1a1aa; }
	h1 { position: absolute; left: 76px; top: 255px; margin: 0; font-size: 70px; line-height: 1.06; font-weight: 600; letter-spacing: -1.75px; }
	.far { left: 668px; top: 60px; width: 200px; color: #52525c; }
	.near { left: 650px; top: 165px; width: 480px; color: #fafafa; }
	.accent { left: 960px; top: 55px; width: 170px; color: #51a2ff; transform: scaleX(-1); }
</style>
<div class="logo">
	<div class="mark">${cloud('', 2)}</div>
	<div class="wordmark">atmo<span>.social</span></div>
</div>
<h1>A social client for<br />the Atmosphere.</h1>
${cloud('far', 0.55)}
${cloud('near', 0.36)}
${cloud('accent', 0.75)}
</html>`);
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: new URL('../static/og.png', import.meta.url).pathname });
	console.log('Generated static/og.png (1200 × 630).');
} finally {
	await browser.close();
}
