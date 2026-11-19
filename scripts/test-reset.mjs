// Browser reset tests against pnpm dev; public reads are mocked, no real credentials.
// LIVE=1 also resets the live editor: use only with a disposable checkout.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const live = process.env.LIVE === '1';

async function setup(mobile = false) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		serviceWorkers: 'block'
	});
	const page = await context.newPage();
	const errors = [];
	const writes = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.route(/^https:\/\//, (route) => {
		if (route.request().method() !== 'GET') writes.push(route.request().url());
		const nsid = new URL(route.request().url()).pathname.split('/').at(-1);
		const bodies = {
			'app.bsky.feed.getFeed': { feed: [] },
			'app.bsky.labeler.getServices': { views: [] },
			'app.bsky.unspecced.getTrends': { trends: [] }
		};
		return route.fulfill({ json: bodies[nsid] ?? {} });
	});
	await page.goto(`${base}/settings`);
	await page.getByRole('button', { name: 'Reset', exact: true }).waitFor();
	if (live) await page.waitForFunction(() => Boolean(window.atmoLive));
	return { browser, page, errors, writes };
}

async function seed(page) {
	await page.evaluate(async () => {
		for (const key of ['local-feeds', 'local-sites', 'settings', 'theme', 'device', 'home-tab'])
			localStorage.setItem(`atmo-social:${key}`, 'test customization');
		localStorage.setItem('oauth:fixture', 'keep sign-in');
		localStorage.setItem('unrelated', 'keep');
		sessionStorage.setItem('atmo-live:panel', JSON.stringify({ draft: 'old prompt' }));
		sessionStorage.setItem('atmo-social:fixture', 'old session data');
		sessionStorage.setItem('unrelated', 'keep');
		const resource = performance
			.getEntriesByType('resource')
			.find((r) => new URL(r.name).pathname === '/src/lib/device.ts');
		const { openDeviceDatabase } = await import(resource.name);
		for (const [name, store] of [
			['atmo-social-cache', 'kv'],
			['atmo-social-drafts', 'media'],
			['atmo-social-repo', 'archives']
		]) {
			const db = await openDeviceDatabase(name, (db) => db.createObjectStore(store));
			await new Promise((resolve, reject) => {
				const tx = db.transaction(store, 'readwrite');
				const s = tx.objectStore(store);
				if (s.keyPath) s.put({ did: 'did:plc:fixture', bytes: new Uint8Array([1, 2]) });
				else s.put('test data', 'fixture');
				tx.oncomplete = resolve;
				tx.onerror = () => reject(tx.error);
			});
		}
		await new Promise((resolve) => {
			const req = indexedDB.open('oauth-fixture', 1);
			req.onupgradeneeded = () => req.result.createObjectStore('credentials');
			req.onsuccess = () => (req.result.close(), resolve());
		});
		await (await caches.open('atmo-social-shell-fixture')).put('/fixture', new Response('cache'));
		await (await caches.open('unrelated')).put('/fixture', new Response('keep'));
	});
}

for (const mobile of [false, true]) {
	test(`Settings reset clears only app data (${mobile ? 'mobile' : 'desktop'})`, async () => {
		const { browser, page, errors, writes } = await setup(mobile);
		try {
			await seed(page);
			await page.getByRole('button', { name: 'Reset', exact: true }).click();
			const dialog = page.getByRole('dialog');
			await dialog.waitFor();
			await page.screenshot({ path: `/tmp/atmo-reset-${mobile ? 'mobile' : 'desktop'}.png` });
			assert.equal(
				await dialog
					.getByRole('button', { name: 'Cancel' })
					.evaluate((e) => e === document.activeElement),
				true
			);
			if (live) await dialog.getByText(/saved and unsaved live edits/).waitFor();
			await dialog.getByRole('button', { name: 'Cancel' }).click();
			assert.equal(
				await page.evaluate(() => localStorage.getItem('atmo-social:local-feeds')),
				'test customization'
			);
			await page.getByRole('button', { name: 'Reset', exact: true }).click();
			await dialog.getByRole('button', { name: 'Reset app', exact: true }).click();
			await page.waitForURL(`${base}/`);
			await page.locator('main').waitFor();
			const remaining = await page.evaluate(async () => ({
				local: { ...localStorage },
				session: { ...sessionStorage },
				dbs: (await indexedDB.databases()).map((db) => db.name),
				caches: await caches.keys()
			}));
			assert.equal(remaining.local['oauth:fixture'], 'keep sign-in');
			assert.equal(remaining.local.unrelated, 'keep');
			assert.equal(remaining.session.unrelated, 'keep');
			assert.equal(
				Object.keys(remaining.local).some((key) => key.startsWith('atmo-social:')),
				false,
				JSON.stringify(remaining.local)
			);
			assert.equal(
				Object.keys(remaining.session).some((key) => key.startsWith('atmo-social:')),
				false
			);
			assert.notEqual(JSON.parse(remaining.session['atmo-live:panel'] ?? '{}').draft, 'old prompt');
			assert.equal(remaining.dbs.includes('atmo-social-drafts'), false);
			assert.equal(remaining.dbs.includes('atmo-social-repo'), false);
			assert.equal(remaining.dbs.includes('oauth-fixture'), true);
			assert.deepEqual(remaining.caches, ['unrelated']);
			assert.deepEqual(writes, []);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});
}

test('reset preserves the login marker and releases connections held by another tab', async () => {
	const { browser, page } = await setup();
	try {
		await seed(page);
		const other = await page.context().newPage();
		await other.goto(`${base}/settings`);
		await other.getByRole('button', { name: 'Reset', exact: true }).waitFor();
		await other.evaluate(async () => {
			const resource = performance
				.getEntriesByType('resource')
				.find((r) => new URL(r.name).pathname === '/src/lib/device.ts');
			const { openDeviceDatabase } = await import(resource.name);
			await openDeviceDatabase('atmo-social-repo', () => {});
		});
		const result = await page.evaluate(async () => {
			// Test the real login keys. The other tab follows the active account, and would
			// remove a login that has no stored session behind it.
			const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
				'sign',
				'verify'
			]);
			localStorage.setItem(
				'atcute-oauth:sessions:did:plc:fixture',
				JSON.stringify({
					value: {
						dpopKey: { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), alg: 'ES256' },
						info: { sub: 'did:plc:fixture', aud: 'https://pds.fixture.invalid', server: {} },
						token: {
							scope: 'atproto',
							type: 'DPoP',
							access: 'TEST-ONLY',
							refresh: 'TEST-ONLY',
							expires_at: Date.now() + 3600_000
						}
					},
					expiresAt: null,
					revision: 1
				})
			);
			localStorage.setItem('atproto-current-login', 'did:plc:fixture');
			const resource = performance
				.getEntriesByType('resource')
				.find((r) => new URL(r.name).pathname === '/src/lib/device.ts');
			const { clearDeviceData, openDeviceDatabase } = await import(resource.name);
			await clearDeviceData();
			let lateWriteBlocked = false;
			try {
				await openDeviceDatabase('atmo-social-repo', () => {});
			} catch {
				lateWriteBlocked = true;
			}
			return {
				login: localStorage.getItem('atproto-current-login'),
				session: localStorage.getItem('atcute-oauth:sessions:did:plc:fixture') !== null,
				lateWriteBlocked,
				databases: (await indexedDB.databases()).map((db) => db.name)
			};
		});
		assert.equal(result.login, 'did:plc:fixture');
		assert.equal(result.session, true);
		assert.equal(result.lateWriteBlocked, true);
		assert.equal(result.databases.includes('atmo-social-repo'), false);
	} finally {
		await browser.close();
	}
});

test('a failed reset stays in the dialog and can be retried', async () => {
	const { browser, page } = await setup();
	try {
		await page.evaluate(() => {
			window.atmoLive = {
				reset: async () => {
					throw new Error('Reset service is unavailable');
				}
			};
		});
		await page.getByRole('button', { name: 'Reset', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('button', { name: 'Reset app', exact: true }).click();
		await dialog.getByRole('alert').getByText('Reset service is unavailable').waitFor();
		assert.equal(new URL(page.url()).pathname, '/settings');
		assert.equal(
			await dialog.getByRole('button', { name: 'Reset app', exact: true }).isEnabled(),
			true
		);
	} finally {
		await browser.close();
	}
});
