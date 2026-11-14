// Signed-out smoke test against a running app and the live public network.
// Usage: node scripts/smoke.mjs [baseUrl]
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.argv[2] ?? process.env.BASE_URL ?? 'http://127.0.0.1:5173';

async function open(path, viewport = { width: 1200, height: 900 }) {
	const browser = await chromium.launch();
	const page = await browser.newPage({ viewport });
	const errors = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	await page.goto(base + path);
	return { browser, page, errors };
}

test('home shows the public feed and opens a thread', async () => {
	const { browser, page, errors } = await open('/');
	try {
		await page.waitForSelector('article');
		assert.ok((await page.locator('article').count()) > 3);
		// Scroll, open a post, go back: the list and scroll position are restored.
		await page.mouse.wheel(0, 1500);
		await page.waitForTimeout(500);
		const target = page.locator('article').nth(4);
		// Measure once the click target is in view; clicking would otherwise scroll first.
		await target.scrollIntoViewIfNeeded();
		const before = await page.evaluate(() => scrollY);
		assert.ok(before > 500);
		await target
			.locator('p')
			.first()
			.click({ position: { x: 5, y: 5 } });
		await page.waitForURL(/\/profile\/.+\/post\//);
		await page.getByRole('heading', { name: 'Post' }).waitFor();
		await page.goBack();
		await page.waitForURL(base + '/');
		await page.waitForSelector('article');
		await page.waitForTimeout(500);
		const after = await page.evaluate(() => scrollY);
		assert.ok(Math.abs(after - before) < 200, `scroll restored (${before} → ${after})`);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('actions that need an account open the sign-in dialog', async () => {
	const { browser, page, errors } = await open('/');
	try {
		await page.waitForSelector('article');
		await page.locator('article').first().getByRole('button', { name: /^Like/ }).click();
		await page.getByRole('dialog').getByText('Atmosphere account').first().waitFor();
		assert.equal(new URL(page.url()).pathname, '/');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('post menu, profile tabs and follower list work', async () => {
	const { browser, page, errors } = await open('/profile/bsky.app');
	try {
		await page.getByRole('heading', { name: 'Bluesky', level: 1 }).last().waitFor();
		await page.waitForSelector('article');
		await page.locator('article').first().getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Copy link' }).waitFor();
		await page.keyboard.press('Escape');
		await page.getByRole('tab', { name: 'Media' }).click();
		await page.waitForSelector('article');
		await page
			.getByRole('link', { name: /followers/ })
			.first()
			.click();
		await page.waitForURL(/\/followers$/);
		await page.getByRole('button', { name: 'Follow' }).first().waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('images open in the lightbox', async () => {
	const { browser, page, errors } = await open('/profile/bsky.app');
	try {
		await page.getByRole('tab', { name: 'Media' }).click();
		const image = page.getByRole('button', { name: /^View image/ }).first();
		await image.waitFor();
		await image.click();
		await page.getByRole('dialog').waitFor();
		assert.match(page.url(), /\/profile\/bsky\.app$/);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('search finds accounts and feeds when signed out', async () => {
	const { browser, page, errors } = await open('/search');
	try {
		await page.getByRole('searchbox', { name: 'Search' }).fill('bsky.app');
		await page.keyboard.press('Enter');
		await page.waitForURL(/q=bsky\.app/);
		await page
			.getByRole('link', { name: /@bsky\.app/ })
			.first()
			.waitFor();
		await page.getByRole('tab', { name: 'Feeds' }).click();
		await page.getByRole('tab', { name: 'Top' }).click();
		await page.getByText('Sign in to search posts').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('small screens use the bottom bar', async () => {
	const { browser, page, errors } = await open('/', { width: 390, height: 800 });
	try {
		await page.waitForSelector('article');
		await page.getByRole('button', { name: 'Sign in' }).waitFor();
		await page.getByRole('link', { name: 'Settings' }).click();
		await page.waitForURL(/\/settings$/);
		await page.getByRole('link', { name: /Appearance/ }).click();
		await page
			.getByRole('group', { name: 'Color mode', exact: true })
			.getByRole('radio', { name: 'Dark', exact: true })
			.click();
		assert.ok(await page.evaluate(() => document.documentElement.classList.contains('dark')));
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		assert.equal(overflow, 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
