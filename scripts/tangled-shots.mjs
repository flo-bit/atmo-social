// Screenshots of Tangled in the app: a thread whose posts link to each kind of Tangled card,
// signed out and signed in; a profile's Tangled tabs; Settings → Apps. Desktop and phone, light
// and dark: `node scripts/tangled-shots.mjs <directory> [profile]`, against pnpm dev (BASE_URL
// overrides :5173; SIZES=desktop or phone takes only those).
//
// Tangled and the public Bluesky API are read live, so the cards show real repositories,
// issues, commits, files and snippets. Only the thread is made up, by fixture accounts, and the
// signed-in account is a fixture login whose server is pretend: a star goes nowhere.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const [dir = 'shots', actor = 'flo-bit.dev'] = process.argv.slice(2);

const sizes = (process.env.SIZES ?? 'desktop,phone').split(',');
mkdirSync(dir, { recursive: true });

const date = '2026-12-10T12:00:00.000Z';
const poster = { did: 'did:plc:tangledposter', handle: 'poster.test', displayName: 'Poster' };
const alice = { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' };
const fixtures = [poster, alice];
const links = [
	['The Tangled monorepo', 'https://tangled.org/tangled.org/core'],
	['An issue', 'https://tangled.org/tangled.org/core/issues/4929'],
	['A pull request', 'https://tangled.org/tangled.org/core/pulls/4937'],
	['A commit', 'https://tangled.org/tangled.org/core/commit/c974f84'],
	['Some lines of a file', 'https://tangled.org/tangled.org/core/blob/master/flake.nix#L10-34'],
	['A snippet', 'https://tangled.org/strings/oppi.li/3lvy2qbitmw22']
];
const rootUri = `at://${poster.did}/app.bsky.feed.post/tangled`;
const postView = ([text, link], index) => {
	const uri = index ? `at://${poster.did}/app.bsky.feed.post/tangled${index}` : rootUri;
	return {
		$type: 'app.bsky.feed.defs#postView',
		uri,
		cid: 'bafyreidummy',
		author: { ...poster, labels: [], viewer: {} },
		record: {
			$type: 'app.bsky.feed.post',
			text,
			createdAt: date,
			...(index
				? {
						reply: {
							root: { uri: rootUri, cid: 'bafyreidummy' },
							parent: { uri: rootUri, cid: 'bafyreidummy' }
						}
					}
				: {})
		},
		embed: {
			$type: 'app.bsky.embed.external#view',
			external: { uri: link, title: link.replace('https://', ''), description: '' }
		},
		likeCount: 0,
		replyCount: index ? 0 : links.length - 1,
		repostCount: 0,
		quoteCount: 0,
		labels: [],
		viewer: {},
		indexedAt: date
	};
};
const node = (post, replies = []) => ({
	$type: 'app.bsky.feed.defs#threadViewPost',
	post,
	replies
});
const thread = node(
	postView(links[0], 0),
	links.slice(1).map((link, index) => node(postView(link, index + 1)))
);

async function login() {
	const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
		'sign',
		'verify'
	]);
	return {
		value: {
			dpopKey: { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), alg: 'ES256' },
			info: {
				sub: alice.did,
				aud: 'https://alice.pds.fixture.invalid',
				server: {
					issuer: 'https://as.fixture.invalid',
					authorization_endpoint: 'https://as.fixture.invalid/authorize',
					pushed_authorization_request_endpoint: 'https://as.fixture.invalid/par',
					revocation_endpoint: 'https://as.fixture.invalid/revoke',
					token_endpoint: 'https://as.fixture.invalid/token'
				}
			},
			token: {
				scope: 'atproto transition:generic transition:chat.bsky',
				type: 'DPoP',
				access: 'TEST-ONLY-access-alice',
				refresh: 'TEST-ONLY-refresh-alice',
				expires_at: Date.now() + 3600_000
			}
		},
		expiresAt: null,
		revision: 1
	};
}

async function open(browser, { mobile = false, scheme = 'light', signedIn = false } = {}) {
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
		deviceScaleFactor: 2,
		hasTouch: mobile,
		isMobile: mobile,
		colorScheme: scheme,
		serviceWorkers: 'block'
	});
	const written = [];
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	const fixture = (id) => fixtures.find((who) => who.did === id || who.handle === id);
	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.startsWith('/xrpc/') ? url.pathname.slice(6) : '';
		if (nsid === 'app.bsky.feed.getPostThread') return json(route, { thread });
		if (nsid === 'app.bsky.unspecced.getPostThreadV2') return json(route, { thread: [] });
		const asked = url.searchParams.get('actor') ?? url.searchParams.get('handle');
		if (asked && fixture(asked)) {
			const who = fixture(asked);
			if (nsid === 'com.atproto.identity.resolveHandle') return json(route, { did: who.did });
			if (nsid === 'app.bsky.actor.getProfile')
				return json(route, { ...who, labels: [], viewer: {} });
		}
		if (url.hostname === 'plc.directory' && fixture(decodeURIComponent(url.pathname.slice(1))))
			return json(route, {
				service: [{ id: '#atproto_pds', serviceEndpoint: 'https://alice.pds.fixture.invalid' }]
			});
		if (!url.hostname.endsWith('.invalid')) return route.continue();
		// The fixture account's pretend server: writes are kept here, reads go to the public API.
		if (nsid === 'com.atproto.repo.createRecord' || nsid === 'com.atproto.repo.deleteRecord') {
			const body = request.postDataJSON();
			written.push({ nsid, ...body });
			return json(route, {
				uri: `at://${alice.did}/${body.collection}/3kfixture${written.length}`,
				cid: 'bafyreidummy'
			});
		}
		if (nsid === 'app.bsky.actor.getPreferences') return json(route, { preferences: [] });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		if (nsid === 'chat.bsky.convo.listConvos') return json(route, { convos: [] });
		if (nsid === 'chat.bsky.convo.getLog') return json(route, { logs: [], cursor: '1' });
		if (request.method() === 'GET' && /^(app\.bsky|com\.atproto)\./.test(nsid)) {
			const response = await fetch(`https://public.api.bsky.app${url.pathname}${url.search}`);
			return route.fulfill({
				status: response.status,
				contentType: 'application/json',
				body: await response.text()
			});
		}
		return json(route, {});
	});
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	if (signedIn) {
		await page.goto(`${base}/favicon.svg`);
		const stored = await login();
		await page.evaluate((stored) => {
			localStorage.setItem('atcute-oauth:version', '2');
			localStorage.setItem('atcute-oauth:sessions:did:plc:alice', JSON.stringify(stored));
			localStorage.setItem('atproto-current-login', 'did:plc:alice');
		}, stored);
	}
	return { context, page, written, errors };
}

/** Waits until every Tangled link on the page has settled into a card or a link. */
async function settled(page, count) {
	const states = () =>
		page.evaluate(() =>
			[...document.querySelectorAll('[data-tangled-embed]')].map((frame) =>
				frame.getAttribute('data-tangled-embed')
			)
		);
	await page
		.waitForFunction(
			(count) => {
				const frames = [...document.querySelectorAll('[data-tangled-embed]')];
				const waiting = frames.find(
					(frame) => frame.getAttribute('data-tangled-embed') === 'pending'
				);
				// Cards are read as they come near the screen.
				waiting?.scrollIntoView({ block: 'center' });
				return frames.length >= count && !waiting;
			},
			count,
			{ timeout: 60_000 }
		)
		.catch(async (error) => {
			console.log('not settled:', await states());
			throw error;
		});
	await page.evaluate(() => scrollTo(0, 0));
	await page.waitForTimeout(1500);
}

/**
 * The whole page. On a phone the window is made as tall as the page first, so that the bottom
 * bar is at its foot rather than over the middle.
 */
async function fullShot(page, path, mobile) {
	if (!mobile) return page.screenshot({ path, fullPage: true });
	const height = await page.evaluate(() => document.documentElement.scrollHeight);
	await page.setViewportSize({ width: 390, height });
	await page.waitForTimeout(800);
	await page.screenshot({ path });
	await page.setViewportSize({ width: 390, height: 844 });
}

/** Chooses Tangled in the profile's app switcher, again if the page was not ready for it. */
async function openTangled(page) {
	const repos = page.getByRole('tab', { name: 'Repos' });
	for (let tries = 0; tries < 10 && !(await repos.isVisible()); tries++) {
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await repos.waitFor({ timeout: 2000 }).catch(() => {});
	}
}

/** A tab of the profile's Tangled section, from the app switcher down. */
async function tabShot(page, tab, path) {
	await page.getByRole('tab', { name: tab }).click();
	await page.waitForTimeout(500);
	await page
		.locator('main [role="status"]')
		.first()
		.waitFor({ state: 'detached', timeout: 60_000 })
		.catch(() => {});
	await page
		.locator('[aria-label="Apps"]')
		.first()
		.evaluate((node) => scrollTo(0, node.getBoundingClientRect().top + scrollY - 16));
	await page.waitForTimeout(3000);
	await page.screenshot({ path });
}

async function scrollThrough(page) {
	await page.evaluate(async () => {
		for (let y = 0; y < document.body.scrollHeight; y += 400) {
			scrollTo(0, y);
			await new Promise((resolve) => setTimeout(resolve, 150));
		}
		scrollTo(0, 0);
	});
}

const browser = await chromium.launch();
try {
	for (const size of sizes)
		for (const scheme of ['light', 'dark']) {
			const mobile = size === 'phone';
			const { context, page, errors } = await open(browser, { mobile, scheme });
			await page.goto(`${base}/profile/${poster.handle}/post/tangled`);
			await scrollThrough(page);
			await settled(page, links.length);
			await fullShot(page, join(dir, `post-${size}-${scheme}.png`), mobile);

			await page.goto(`${base}/profile/${actor}`);
			await openTangled(page);
			for (const tab of ['Repos', 'Activity', 'Snippets'])
				await tabShot(page, tab, join(dir, `profile-${tab.toLowerCase()}-${size}-${scheme}.png`));

			await page.goto(`${base}/settings/apps`);
			await page.getByText('Tangled').first().waitFor();
			await page.screenshot({ path: join(dir, `settings-apps-${size}-${scheme}.png`) });
			if (errors.length) console.log(size, scheme, errors);
			await context.close();
		}

	// Signed in with the fixture account: Star buttons, and one star given (to the pretend server).
	const { context, page, written, errors } = await open(browser, { signedIn: true });
	await page.goto(`${base}/profile/${poster.handle}/post/tangled`);
	await scrollThrough(page);
	await settled(page, links.length);
	const star = page.getByRole('button', { name: 'Star', pressed: false }).first();
	await star.waitFor();
	await page.screenshot({ path: join(dir, 'post-signed-in.png'), fullPage: true });
	await star.click();
	await page.getByRole('button', { name: 'Star', pressed: true }).first().waitFor();
	for (let tries = 0; tries < 100 && !written.length; tries++) await page.waitForTimeout(100);
	await page.screenshot({ path: join(dir, 'post-starred.png') });
	console.log('written to the pretend server:', JSON.stringify(written));
	await page.goto(`${base}/profile/${actor}`);
	await openTangled(page);
	await tabShot(page, 'Repos', join(dir, 'profile-repos-signed-in.png'));
	if (errors.length) console.log('signed in', errors);
	await context.close();
} finally {
	await browser.close();
}
