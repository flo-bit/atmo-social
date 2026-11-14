// Appearance regression test against a running app; no account needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';

test('light, dim and black themes persist and follow the system preference', async () => {
	const browser = await chromium.launch();
	const page = await browser.newPage({ colorScheme: 'dark' });
	const errors = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	const choose = async (group, name) => {
		await page
			.getByRole('group', { name: group, exact: true })
			.getByRole('radio', { name, exact: true })
			.click();
		await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
	};
	try {
		await page.goto(`${base}/settings/appearance`);
		await page.getByRole('heading', { name: 'Appearance', exact: true }).waitFor();
		assert.equal(await background(), 'rgb(0, 0, 0)');
		await choose('Dark theme', 'Dim');
		const dim = await background();
		assert.notEqual(dim, 'rgb(0, 0, 0)');
		await page.reload();
		await page.getByRole('heading', { name: 'Appearance', exact: true }).waitFor();
		assert.equal(await background(), dim);
		await choose('Dark theme', 'Dark');
		assert.equal(await background(), 'rgb(0, 0, 0)');
		await page.emulateMedia({ colorScheme: 'light' });
		const light = await background();
		assert.notEqual(light, 'rgb(0, 0, 0)');
		await choose('Color mode', 'Dark');
		assert.equal(await background(), 'rgb(0, 0, 0)');
		await choose('Color mode', 'Light');
		assert.equal(await background(), light);
		await choose('Dark theme', 'Dim');
		assert.equal(await background(), light);
		await choose('Color mode', 'Dark');
		assert.equal(await background(), dim);
		await choose('Dark theme', 'Dark');
		await choose('Neutral color', 'slate');
		assert.equal(await background(), 'rgb(0, 0, 0)');
		await page.reload();
		await page.getByRole('heading', { name: 'Appearance', exact: true }).waitFor();
		assert.equal(await background(), 'rgb(0, 0, 0)');
		await page.screenshot({ path: '/tmp/atmo-appearance-dark.png', fullPage: true });
		await choose('Dark theme', 'Dim');
		await page.screenshot({ path: '/tmp/atmo-appearance-dim.png', fullPage: true });
		await choose('Color mode', 'Light');
		await page.screenshot({ path: '/tmp/atmo-appearance-light.png', fullPage: true });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
