// Account switching in a real browser against pnpm dev, across two tabs. The OAuth library
// and its browser storage are real; the stored logins are fixtures and every network
// request is mocked. No real account, credentials or remote writes are used.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const alice = { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' };
const bob = { did: 'did:plc:bob', handle: 'bob.test', displayName: 'Bob' };
const people = [alice, bob];
const date = '2026-11-18T12:00:00.000Z';

/** A stored login in the OAuth library's own format, with a throwaway signing key. */
async function login(person) {
	const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
		'sign',
		'verify'
	]);
	const dpopKey = { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), alg: 'ES256' };
	const name = person.handle.split('.')[0];
	return {
		value: {
			dpopKey,
			info: {
				sub: person.did,
				aud: `https://${name}.pds.fixture.invalid`,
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
				access: `TEST-ONLY-access-${name}`,
				refresh: `TEST-ONLY-refresh-${name}`,
				expires_at: Date.now() + 3600_000
			}
		},
		expiresAt: null,
		revision: 1
	};
}

/** The one post each account has saved, written by the other. */
const savedPost = (person) => {
	const author = people.find((other) => other !== person);
	return {
		$type: 'app.bsky.feed.defs#postView',
		uri: `at://${author.did}/app.bsky.feed.post/saved-by-${person.handle.split('.')[0]}`,
		cid: 'bafyreidummy',
		author,
		record: {
			$type: 'app.bsky.feed.post',
			text: `Saved by ${person.displayName}`,
			createdAt: date
		},
		indexedAt: date
	};
};

async function open() {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: { width: 1200, height: 900 },
		colorScheme: 'dark',
		serviceWorkers: 'block'
	});
	const errors = [];
	const state = { revoked: [], wrongAccount: [] };
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.split('/').at(-1);
		if (url.hostname === 'as.fixture.invalid') {
			if (nsid === 'revoke') state.revoked.push(request.postData() ?? '');
			return json(route, {});
		}
		// Each account has its own server; a request must carry that account's token.
		const owner = people.find((p) => url.hostname.startsWith(`${p.handle.split('.')[0]}.pds.`));
		if (!owner) {
			if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
			if (nsid === 'app.bsky.feed.getFeed') return json(route, { feed: [] });
			return json(route, {});
		}
		const token = (await request.headerValue('authorization')) ?? '';
		if (token !== `DPoP TEST-ONLY-access-${owner.handle.split('.')[0]}`)
			state.wrongAccount.push(`${nsid} on ${url.hostname} with ${token}`);
		if (nsid === 'app.bsky.feed.getTimeline')
			return json(route, {
				feed: [
					{
						post: {
							$type: 'app.bsky.feed.defs#postView',
							uri: `at://${owner.did}/app.bsky.feed.post/one`,
							cid: 'bafyreidummy',
							author: owner,
							record: {
								$type: 'app.bsky.feed.post',
								text: `Timeline of ${owner.displayName}`,
								createdAt: date
							},
							indexedAt: date
						}
					}
				]
			});
		// The profile, where the saved posts are, lists the account's own posts and likes too.
		if (nsid === 'app.bsky.feed.getAuthorFeed' || nsid === 'app.bsky.feed.getActorLikes')
			return json(route, { feed: [] });
		if (nsid === 'app.bsky.feed.getActorFeeds') return json(route, { feeds: [] });
		if (nsid === 'app.bsky.bookmark.getBookmarks') {
			const item = savedPost(owner);
			return json(route, {
				bookmarks: [{ subject: { uri: item.uri, cid: item.cid }, createdAt: date, item }]
			});
		}
		if (nsid === 'app.bsky.feed.getPosts')
			return json(route, {
				posts: people.map(savedPost).filter((p) => url.searchParams.getAll('uris').includes(p.uri))
			});
		if (nsid === 'app.bsky.actor.getProfile') return json(route, owner);
		if (nsid === 'app.bsky.actor.getProfiles')
			return json(route, {
				profiles: people.filter((p) => url.searchParams.getAll('actors').includes(p.did))
			});
		if (nsid === 'app.bsky.actor.getPreferences')
			return json(route, {
				preferences: [
					{
						$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
						items: [{ id: 'timeline', type: 'timeline', value: 'following', pinned: true }]
					}
				]
			});
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		return json(route, {});
	});
	const stored = { [alice.did]: await login(alice), [bob.did]: await login(bob) };
	const tab = async () => {
		const page = await context.newPage();
		page.on('pageerror', (error) => errors.push(String(error)));
		return page;
	};
	const first = await tab();
	// Seed once, before the app starts: Alice is active, Bob is also signed in.
	await first.goto(`${base}/favicon.svg`);
	await first.evaluate((stored) => {
		localStorage.setItem('atcute-oauth:version', '2');
		for (const [did, envelope] of Object.entries(stored))
			localStorage.setItem(`atcute-oauth:sessions:${did}`, JSON.stringify(envelope));
		localStorage.setItem('atproto-current-login', 'did:plc:alice');
	}, stored);
	await first.goto(base);
	const second = await tab();
	await second.goto(base);
	return { browser, first, second, state, errors };
}

const timeline = (page, person) =>
	page.locator('[data-home-view]').getByText(`Timeline of ${person.displayName}`);
const menu = async (page) => {
	const trigger = page.getByRole('button', { name: 'Account menu', exact: true });
	// The first click may land before hydration completes.
	await assert.doesNotReject(async () => {
		for (let attempt = 0; ; attempt++) {
			await trigger.click();
			try {
				await page.getByRole('menu').waitFor({ timeout: 1000 });
				return;
			} catch (error) {
				if (attempt > 5) throw error;
			}
		}
	});
	return page.getByRole('menu');
};
const sessions = (page) =>
	page.evaluate(() => ({
		current: localStorage.getItem('atproto-current-login'),
		stored: Object.keys(localStorage)
			.filter((key) => key.startsWith('atcute-oauth:sessions:'))
			.map((key) => key.slice('atcute-oauth:sessions:'.length))
			.sort()
	}));
const cached = (page, did) =>
	page.evaluate(
		(did) =>
			new Promise((resolve, reject) => {
				const open = indexedDB.open('atmo-social-cache');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const request = open.result
						.transaction('kv')
						.objectStore('kv')
						.count(IDBKeyRange.bound(`${did}\n`, `${did}\n\uffff`));
					request.onsuccess = () => (open.result.close(), resolve(request.result));
					request.onerror = () => reject(request.error);
				};
			}),
		did
	);

/** How many posts are kept for searching, per account. */
const kept = (page) =>
	page.evaluate(
		() =>
			new Promise((resolve, reject) => {
				const open = indexedDB.open('atmo-social-library');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const request = open.result.transaction('refs').objectStore('refs').getAllKeys();
					request.onerror = () => reject(request.error);
					request.onsuccess = () => {
						open.result.close();
						const counts = {};
						for (const [did] of request.result) counts[did] = (counts[did] ?? 0) + 1;
						resolve(counts);
					};
				};
			})
	);

test('saved posts are kept per account: through a switch, and gone after sign-out', async () => {
	const { browser, first, state, errors } = await open();
	try {
		const saved = (person) => first.locator('article').getByText(`Saved by ${person.displayName}`);
		// Saved posts are a tab of the reader's own profile.
		const openSaved = async () => {
			await first.getByRole('link', { name: 'Profile', exact: true }).click();
			await first.getByRole('tab', { name: 'Saved', exact: true }).click();
		};
		await timeline(first, alice).waitFor();
		await openSaved();
		await saved(alice).waitFor();
		assert.deepEqual(await kept(first), { [alice.did]: 1 });

		// The other account sees its own saved posts, never the first one's.
		let items = await menu(first);
		await items.getByRole('menuitem', { name: 'Switch to Bob' }).click();
		await timeline(first, bob).waitFor();
		await openSaved();
		await saved(bob).waitFor();
		assert.equal(await saved(alice).count(), 0);
		assert.deepEqual(await kept(first), { [alice.did]: 1, [bob.did]: 1 });
		// Searched on this device, as the account on screen.
		// (Alice wrote the post Bob saved, so her name alone would find it.)
		await first.getByRole('combobox').fill('"by alice"');
		await first.getByText('No posts found').waitFor();
		await first.getByRole('combobox').fill('saved by');
		await saved(bob).waitFor();

		// Switching back shows what was kept; nothing was removed meanwhile.
		items = await menu(first);
		await items.getByRole('menuitem', { name: 'Switch to Alice' }).click();
		await timeline(first, alice).waitFor();
		await openSaved();
		await saved(alice).waitFor();
		assert.equal(await saved(bob).count(), 0);

		// Signing out removes that account's posts and leaves the other's.
		items = await menu(first);
		await items.getByRole('menuitem', { name: 'Sign out' }).click();
		await timeline(first, bob).waitFor();
		await assert.doesNotReject(async () => {
			for (let attempt = 0; JSON.stringify(await kept(first)) !== `{"${bob.did}":1}`; attempt++) {
				if (attempt > 20) throw new Error(JSON.stringify(await kept(first)));
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		});
		assert.deepEqual(state.wrongAccount, [], 'no request used another account’s login');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('switching accounts, in both tabs, then signing out one after the other', async () => {
	const { browser, first, second, state, errors } = await open();
	try {
		await timeline(first, alice).waitFor();
		await timeline(second, alice).waitFor();

		// The other account is offered by name, once its profile has been read.
		let items = await menu(first);
		await items.getByRole('menuitem', { name: 'Switch to Bob' }).waitFor();
		assert.deepEqual(
			await items
				.getByRole('menuitem')
				.evaluateAll((all) =>
					all.map(
						(item) =>
							item.getAttribute('aria-label') ?? item.textContent.replace(/\s+/g, ' ').trim()
					)
				),
			['Go to profile', 'Switch to Bob', 'Add account', 'Sign out']
		);
		await items.getByRole('menuitem', { name: 'Switch to Bob' }).click();

		await timeline(first, bob).waitFor();
		await assert.rejects(timeline(first, alice).waitFor({ timeout: 500 }));
		assert.deepEqual(await sessions(first), {
			current: bob.did,
			stored: [alice.did, bob.did]
		});
		assert.deepEqual(state.revoked, [], 'switching signs nobody out');
		assert.ok((await cached(first, alice.did)) > 0, "Alice's cache is kept for switching back");

		// The other tab follows without a reload.
		await timeline(second, bob).waitFor();
		await assert.rejects(timeline(second, alice).waitFor({ timeout: 500 }));
		items = await menu(second);
		await items.getByRole('menuitem', { name: 'Switch to Alice' }).waitFor();
		await second.keyboard.press('Escape');

		// And back, from the other tab.
		items = await menu(second);
		await items.getByRole('menuitem', { name: 'Switch to Alice' }).click();
		await timeline(second, alice).waitFor();
		await timeline(first, alice).waitFor();
		items = await menu(first);
		await items.getByRole('menuitem', { name: 'Switch to Bob' }).click();
		await timeline(first, bob).waitFor();
		await timeline(second, bob).waitFor();

		// Signing out continues as the remaining account.
		items = await menu(first);
		await items.getByRole('menuitem', { name: 'Sign out' }).click();
		await timeline(first, alice).waitFor();
		await timeline(second, alice).waitFor();
		assert.deepEqual(await sessions(first), { current: alice.did, stored: [alice.did] });
		assert.equal(state.revoked.length, 1);
		assert.match(state.revoked[0], /TEST-ONLY-refresh-bob/);
		assert.equal(await cached(first, bob.did), 0, "a signed-out account's cache is removed");
		assert.deepEqual(
			Object.keys(
				await first.evaluate(() => JSON.parse(localStorage.getItem('atmo-social:accounts')))
			),
			[alice.did]
		);
		items = await menu(first);
		assert.equal(await items.getByRole('menuitem', { name: /^Switch to/ }).count(), 0);

		// Adding an account opens sign-in without signing anyone out.
		await items.getByRole('menuitem', { name: 'Add account' }).click();
		await first.getByRole('dialog').waitFor();
		await first.keyboard.press('Escape');
		assert.deepEqual(await sessions(first), { current: alice.did, stored: [alice.did] });

		// Signing out the last account leaves the signed-out app, in both tabs.
		items = await menu(first);
		await items.getByRole('menuitem', { name: 'Sign out' }).click();
		await first.getByRole('button', { name: 'Sign in', exact: true }).first().waitFor();
		await second.getByRole('button', { name: 'Sign in', exact: true }).first().waitFor();
		assert.deepEqual(await sessions(first), { current: null, stored: [] });
		assert.equal(state.revoked.length, 2);

		assert.deepEqual(state.wrongAccount, [], 'no request used another account’s login');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
