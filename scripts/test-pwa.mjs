// Run against `pnpm preview --host 127.0.0.1` after `pnpm build`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:4173';

test('production PWA installs its shell, reopens visited screens offline, and keeps API data out of Cache Storage', async () => {
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(String(error)));
		await page.goto(`${base}/settings`);
		await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
		// Installed iOS apps need both hints to draw behind, rather than below, the status bar.
		assert.match(
			await page.locator('meta[name="viewport"]').getAttribute('content'),
			/viewport-fit=cover/
		);
		assert.equal(
			await page
				.locator('meta[name="apple-mobile-web-app-status-bar-style"]')
				.getAttribute('content'),
			'black-translucent'
		);
		await page.waitForFunction(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			return registration?.active?.state === 'activated';
		});
		await page.evaluate(async () => {
			await navigator.serviceWorker.ready;
			if (!navigator.serviceWorker.controller) {
				await new Promise((resolve) =>
					navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
				);
			}
		});

		const cdp = await context.newCDPSession(page);
		const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
		assert.deepEqual(installabilityErrors, []);
		await cdp.detach();
		const manifest = await page.evaluate(async () => {
			const href = document.querySelector('link[rel="manifest"]').href;
			return (await fetch(href)).json();
		});
		assert.equal(manifest.display, 'standalone');
		assert.equal(manifest.name, 'atmo.social');

		// Navigation query strings must never be persisted (OAuth returns can contain secrets).
		await page.goto(`${base}/settings?pwa-cache-test=private-value`);
		await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
		const cached = await page.evaluate(async () => {
			const names = (await caches.keys()).filter((name) => name.startsWith('atmo-social-shell-'));
			return (
				await Promise.all(
					names.map(async (name) =>
						(await (await caches.open(name)).keys()).map((request) => request.url)
					)
				)
			).flat();
		});
		assert.ok(cached.length > 10);
		assert.ok(cached.some((url) => url === `${base}/`));
		assert.ok(cached.every((url) => new URL(url).origin === base && !new URL(url).search));
		assert.ok(cached.every((url) => !/oauth|xrpc|_headers/.test(url)));
		// Code is stored as it is used, not all up front: the map behind event pages is not here.
		assert.ok(cached.every((url) => !url.includes('maplibre')));

		// A screen is available offline once it has been opened.
		const darkMode = page
			.getByRole('group', { name: 'Color mode', exact: true })
			.getByRole('radio', { name: 'Dark', exact: true });
		await page.goto(`${base}/settings/appearance`);
		await darkMode.waitFor();
		await page.waitForLoadState('networkidle');

		await context.setOffline(true);
		await page.goto(`${base}/settings/appearance`);
		await darkMode.click();
		assert.ok(await page.evaluate(() => document.documentElement.classList.contains('dark')));
		await page.getByText('You’re offline. Connect to load updates or post.').waitFor();
		await page.reload();
		await darkMode.waitFor();
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
		await page.screenshot({ path: '/tmp/atmo-social-pwa-mobile.png' });
		await context.setOffline(false);
		await page.waitForFunction(() => !document.body.textContent.includes('You’re offline.'));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
