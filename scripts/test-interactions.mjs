// Deterministic UI tests against pnpm dev. Auth state is injected through Vite modules;
// every API request is mocked. No real account, credentials or remote writes are used.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const me = { did: 'did:plc:me', handle: 'me.test', displayName: 'Me' };
const author = { did: 'did:plc:author', handle: 'author.test', displayName: 'Author' };
const date = '2026-11-18T12:00:00.000Z';
const post = (
	id,
	text = `Post ${id}\nA little more text to give every row a realistic height.\nAnd another line.`
) => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: `at://${author.did}/app.bsky.feed.post/${id}`,
	cid: 'bafyreidummy',
	author,
	record: { $type: 'app.bsky.feed.post', text, createdAt: date },
	indexedAt: date,
	likeCount: 2,
	replyCount: 1,
	repostCount: 0
});
const postPath = (id) => `/profile/${encodeURIComponent(author.did)}/post/${id}`;
const homeLink = (page, id = 'post-0') =>
	page.locator(`[data-home-view] a[href="${postPath(id)}"]`).first();
const posts = Array.from({ length: 300 }, (_, index) => post(`post-${index}`));
const deferred = () => {
	let resolve;
	const promise = new Promise((yes) => {
		resolve = yes;
	});
	return { promise, resolve };
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A post whose link card points at a mini-app (a DASL web tile), as mu writes it.
const tileDid = 'did:plc:izttpdp3l6vss5crelt5kcux';
const tilePost = {
	...post('tile', 'Try this'),
	record: {
		$type: 'app.bsky.feed.post',
		text: 'Try this',
		createdAt: date,
		embed: {
			$type: 'app.bsky.embed.external',
			external: {
				uri: 'https://mu.social/profile/a/post/b',
				title: 'Pong',
				description: 'A game',
				tile: {
					uri: `at://${tileDid}/ing.dasl.masl/pong`,
					cid: 'bafyreiethszxf7fkrwuozaw24qdek3t27qr7l4up2q43n3lehyqkypk4za'
				}
			}
		}
	},
	embed: {
		$type: 'app.bsky.embed.external#view',
		external: { uri: 'https://mu.social/profile/a/post/b', title: 'Pong', description: 'A game' }
	}
};

async function open({
	path = '/',
	signedIn = false,
	mobile = false,
	touch = false,
	lead = null,
	onThread
} = {}) {
	const browser = await chromium.launch();
	const page = await browser.newPage({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		hasTouch: touch,
		colorScheme: 'dark',
		serviceWorkers: 'block'
	});
	const errors = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	await page.exposeFunction('reportFixtureError', (message) => errors.push(message));
	await page.addInitScript(() => {
		addEventListener('error', (event) => void window.reportFixtureError(event.message));
	});
	const state = {
		threadGate: null,
		writeGate: null,
		failMessage: false,
		messageGate: null,
		feedRequests: 0,
		firstPages: 0,
		searches: [],
		writes: [],
		uploads: [],
		messages: []
	};
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	await page.route(/https:\/\/(public\.api\.bsky\.app|fixture\.invalid)\/xrpc\//, async (route) => {
		const url = new URL(route.request().url());
		const nsid = url.pathname.split('/').at(-1);
		if (
			[
				'app.bsky.feed.getFeed',
				'app.bsky.feed.getTimeline',
				'app.bsky.feed.getAuthorFeed'
			].includes(nsid)
		) {
			state.feedRequests++;
			if (!url.searchParams.has('cursor')) state.firstPages++;
			const offset = Number(url.searchParams.get('cursor') ?? 0);
			return json(route, {
				feed: [...(lead && !offset ? [lead] : []), ...posts.slice(offset, offset + 30)].map(
					(post) => ({ post })
				),
				cursor: offset + 30 < posts.length ? String(offset + 30) : undefined
			});
		}
		if (nsid === 'app.bsky.feed.searchPostsV2') {
			state.searches.push(url.search);
			return json(route, { posts: posts.slice(0, 3) });
		}
		if (nsid === 'app.bsky.actor.searchActorsTypeahead') return json(route, { actors: [author] });
		if (nsid === 'app.bsky.actor.searchActors') return json(route, { actors: [author] });
		if (onThread && nsid.endsWith('.getPostThread'))
			return onThread(route, url.searchParams.get('uri'));
		if (nsid === 'app.bsky.feed.getPostThread') {
			if (state.threadGate) await state.threadGate.promise;
			const id = url.searchParams.get('uri').split('/').at(-1);
			return json(route, {
				thread: {
					$type: 'app.bsky.feed.defs#threadViewPost',
					post: posts.find((post) => post.uri.endsWith(`/${id}`)) ?? post(id),
					parent: {
						$type: 'app.bsky.feed.defs#threadViewPost',
						post: post('parent', 'An ancestor\n'.repeat(14)),
						replies: []
					},
					replies: []
				}
			});
		}
		if (nsid === 'app.bsky.actor.getProfile')
			return json(route, url.searchParams.get('actor') === me.did ? me : author);
		if (nsid === 'app.bsky.actor.getPreferences') return json(route, { preferences: [] });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.feed.getFeedGenerators') return json(route, { feeds: [] });
		if (nsid === 'app.bsky.unspecced.getTrends') return json(route, { trends: [] });
		if (nsid === 'app.bsky.unspecced.getPopularFeedGenerators') return json(route, { feeds: [] });
		if (nsid === 'app.bsky.actor.getSuggestions') return json(route, { actors: [] });
		if (nsid === 'app.bsky.feed.getActorLikes' || nsid === 'app.bsky.feed.getListFeed')
			return json(route, { feed: [] });
		if (nsid === 'app.bsky.bookmark.getBookmarks') return json(route, { bookmarks: [] });
		if (nsid === 'app.bsky.notification.listNotifications')
			return json(route, { notifications: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		const convo = {
			id: 'conversation',
			rev: '1',
			members: [me, author],
			status: 'accepted',
			muted: false,
			unreadCount: 0
		};
		if (nsid === 'chat.bsky.convo.listConvos') return json(route, { convos: [convo] });
		if (nsid === 'chat.bsky.convo.getConvo') return json(route, { convo });
		if (nsid === 'chat.bsky.convo.getMessages') return json(route, { messages: state.messages });
		if (nsid === 'chat.bsky.convo.updateRead') return json(route, { convo });
		if (nsid === 'chat.bsky.convo.getLog') return json(route, { logs: [], cursor: '1' });
		if (nsid === 'chat.bsky.convo.sendMessage') {
			if (state.messageGate) await state.messageGate.promise;
			if (state.failMessage)
				return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
			const input = route.request().postDataJSON();
			const message = {
				$type: 'chat.bsky.convo.defs#messageView',
				...input.message,
				id: `message-${state.messages.length}`,
				rev: '1',
				sentAt: new Date().toISOString(),
				sender: { did: me.did }
			};
			state.messages.push(message);
			return json(route, message);
		}
		if (nsid === 'com.atproto.repo.uploadBlob') {
			const type = route.request().headers()['content-type'];
			state.uploads.push(type);
			// As a server does: an upload has to say what it is.
			if (!type)
				return json(route, { error: 'InvalidRequest', message: 'Content-Type required' }, 400);
			return json(route, {
				blob: {
					$type: 'blob',
					ref: { $link: 'bafkreiblob' },
					mimeType: 'image/png',
					size: route.request().postDataBuffer()?.length ?? 0
				}
			});
		}
		if (nsid === 'com.atproto.repo.createRecord') {
			const input = route.request().postDataJSON();
			state.writes.push(input);
			if (state.writeGate) await state.writeGate.promise;
			return json(route, {
				uri: `at://${me.did}/${input.collection}/${input.rkey}`,
				cid: 'bafyreiconfirmed'
			});
		}
		return json(route, { error: 'NotImplemented', message: nsid }, 400);
	});
	try {
		await page.goto(`${base}${signedIn ? '/settings' : path}`);
		await page.waitForFunction(() => document.querySelector('main')?.textContent.trim());
		if (signedIn) {
			await page.evaluate(async (me) => {
				const load = (path) =>
					import(
						performance
							.getEntriesByType('resource')
							.map((r) => r.name)
							.find((url) => new URL(url).pathname === path)
					);
				const { auth } = await load('/src/lib/atproto.ts');
				await auth.init();
				const { session } = await load('/src/lib/state/session.svelte.ts');
				const { parsePrefs } = await load('/src/lib/state/prefs.ts');
				const { setHandler, settleAuth } = await load('/src/lib/api.ts');
				setHandler(
					{
						handle: (pathname, init) => fetch(new URL(pathname, 'https://fixture.invalid'), init)
					},
					me.did
				);
				settleAuth();
				session.did = me.did;
				session.profile = me;
				session.prefs = parsePrefs([
					{
						$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
						items: [{ id: 'timeline', type: 'timeline', value: 'following', pinned: true }]
					}
				]);
				session.ready = session.prefsReady = true;
			}, me);
			await page.getByRole('link', { name: 'Home', exact: true }).click();
			await page.locator('[data-home-view] article').first().waitFor();
			if (path === '/messages/conversation') {
				await page.getByRole('link', { name: 'Messages', exact: true }).click();
				await page.locator('a[href="/messages/conversation"]').click();
			} else if (path !== '/') {
				await page.locator(`[data-home-view] a[href="${path}"]`).first().click();
			}
		}
		return { browser, page, state, errors };
	} catch (error) {
		console.log('Fixture setup failed:', await page.locator('body').innerText(), errors);
		await browser.close();
		throw error;
	}
}

test('visited Home feeds retain their DOM and scroll, with a three-feed bound', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		await page.evaluate(async () => {
			const load = (path) =>
				import(
					performance
						.getEntriesByType('resource')
						.map((r) => r.name)
						.find((url) => new URL(url).pathname === path)
				);
			const { session } = await load('/src/lib/state/session.svelte.ts');
			const { parsePrefs } = await load('/src/lib/state/prefs.ts');
			const { feedMeta } = await load('/src/lib/state/feed-meta.svelte.ts');
			const feeds = ['One', 'Two', 'Three'].map((name) => {
				const value = `at://did:plc:author/app.bsky.feed.generator/${name.toLowerCase()}`;
				// Different pinned feeds can share a display name.
				feedMeta[value] = { name: name === 'Three' ? 'Two' : name };
				return { id: name, value, type: 'feed', pinned: true };
			});
			session.prefs = parsePrefs([
				{
					$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
					items: [{ id: 'timeline', type: 'timeline', value: 'following', pinned: true }, ...feeds]
				}
			]);
			window.homeRow = document.querySelector('[data-home-feed="following"] article');
			scrollTo(0, 1400);
		});
		const choose = async (from, to, index = 0) => {
			await page.getByRole('button', { name: from, exact: true }).click();
			await page.getByRole('menuitem', { name: to, exact: true }).nth(index).click();
			await page.getByRole('button', { name: to, exact: true }).waitFor();
		};
		await page.getByRole('button', { name: 'Following', exact: true }).waitFor();
		await page.waitForTimeout(300);
		await page.evaluate(() => scrollBy(0, -80));
		await page.waitForTimeout(250);
		const feedY = await page.evaluate(() => scrollY);
		await choose('Following', 'One');
		await choose('One', 'Following');
		assert.equal(
			await page.evaluate(
				() => window.homeRow === document.querySelector('[data-home-feed="following"] article')
			),
			true
		);
		await page.waitForTimeout(100);
		const restoredFeedY = await page.evaluate(() => scrollY);
		assert.ok(Math.abs(restoredFeedY - feedY) < 3, `feed scroll ${feedY} -> ${restoredFeedY}`);
		await choose('Following', 'One');
		await choose('One', 'Two');
		await page.locator('[data-home-feed$="/two"]').waitFor();
		await choose('Two', 'Two', 1);
		await page.locator('[data-home-feed$="/three"]').waitFor();
		await page.waitForTimeout(100);
		assert.equal(await page.locator('[data-home-feed]').count(), 3);
		assert.equal(await page.locator('[data-home-feed="following"]').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('profile Replies tab and its scroll position survive opening a post and going Back', async () => {
	const { browser, page, errors } = await open({ path: '/profile/author.test' });
	try {
		await page.getByRole('tab', { name: 'Replies', exact: true }).click();
		const target = page.getByRole('article').nth(8).locator('a[href*="/post/"]').first();
		await target.scrollIntoViewIfNeeded();
		const before = await page.evaluate(() => scrollY);
		await target.click();
		await page.locator('[data-thread-focus]').waitFor();
		await page.goBack();
		await page.getByRole('tab', { name: 'Replies', exact: true, selected: true }).waitFor();
		await page.waitForTimeout(100);
		assert.ok(
			Math.abs((await page.evaluate(() => scrollY)) - before) < 3,
			'profile scroll is restored on the Replies tab'
		);
		assert.equal(
			await page.getByRole('tab', { name: 'Posts', exact: true }).getAttribute('aria-selected'),
			'false'
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('mouse-down opens a stable seeded thread; Back restores the same rendered Home', async () => {
	const { browser, page, state, errors } = await open();
	try {
		state.threadGate = deferred();
		const target = page.locator('[data-home-view] article').nth(6);
		await target.scrollIntoViewIfNeeded();
		await page.waitForTimeout(200);
		const before = await page.evaluate(() => {
			window.retainedRow = document.querySelectorAll('[data-home-view] article')[6];
			return scrollY;
		});
		const text = target.locator('p').filter({ hasText: 'Post post-6' });
		const box = await text.boundingBox();
		await page.mouse.move(box.x + 10, box.y + 10);
		await page.mouse.down();
		await page.waitForURL(/\/post\/post-6$/);
		await page.mouse.up();
		await page.locator('[data-thread-focus] article').waitFor();
		const top = await page.locator('[data-thread-focus]').evaluate((node) => {
			window.focusedArticle = node.querySelector('article');
			return node.getBoundingClientRect().top;
		});
		const requests = state.feedRequests;
		await wait(250);
		assert.equal(state.feedRequests, requests, 'hidden Home does not paginate');
		state.threadGate.resolve();
		await page.getByText('An ancestor', { exact: false }).first().waitFor({ state: 'attached' });
		await page.waitForTimeout(100);
		assert.ok(
			Math.abs((await page.locator('[data-thread-focus]').boundingBox()).y - top) < 2,
			'late ancestors preserve focused post position'
		);
		assert.equal(
			await page.evaluate(
				() => window.focusedArticle === document.querySelector('[data-thread-focus] article')
			),
			true
		);
		await page.goBack();
		await page.waitForURL(`${base}/`);
		await page.locator('[data-home-view]').waitFor({ state: 'visible' });
		assert.equal(
			await page.evaluate(
				() => window.retainedRow === document.querySelectorAll('[data-home-view] article')[6]
			),
			true
		);
		assert.ok(
			Math.abs((await page.evaluate(() => scrollY)) - before) < 3,
			'Back restores exact scroll'
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('messages appear before acknowledgment, allow continued typing, and retain failed sends across navigation', async () => {
	const { browser, page, state, errors } = await open({
		signedIn: true,
		path: '/messages/conversation'
	});
	try {
		await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor();
		state.messageGate = deferred();
		const field = page.getByRole('textbox', { name: 'Message', exact: true });
		await field.fill('First immediate message');
		await field.press('Enter');
		await page.getByText('First immediate message', { exact: true }).waitFor();
		assert.equal(await field.inputValue(), '');
		await field.fill('Second immediate message');
		await field.press('Enter');
		await page.getByText('Second immediate message', { exact: true }).waitFor();
		assert.equal(state.messages.length, 0);
		state.messageGate.resolve();
		await page.waitForFunction(
			() => !document.querySelector('main').textContent.includes('Sending…')
		);
		assert.equal(state.messages.length, 2);
		state.messageGate = null;
		state.failMessage = true;
		await field.fill('Keep this failed message');
		await field.press('Enter');
		await page.getByText('Delivery unconfirmed', { exact: true }).waitFor();
		await page.getByRole('link', { name: 'Home', exact: true }).click();
		await page.locator('[data-home-view]').waitFor({ state: 'visible' });
		await page.goBack();
		await page.getByText('Keep this failed message', { exact: true }).waitFor();
		await page.getByText('First immediate message', { exact: true }).waitFor();
		await page.getByText('Second immediate message', { exact: true }).waitFor();
		state.failMessage = false;
		await page.getByRole('button', { name: 'Retry', exact: true }).click();
		await page.getByText('Delivery unconfirmed', { exact: true }).waitFor({ state: 'hidden' });
		// Retry first looks whether the failed attempt arrived, then sends.
		await page.waitForFunction(
			() => !document.querySelector('main').textContent.includes('Sending…')
		);
		assert.equal(state.messages.length, 3);
		await page.screenshot({ path: '/tmp/atmo-interactions-messages.png' });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a text reply closes the composer and appears in place before the write completes', async () => {
	const { browser, page, state, errors } = await open({
		signedIn: true,
		path: postPath('post-6')
	});
	try {
		await page.getByRole('button', { name: /Write your reply/ }).click();
		const editor = page.getByRole('combobox', { name: 'Post text', exact: true });
		await editor.fill('An immediate reply');
		state.writeGate = deferred();
		await page.getByRole('button', { name: 'Reply', exact: true }).click();
		await page.getByRole('dialog').waitFor({ state: 'hidden' });
		const row = page.locator('[data-thread-view] [data-publication]');
		await row.getByText('An immediate reply', { exact: true }).waitFor();
		assert.equal(await row.getByText('Posting…', { exact: true }).isVisible(), true);
		state.writeGate.resolve();
		await row.getByText('Posting…', { exact: true }).waitFor({ state: 'hidden' });
		assert.equal(state.writes.length, 1);
		assert.equal(state.writes[0].record.reply.parent.uri, posts[6].uri);
		await page.screenshot({ path: '/tmp/atmo-interactions-reply.png' });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a thread with a described image and reply rules is written in order', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.getByRole('button', { name: 'New post', exact: true }).first().click();
		const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
		const editors = dialog.getByRole('combobox', { name: 'Post text', exact: true });
		await editors.first().fill('First of two');
		await dialog.locator('input[type=file][accept="image/*"]').setInputFiles({
			name: 'dot.png',
			mimeType: 'image/png',
			buffer: Buffer.from(
				'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
				'base64'
			)
		});
		await dialog.getByRole('button', { name: 'Add image description' }).click();
		const description = page.getByRole('dialog', { name: 'Description', exact: true });
		await description.getByRole('textbox', { name: 'Description' }).fill('A single dot');
		await description.getByRole('button', { name: 'Save', exact: true }).click();
		await dialog.getByRole('button', { name: 'Add post to thread' }).click();
		await editors.nth(1).fill('Second of two');
		await dialog.getByRole('button', { name: 'Anyone can reply' }).click();
		const interactions = page.getByRole('dialog', { name: 'Post interactions', exact: true });
		await interactions.getByRole('radio', { name: 'Nobody' }).check();
		await interactions.getByRole('button', { name: 'Done', exact: true }).click();
		await page.screenshot({ path: '/tmp/atmo-interactions-thread.png' });
		await dialog.getByRole('button', { name: 'Post all', exact: true }).click();
		await dialog.waitFor({ state: 'hidden' });
		await page.getByText('Thread posted', { exact: true }).waitFor();
		assert.deepEqual(
			state.writes.map((write) => write.collection),
			['app.bsky.feed.post', 'app.bsky.feed.threadgate', 'app.bsky.feed.post']
		);
		const [first, gate, second] = state.writes;
		assert.equal(first.record.text, 'First of two');
		assert.equal(first.record.embed.$type, 'app.bsky.embed.images');
		assert.equal(first.record.embed.images[0].alt, 'A single dot');
		assert.deepEqual(gate.record.allow, []);
		assert.equal(second.record.text, 'Second of two');
		assert.equal(second.record.reply.parent.uri, `at://${me.did}/app.bsky.feed.post/${first.rkey}`);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a link card is posted on its own, with its picture, once its URL is deleted', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		const image = 'https://cardyb.bsky.app/v1/image?url=dot';
		await page.route(/cardyb\.bsky\.app\/v1\/extract/, (route) =>
			route.fulfill({
				contentType: 'application/json',
				headers: { 'access-control-allow-origin': '*' },
				body: JSON.stringify({ error: '', title: 'Example', description: 'A page', image })
			})
		);
		await page.route(/cardyb\.bsky\.app\/v1\/image/, (route) =>
			route.fulfill({
				contentType: 'image/png',
				headers: { 'access-control-allow-origin': '*' },
				body: Buffer.from(
					'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
					'base64'
				)
			})
		);
		await page.getByRole('button', { name: 'New post', exact: true }).first().click();
		const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
		const editor = dialog.getByRole('combobox', { name: 'Post text', exact: true });
		await editor.fill('https://example.com');
		await dialog.getByRole('button', { name: 'Remove link preview' }).waitFor();
		await editor.fill('');
		// Longer than the wait before a link is looked up.
		await page.waitForTimeout(700);
		await dialog.getByRole('button', { name: 'Post', exact: true }).click();
		await page.getByText('Posted', { exact: true }).waitFor();
		assert.deepEqual(state.uploads, ['image/png']);
		assert.equal(state.writes.length, 1);
		assert.equal(state.writes[0].record.text, '');
		const { embed } = state.writes[0].record;
		assert.equal(embed.$type, 'app.bsky.embed.external');
		assert.equal(embed.external.uri, 'https://example.com');
		assert.equal(embed.external.thumb.ref.$link, 'bafkreiblob');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a follow notification links to each person who followed', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const other = { did: 'did:plc:other', handle: 'other.test', displayName: 'Other' };
		await page.route(/\/xrpc\/app\.bsky\.notification\.listNotifications/, (route) =>
			route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					notifications: [author, other].map((by) => ({
						uri: `at://${by.did}/app.bsky.graph.follow/1`,
						cid: 'bafyreidummy',
						author: by,
						reason: 'follow',
						record: {},
						isRead: true,
						indexedAt: date
					}))
				})
			})
		);
		await page.getByRole('link', { name: 'Notifications', exact: true }).click();
		await page.getByText('followed you').waitFor();
		await page.screenshot({ path: '/tmp/atmo-interactions-follows.png' });
		await page.getByRole('link', { name: "Other's profile" }).click();
		await page.waitForURL('**/profile/other.test');
		await page.goBack();
		await page.getByRole('link', { name: 'Author', exact: true }).click();
		await page.waitForURL('**/profile/author.test');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('feed rows say when they are replies and where they sit in a thread', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const reply = (id, parent) => {
			const view = post(id, `Reply ${id}`);
			const ref = { uri: `at://${parent}/app.bsky.feed.post/parent-${id}`, cid: 'bafyreidummy' };
			view.record.reply = { root: ref, parent: ref };
			return view;
		};
		await page.route(/\/xrpc\/app\.bsky\.feed\.getAuthorFeed/, (route) =>
			route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					feed: [
						{
							post: post('first', 'Start of a thread'),
							opThreadPostIndex: 1,
							opThreadPostCount: 3
						},
						{ post: reply('self', author.did) },
						{ post: reply('stranger', 'did:plc:stranger') },
						{ post: post('alone', 'Not a thread'), opThreadPostIndex: 1, opThreadPostCount: 1 }
					]
				})
			})
		);
		await page.locator('[data-home-view] article a[href="/profile/author.test"]').first().click();
		const row = (id) => page.locator(`article[data-post-uri$="/${id}"]`);
		await row('first').waitFor();
		await page.screenshot({ path: '/tmp/atmo-interactions-replies.png' });
		await row('first').getByText('Post 1 of 3').waitFor();
		assert.equal(await row('first').getByText('Replying to').count(), 0);
		await row('self').getByText('Replying to Author').waitFor();
		await row('stranger').getByRole('link', { name: 'Replying to a post' }).waitFor();
		assert.equal(
			await row('alone')
				.getByText(/^Post \d/)
				.count(),
			0
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the thread line runs straight from an ancestor into the focused post', async () => {
	const path = postPath('post-0');
	const { browser, page, errors } = await open({ signedIn: true, path });
	try {
		const lines = page.locator(
			'[data-thread-view] article [data-thread-line], [data-thread-focus] article .w-0\\.5'
		);
		await page.locator('[data-thread-focus] article').waitFor();
		await page.waitForFunction(
			() => document.querySelectorAll('[data-thread-view] article').length > 1
		);
		await page.screenshot({ path: '/tmp/atmo-interactions-thread-line.png' });
		const boxes = await lines.evaluateAll((nodes) =>
			nodes.map((node) => {
				const { left, top, bottom, width } = node.getBoundingClientRect();
				const style = getComputedStyle(node);
				const drawn =
					node.dataset.threadLine === undefined ? style.backgroundColor : style.borderLeftColor;
				return { left, top, bottom, width, drawn };
			})
		);
		const drawn = boxes.filter((box) => !box.drawn.endsWith(', 0)') && box.drawn !== 'transparent');
		assert.equal(drawn.length, 2);
		const [below, above] = drawn;
		assert.equal(below.left, above.left);
		assert.equal(below.width, above.width);
		assert.equal(below.bottom, above.top);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('opening a reply from a thread lands on that reply, and the thread is numbered', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const node = (view, extra) => ({
			$type: 'app.bsky.feed.defs#threadViewPost',
			post: view,
			...extra
		});
		const first = posts[0];
		const second = post('second', 'The thread goes on');
		const ancestor = node(post('parent', 'An ancestor\n'.repeat(14)), { replies: [] });
		const fulfill = (route, body) =>
			route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) =>
			fulfill(route, {
				thread: new URL(route.request().url()).searchParams.get('uri').endsWith('/second')
					? node(second, { parent: node(first, { parent: ancestor }), replies: [] })
					: node(first, { parent: ancestor, replies: [node(second, { replies: [] })] })
			})
		);
		await page.route(/\/xrpc\/app\.bsky\.unspecced\.getPostThreadV2/, (route) => {
			const item = (view, index) => ({
				uri: view.uri,
				depth: 0,
				value: {
					$type: 'app.bsky.unspecced.defs#threadItemPost',
					post: view,
					opThreadPostIndex: index,
					opThreadPostCount: 3
				}
			});
			const items = [item(ancestor.post, 1), item(first, 2)];
			if (new URL(route.request().url()).searchParams.get('anchor').endsWith('/second'))
				items.push(item(second, 3));
			return fulfill(route, { thread: items });
		});
		await homeLink(page).click();
		const view = page.locator('[data-thread-view]');
		const focus = page.locator('[data-thread-focus] article');
		const reply = view.getByText('The thread goes on');
		await reply.waitFor();
		// The service numbers the focused post and its ancestors; the replies below are counted on.
		await focus.getByText('Post 2 of 3').waitFor();
		await page.locator('article[data-post-uri$="/parent"]').getByText('Post 1 of 3').waitFor();
		await view.getByText('Post 3 of 3').waitFor();
		await page.screenshot({ path: '/tmp/atmo-interactions-thread-numbers.png' });
		await reply.hover();
		await wait(300);
		await reply.click();
		await page.waitForURL('**/post/second');
		await focus.getByText('The thread goes on').waitFor();
		await wait(400);
		const offset = await page.evaluate(
			() =>
				document.querySelector('[data-thread-focus]').getBoundingClientRect().top -
				document.querySelector('[data-page-header]').getBoundingClientRect().bottom
		);
		assert.ok(Math.abs(offset) <= 1, `focused post is ${offset}px from the header`);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a reply opened directly starts at the reply, below its ancestors', async () => {
	const { browser, page, errors } = await open({ path: '/profile/author.test/post/direct' });
	try {
		await page.locator('article[data-post-uri$="/parent"]').waitFor({ state: 'attached' });
		await wait(400);
		const offset = await page.evaluate(
			() =>
				document.querySelector('[data-thread-focus]').getBoundingClientRect().top -
				document.querySelector('[data-page-header]').getBoundingClientRect().bottom
		);
		assert.ok(Math.abs(offset) <= 1, `focused post is ${offset}px from the header`);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

const threadNode = (view, replies) => ({
	$type: 'app.bsky.feed.defs#threadViewPost',
	post: view,
	...(replies ? { replies } : {})
});
const fulfillJson = (route, body) =>
	route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });

test('a renamed root keeps its DID through prefetch, retry, nested navigation and reload', async () => {
	const lead = post('renamed', 'Original root');
	const root = { ...lead, author: { ...author, handle: 'handle.invalid' } };
	const middle = {
		...post('middle', 'Middle reply'),
		author: me,
		uri: `at://${me.did}/app.bsky.feed.post/middle`
	};
	const last = {
		...post('nested', 'Nested reply'),
		author: { did: 'did:plc:third', handle: 'third.test' },
		uri: 'at://did:plc:third/app.bsky.feed.post/nested',
		replyCount: 0
	};
	const ref = ({ uri, cid }) => ({ uri, cid });
	middle.record.reply = { root: ref(root), parent: ref(root) };
	last.record.reply = { root: ref(root), parent: ref(middle) };
	const branch = threadNode(middle, [threadNode(last, [])]);
	const reads = [];
	const started = deferred();
	const gate = deferred();
	const { browser, page, errors } = await open({
		lead,
		onThread: async (route, uri) => {
			if (!uri.endsWith('/renamed') && !uri.endsWith('/middle'))
				return fulfillJson(route, { thread: threadNode(posts[0]) });
			reads.push(uri);
			if (reads.length === 1) {
				started.resolve();
				await gate.promise;
				return route.fulfill({
					status: 400,
					json: { error: 'NotFound', message: 'Temporary miss' }
				});
			}
			return fulfillJson(route, {
				thread:
					uri === root.uri ? threadNode(root, [branch]) : { ...branch, parent: threadNode(root) }
			});
		}
	});
	try {
		await Promise.race([started.promise, wait(5000)]);
		assert.deepEqual(reads, [root.uri]);
		await homeLink(page, 'renamed').click();
		const view = page.locator('[data-thread-view]');
		await view.getByText('Original root').waitFor();
		gate.resolve();
		await view.getByRole('button', { name: 'Try again' }).click();
		await view.getByText('Nested reply').waitFor();
		await view.getByText('Middle reply').click();
		await page.locator('[data-thread-focus]').getByText('Middle reply').waitFor();
		await view.getByText('Nested reply').waitFor();
		await view.getByText('Original root').waitFor();
		await page.goBack();
		await view.getByText('Nested reply').waitFor();
		assert.deepEqual(reads, [root.uri, root.uri, middle.uri]);
		await page.reload();
		await view.getByText('Nested reply').waitFor();
		assert.deepEqual(reads, [root.uri, root.uri, middle.uri, root.uri]);
		assert.deepEqual(errors, []);
	} finally {
		gate.resolve();
		await browser.close();
	}
});

test('a reused handle never inherits a seed or a previous visit, including when missing', async () => {
	const lead = post('same', 'Old owner');
	const next = {
		...post('same', 'New owner'),
		author: { ...author, did: me.did },
		uri: `at://${me.did}/app.bsky.feed.post/same`
	};
	const gate = deferred();
	const requests = [];
	const { browser, page, errors } = await open({
		lead,
		onThread: async (route, uri) => {
			if (uri === next.uri) {
				requests.push(uri);
				return fulfillJson(route, { thread: threadNode(next) });
			}
			if (!uri.startsWith(`at://${author.handle}/`))
				return fulfillJson(route, { thread: threadNode(lead) });
			requests.push(uri);
			await gate.promise;
			return fulfillJson(route, {
				thread:
					requests.length === 1
						? threadNode(next)
						: { $type: 'app.bsky.feed.defs#notFoundPost', uri, notFound: true }
			});
		}
	});
	try {
		await homeLink(page, 'same').hover();
		const path = `/profile/${author.handle}/post/same`;
		const visit = () =>
			page.evaluate((path) => {
				const link = document.createElement('a');
				link.href = path;
				document.body.append(link);
				link.click();
				link.remove();
			}, path);
		await visit();
		await page.waitForURL(base + path);
		assert.equal(await page.locator('[data-thread-focus]').count(), 0);
		gate.resolve();
		await page.locator('[data-thread-focus]').getByText('New owner').waitFor();
		// Refresh the post already on screen, not whoever the handle names now.
		await page.evaluate(async () => {
			const module = performance
				.getEntriesByType('resource')
				.find((entry) => new URL(entry.name).pathname === '/src/lib/state/ui.svelte.ts');
			const { pullRefresh } = await import(module.name);
			await pullRefresh();
		});
		const direct = `at://${author.handle}/app.bsky.feed.post/same`;
		assert.deepEqual(requests, [direct, next.uri]);
		await page.goBack();
		await homeLink(page, 'same').waitFor();
		await visit();
		await page.getByText('Post not found.', { exact: true }).waitFor();
		assert.equal(await page.locator('[data-thread-focus]').count(), 0);
		assert.deepEqual(requests, [direct, next.uri, direct]);
		assert.deepEqual(errors, []);
	} finally {
		gate.resolve();
		await browser.close();
	}
});

test('the last reply keeps the chain’s text inset without extending its line', async () => {
	const { browser, page, errors } = await open({ signedIn: true, mobile: true });
	try {
		const item = (id, replyCount = 0) => ({ ...post(id, `Body ${id}`), replyCount });
		const parent = item('parent', 1);
		const child = item('child', 2);
		const ref = { uri: parent.uri, cid: parent.cid };
		child.record.reply = { root: ref, parent: ref };
		await page.route(/\/xrpc\/app\.bsky\.feed\.getAuthorFeed/, (route) =>
			fulfillJson(route, {
				feed: [{ post: child, reply: { root: parent, parent } }, { post: item('alone') }]
			})
		);
		await page.locator('[data-home-view] article a[href="/profile/author.test"]').first().click();
		const left = (id) =>
			page
				.getByText(`Body ${id}`, { exact: true })
				.evaluate((node) => node.getBoundingClientRect().left);
		assert.equal(await left('child'), await left('parent'));
		assert.ok((await left('child')) > (await left('alone')));

		const chain = threadNode(item('first', 1), [
			threadNode(item('middle', 1), [threadNode(item('last'), [])])
		]);
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) =>
			fulfillJson(route, {
				thread: {
					...threadNode(child, [chain, threadNode(item('single'), [])]),
					parent: threadNode(parent)
				}
			})
		);
		await page.goto(`${base}/profile/author.test/post/child`);
		await page.getByText('Body last').waitFor();
		assert.equal(await left('child'), await left('parent'));
		assert.equal(await left('last'), await left('middle'));
		assert.ok((await left('last')) > (await left('single')));
		assert.equal(
			await page.locator('article[data-post-uri$="/last"] [data-thread-line="below"]').count(),
			0
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('replies run straight until they branch, load further ones in place, and switch view per thread', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const reply = (id, count) => ({ ...post(id, `Reply ${id}`), replyCount: count });
		// One conversation of four single answers, the last with replies not yet loaded, and
		// a second reply answered twice.
		const chain = threadNode(reply('a1', 1), [
			threadNode(reply('a2', 1), [threadNode(reply('a3', 1), [threadNode(reply('a4', 2))])])
		]);
		const fork = threadNode(reply('b1', 2), [
			threadNode(reply('b2', 0), []),
			threadNode(reply('b3', 0), [])
		]);
		let fetchedReplies = 0;
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) => {
			const uri = new URL(route.request().url()).searchParams.get('uri');
			if (uri.endsWith('/a4')) {
				fetchedReplies++;
				return fulfillJson(route, {
					thread: threadNode(reply('a4', 2), [
						threadNode(reply('a5', 0), []),
						threadNode(reply('a6', 0), [])
					])
				});
			}
			return fulfillJson(route, { thread: threadNode(posts[0], [chain, fork]) });
		});
		await homeLink(page).click();
		const view = page.locator('[data-thread-view]');
		const left = (id) =>
			view
				.locator(`article[data-post-uri$="/${id}"]`)
				.evaluate((node) => node.getBoundingClientRect().left);
		await view.getByText('Reply a4').waitFor();
		// Single answers stay in line; only the branch moves in.
		assert.equal(await left('a2'), await left('a1'));
		assert.equal(await left('a4'), await left('a1'));
		assert.ok((await left('b2')) > (await left('b1')));
		assert.equal(await left('b3'), await left('b2'));
		await page.screenshot({ path: '/tmp/atmo-interactions-thread-tree.png' });

		// The replies were fetched when the control came into view, and shown only on request.
		for (let tries = 0; tries < 40 && !fetchedReplies; tries++) await wait(50);
		assert.equal(fetchedReplies, 1);
		assert.equal(await view.getByText('Reply a6').count(), 0);
		await view.getByRole('button', { name: 'Show more' }).click();
		await view.getByText('Reply a6').waitFor();
		assert.equal(new URL(page.url()).pathname, postPath('post-0'));
		assert.equal(fetchedReplies, 1);
		assert.ok((await left('a5')) > (await left('a4')));

		// The other view, for this thread only.
		const toggle = page.getByRole('button', { name: 'Nest replies' });
		assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
		await toggle.click();
		assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
		// Only the first answer at each step is left, in the same place as before.
		await view.getByText('Reply b3').waitFor({ state: 'detached' });
		assert.equal(await view.getByText('Reply b2').count(), 1);
		assert.equal(await left('b2'), await left('b1'));
		assert.equal(await left('a4'), await left('a1'));
		await page.screenshot({ path: '/tmp/atmo-interactions-thread-linear.png' });
		assert.equal(
			await page.evaluate(
				() => JSON.parse(localStorage.getItem('atmo-social:settings') ?? '{}').threadView
			),
			undefined
		);
		// Enter on a reply in focus opens it through the time in its author line.
		await view.locator('article[data-post-uri$="/a2"]').evaluate((node) => {
			node.tabIndex = -1;
			node.focus();
		});
		await page.keyboard.press('Enter');
		await page.waitForURL('**/post/a2');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a straight conversation reads on in place', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const reply = (id, count) => ({ ...post(id, `Reply ${id}`), replyCount: count });
		const nodes = (from, to, tail) => {
			let node = tail;
			for (let index = to; index >= from; index--)
				node = threadNode(
					reply(`c${index}`, index === to && !tail ? 1 : 1),
					node ? [node] : undefined
				);
			return node;
		};
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) => {
			const uri = new URL(route.request().url()).searchParams.get('uri');
			if (uri.endsWith('/c6'))
				return fulfillJson(route, {
					thread: threadNode(reply('c6', 1), [threadNode(reply('c7', 0), [])])
				});
			// A second reply answered twice, so that the two views differ.
			const fork = threadNode(reply('d1', 2), [
				threadNode(reply('d2', 0), []),
				threadNode(reply('d3', 0), [])
			]);
			return fulfillJson(route, { thread: threadNode(posts[0], [nodes(1, 6), fork]) });
		});
		await page.evaluate(() =>
			localStorage.setItem('atmo-social:settings', JSON.stringify({ threadView: 'linear' }))
		);
		await page.evaluate(async () => {
			const { saveSettings } = await import(
				performance
					.getEntriesByType('resource')
					.map((r) => r.name)
					.find((url) => new URL(url).pathname === '/src/lib/state/ui.svelte.ts')
			);
			saveSettings({ threadView: 'linear' });
		});
		await homeLink(page).click();
		const view = page.locator('[data-thread-view]');
		await view.getByText('Reply c5').waitFor();
		assert.equal(await view.getByText('Reply c6').count(), 0);
		await view.getByRole('button', { name: 'Show more' }).click();
		// One press brings the rest, including what had to be fetched.
		await view.getByText('Reply c6').waitFor();
		await view.getByText('Reply c7').waitFor();
		assert.equal(await view.getByRole('button', { name: 'Show more' }).count(), 0);
		assert.equal(new URL(page.url()).pathname, postPath('post-0'));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a thread without branches looks the same either way and offers no switch', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const reply = (id, count) => ({ ...post(id, `Reply ${id}`), replyCount: count });
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) =>
			fulfillJson(route, {
				thread: threadNode(posts[0], [
					threadNode(reply('e1', 1), [threadNode(reply('e2', 0), [])]),
					threadNode(reply('e3', 0), [])
				])
			})
		);
		const shown = async (threadView) => {
			await page.evaluate(async (threadView) => {
				const { saveSettings } = await import(
					performance
						.getEntriesByType('resource')
						.map((r) => r.name)
						.find((url) => new URL(url).pathname === '/src/lib/state/ui.svelte.ts')
				);
				saveSettings({ threadView });
			}, threadView);
			return page.locator('[data-thread-view]').evaluate((node) => node.innerHTML);
		};
		await homeLink(page).click();
		await page.locator('[data-thread-view]').getByText('Reply e3').waitFor();
		assert.equal(await page.getByRole('button', { name: 'Nest replies' }).count(), 0);
		assert.equal(await shown('linear'), await shown('tree'));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test("an author's thread reads as one post, with replies linked per part", async () => {
	const { browser, page, errors } = await open({ signedIn: true, mobile: true });
	try {
		const parts = [
			{ ...posts[0], replyCount: 1 },
			{ ...post('part-2', 'The second part'), replyCount: 3 },
			{ ...post('part-3', 'The third part'), replyCount: 0 }
		];
		const anchors = [];
		await page.route(/\/xrpc\/app\.bsky\.unspecced\.getPostThreadV2/, (route) => {
			const params = new URL(route.request().url()).searchParams;
			if (params.get('anchor').endsWith('/post-0')) anchors.push(params.get('anchor'));
			return fulfillJson(route, {
				thread: parts.map((view, index) => ({
					uri: view.uri,
					depth: index,
					value: {
						$type: 'app.bsky.unspecced.defs#threadItemPost',
						post: view,
						opThreadPostIndex: index + 1,
						opThreadPostCount: 3
					}
				}))
			});
		});
		await homeLink(page).click();
		const box = (control) => control.evaluate((node) => node.getBoundingClientRect().toJSON());
		const enter = page.getByRole('link', { name: 'Read thread' });
		const entered = await box(enter);
		await enter.click();
		await page.waitForURL('**/post/post-0/thread');
		const reader = page.locator('[data-thread-reader]');
		await reader.getByText('The third part').waitFor();
		assert.deepEqual(anchors, [posts[0].uri, posts[0].uri], 'numbering and reader use the DID');
		// The same control, in the same place, leaves the reader again.
		const leave = page.getByRole('button', { name: 'Read thread' });
		assert.equal(await leave.getAttribute('aria-pressed'), 'true');
		assert.deepEqual(await box(leave), entered);
		await leave.click();
		await page.waitForURL('**/post/post-0');
		await page.locator('[data-thread-focus] article').waitFor();
		await page.getByRole('link', { name: 'Read thread' }).click();
		await page.waitForURL('**/post/post-0/thread');
		await reader.getByText('The third part').waitFor();
		await page.screenshot({ path: '/tmp/atmo-interactions-thread-reader.png' });
		assert.equal(await reader.getByRole('button', { name: /Like|Repost/ }).count(), 0);
		// Only the part answered by someone else links to its replies.
		assert.equal(await reader.getByRole('link', { name: /repl(y|ies)$/ }).count(), 1);
		// It sits on the last line of its part, not under it.
		const lines = await reader.getByRole('link', { name: '2 replies' }).evaluate((link) => {
			const text = link.closest('p').getBoundingClientRect();
			const box = link.getBoundingClientRect();
			return { inside: box.bottom <= text.bottom + 1, right: box.left > text.left };
		});
		assert.deepEqual(lines, { inside: true, right: true });
		await reader.getByRole('link', { name: '2 replies' }).click();
		await page.waitForURL('**/post/part-2');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a restored feed keeps its posts until it is refreshed, and offers nothing meanwhile', async () => {
	const { browser, page, errors } = await open();
	try {
		const first = page.locator('[data-home-view] article').first();
		await first.getByText('Post post-0').waitFor();
		await wait(300);
		await page.route(/\/xrpc\/app\.bsky\.feed\.getFeed\b/, (route) => {
			const cursor = new URL(route.request().url()).searchParams.get('cursor');
			if (cursor) return route.fallback();
			return fulfillJson(route, {
				feed: [post('fresh', 'A newer post'), ...posts.slice(0, 29)].map((post) => ({ post })),
				cursor: '29'
			});
		});
		const fresh = page.waitForResponse(
			(response) =>
				/app\.bsky\.feed\.getFeed\b/.test(response.url()) && !/cursor=/.test(response.url())
		);
		await page.reload();
		await fresh;
		await wait(600);
		assert.equal(await page.getByText('A newer post').count(), 0);
		assert.equal(await page.getByRole('button', { name: 'New posts' }).count(), 0);
		await first.getByText('Post post-0').waitFor();
		// The restored list goes on from where it ended.
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		await page.locator('[data-home-view] article[data-post-uri$="/post-45"]').waitFor();
		assert.equal(await page.getByText('A newer post').count(), 0);
		// Choosing Home again refreshes the feed, as pulling it down does on a phone.
		await page.getByRole('link', { name: 'Home', exact: true }).click();
		await first.getByText('A newer post').waitFor();
		assert.equal(await page.evaluate(() => scrollY), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('only the reader hides the bottom bar, and reopening the app brings it back', async () => {
	const { browser, page, errors } = await open({ mobile: true });
	try {
		await page.locator('[data-home-view] article').first().waitFor();
		const bar = page.getByRole('navigation', { name: 'Navigation' });
		const hidden = () => bar.evaluate((node) => node.inert);
		await wait(400);
		// The page moving by itself, e.g. a position being restored in steps.
		for (const top of [300, 700, 1100]) {
			await page.evaluate((top) => scrollTo(0, top), top);
			await wait(60);
		}
		assert.equal(await hidden(), false);
		await page.mouse.move(200, 400);
		for (let index = 0; index < 4; index++) {
			await page.mouse.wheel(0, 120);
			await wait(60);
		}
		assert.equal(await hidden(), true);
		// Content growing above the reader carries the page along; the bar stays as it is.
		await page.mouse.wheel(0, -120);
		await wait(100);
		assert.equal(await hidden(), false);
		const grownFrom = await page.evaluate(() => scrollY);
		for (let index = 0; index < 3; index++) {
			await page.evaluate(() => {
				const spacer = document.createElement('div');
				spacer.style.height = '60px';
				document.querySelector('main').prepend(spacer);
			});
			await wait(60);
		}
		// The browser kept the reader's place by scrolling on.
		assert.equal((await page.evaluate(() => scrollY)) - grownFrom, 180);
		assert.equal(await hidden(), false);
		for (let index = 0; index < 4; index++) {
			await page.mouse.wheel(0, 120);
			await wait(60);
		}
		assert.equal(await hidden(), true);
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		assert.equal(await hidden(), false);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('search filters are picked from the list, marked in the field and sent as parameters', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.getByRole('link', { name: 'Search', exact: true }).click();
		const box = page.getByRole('combobox', { name: 'Search' });
		const option = (name) => page.getByRole('option', { name, exact: true });
		await box.click();
		await box.pressSequentially('cats ');
		// Toggles stay open for another, and one of a pair replaces the other.
		await option('With media').click();
		await option('With video').click();
		assert.equal(await option('With video').getAttribute('aria-selected'), 'true');
		assert.equal(await box.inputValue(), 'cats has:video ');
		// A filter name waits for its value; the first suggestion completes it.
		await option('From…').click();
		await box.pressSequentially('aut');
		await page.getByRole('option', { name: /author\.test/ }).waitFor();
		await box.press('Enter');
		assert.equal(await box.inputValue(), 'cats has:video from:author.test ');
		// Keyboard only: a filter by name, then a value by arrow.
		await box.pressSequentially('sin');
		await box.press('Tab');
		await box.press('ArrowDown');
		await box.press('Enter');
		assert.match(await box.inputValue(), /since:\d{4}-\d{2}-\d{2} $/);
		// An unfinished filter is plain text: not marked, and searched for as written.
		await box.pressSequentially('lang:');
		const marked = () =>
			page
				.locator('form[role=search] span.action')
				.evaluateAll((all) => all.map((el) => el.textContent));
		assert.deepEqual((await marked()).slice(0, 2), ['has:video', 'from:author.test']);
		assert.equal((await marked()).length, 3);
		await box.press('Escape');
		await box.press('Enter');
		await page.locator('[role=tabpanel] article').first().waitFor();
		const sent = new URLSearchParams(state.searches.at(-1));
		assert.equal(sent.get('query'), 'cats lang:');
		assert.equal(sent.get('hasVideo'), 'true');
		assert.equal(sent.get('hasMedia'), null);
		assert.equal(sent.get('authors'), 'author.test');
		assert.equal(sent.get('allTime'), 'true');
		assert.ok(!Number.isNaN(Date.parse(sent.get('since'))));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('searches and accounts opened from search are kept, offered again and removable', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const nav = page.getByRole('link', { name: 'Search', exact: true });
		const box = page.getByRole('combobox', { name: 'Search' });
		await nav.click();
		await box.click();
		await box.pressSequentially('cats has:video');
		await box.press('Enter');
		await page.locator('[role=tabpanel] article').first().waitFor();
		const recent = page.locator('section', { has: page.getByRole('heading', { name: 'Recent' }) });
		const profile = 'a[href="/profile/author.test"]';
		// An account opened from the People results. Links are followed on mouse press and
		// are gone before a click arrives, so the press alone must count.
		await page.getByRole('tab', { name: 'People' }).click();
		await page
			.locator(`[role=tabpanel] ${profile}`)
			.first()
			.dispatchEvent('mousedown', { button: 0 });
		await page.waitForURL('**/profile/author.test');
		await nav.click();
		await recent.locator(profile).waitFor();
		await recent.getByRole('button', { name: 'Remove Author' }).click();
		// And one opened from the suggestions.
		await box.fill('aut');
		await page
			.getByRole('option', { name: /author\.test/ })
			.dispatchEvent('mousedown', { button: 0 });
		await page.waitForURL('**/profile/author.test');
		await nav.click();
		await recent.locator(profile).waitFor();
		assert.equal(await recent.locator('a[href^="/search?q="]').innerText(), 'cats has:video');
		// Offered while typing its beginning, and after `from:` before anything is typed.
		await box.click();
		await box.pressSequentially('ca');
		await page.getByRole('option', { name: 'cats has:video', exact: true }).click();
		await page.waitForURL('**/search?q=cats%20has%3Avideo');
		await box.fill('from:');
		await page.getByRole('option', { name: /author\.test/ }).waitFor();
		// Kept in this browser, under the account.
		const stored = await page.evaluate(() =>
			JSON.parse(localStorage.getItem('atmo-social:recent-searches'))
		);
		assert.deepEqual(stored['did:plc:me'].queries, ['cats has:video']);
		assert.equal(stored['did:plc:me'].people[0].did, 'did:plc:author');
		await box.fill('');
		await box.press('Enter');
		await recent.getByRole('button', { name: 'Remove Author' }).click();
		assert.equal(await recent.locator('a[href="/profile/author.test"]').count(), 0);
		await recent.getByRole('button', { name: 'Clear', exact: true }).click();
		assert.equal(await recent.count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a reply is written under its post on a wide screen, and in the dialog on a small one', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		const row = page.locator('[data-home-view] article', { hasText: 'Post post-2' }).first();
		await row.getByRole('button', { name: /^Reply/ }).click();
		const field = row.locator('[data-inline-reply]');
		const text = field.getByRole('combobox', { name: 'Post text', exact: true });
		await text.fill('Right here');
		// The wheel over the open field scrolls the page.
		const box = await text.boundingBox();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		const top = await page.evaluate(() => scrollY);
		await page.mouse.wheel(0, 300);
		await page.waitForFunction((top) => scrollY > top + 200, top, { timeout: 3000 });
		assert.equal(await page.getByRole('dialog').count(), 0);
		// Writing in the field does not open the post it is under.
		assert.equal(new URL(page.url()).pathname, '/');
		await field.getByRole('button', { name: 'Reply', exact: true }).click();
		await field.waitFor({ state: 'detached' });
		assert.equal(state.writes.length, 1);
		assert.equal(state.writes[0].record.text, 'Right here');
		assert.equal(state.writes[0].record.reply.parent.uri, posts[2].uri);
		// Another post's field takes the place of one left open.
		await row.getByRole('button', { name: /^Reply/ }).click();
		const other = page.locator('[data-home-view] article', { hasText: 'Post post-3' }).first();
		await other.getByRole('button', { name: /^Reply/ }).click();
		await other.locator('[data-inline-reply]').waitFor();
		assert.equal(await page.locator('[data-inline-reply]').count(), 1);
		await page.screenshot({ path: '/tmp/atmo-interactions-inline-reply.png' });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
	const small = await open({ signedIn: true, mobile: true });
	try {
		const row = small.page.locator('[data-home-view] article', { hasText: 'Post post-2' }).first();
		await row.getByRole('button', { name: /^Reply/ }).click();
		await small.page.getByRole('dialog', { name: 'Reply', exact: true }).waitFor();
		assert.equal(await small.page.locator('[data-inline-reply]').count(), 0);
		assert.deepEqual(small.errors, []);
	} finally {
		await small.browser.close();
	}
});

test('the keyboard moves between posts and acts on the one in focus', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		const focusedPost = () =>
			page.evaluate(() => document.activeElement?.getAttribute('data-post-uri'));
		await page.keyboard.press('j');
		assert.equal(await focusedPost(), posts[0].uri);
		await page.keyboard.press('j');
		await page.keyboard.press('j');
		await page.keyboard.press('k');
		assert.equal(await focusedPost(), posts[1].uri);
		// The post moved to rests under the top bar, not behind it.
		const top = await page.evaluate(() => document.activeElement.getBoundingClientRect().top);
		assert.ok(top >= 0 && top < 120, `post at ${top}`);
		await page.keyboard.press('l');
		await page.waitForFunction(() => document.activeElement.querySelector('[aria-pressed=true]'));
		assert.equal(state.writes[0].collection, 'app.bsky.feed.like');
		assert.equal(state.writes[0].record.subject.uri, posts[1].uri);
		// R opens the reply field; typing there is typing, not shortcuts.
		await page.keyboard.press('r');
		const field = page.locator('[data-inline-reply]');
		await field.getByRole('combobox', { name: 'Post text', exact: true }).waitFor();
		await page.keyboard.type('jkl?');
		assert.equal(state.writes.length, 1);
		assert.equal(await field.getByRole('combobox').innerText(), 'jkl?');
		await field.getByRole('button', { name: 'Cancel' }).click();
		await page.getByRole('button', { name: 'Discard', exact: true }).click();
		await field.waitFor({ state: 'detached' });
		// The list of shortcuts, and that nothing behind it takes keys meanwhile.
		await page.locator('[data-home-view] article').nth(1).focus();
		await page.keyboard.press('?');
		const list = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
		await list.waitFor();
		await page.screenshot({ path: '/tmp/atmo-interactions-shortcuts.png' });
		await page.keyboard.press('l');
		assert.equal(state.writes.length, 1);
		await page.keyboard.press('Escape');
		await list.waitFor({ state: 'hidden' });
		await page.locator('[data-home-view] article').nth(1).focus();
		await page.keyboard.press('/');
		await page.waitForURL('**/search');
		await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'combobox');
		await page.keyboard.type('n/');
		assert.equal(await page.getByRole('combobox', { name: /Search/ }).inputValue(), 'n/');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('resting on a name shows who it is, and a press puts the card away', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		await page.route(/\/xrpc\/app\.bsky\.actor\.getProfile\b/, (route) =>
			route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					...author,
					description: 'Writes test posts. See @me.test',
					followersCount: 1200,
					followsCount: 34,
					viewer: { followedBy: 'at://did:plc:author/app.bsky.graph.follow/1' }
				})
			})
		);
		const name = page.locator('[data-home-view] article a[href="/profile/author.test"]').nth(1);
		const card = page.locator('[data-hover-card]');
		// Passing over a name opens nothing.
		await name.hover();
		await page.mouse.move(5, 5);
		await wait(700);
		assert.equal(await card.count(), 0);
		await name.hover();
		await card.waitFor();
		assert.match(await card.innerText(), /Author[\s\S]*@author\.test[\s\S]*1\.2K\s+followers/);
		await card.getByRole('button', { name: 'Follow back', exact: true }).waitFor();
		const [link, box] = await Promise.all([name.boundingBox(), card.boundingBox()]);
		assert.ok(box.y >= link.y + link.height && box.x + box.width <= 1200, 'card under the name');
		await page.screenshot({ path: '/tmp/atmo-interactions-hover-card.png' });
		// The pointer can move onto the card, whose own links open no second card.
		await card.getByRole('button', { name: 'Follow back' }).hover();
		await wait(400);
		assert.equal(await card.count(), 1);
		await page.mouse.move(5, 5);
		await card.waitFor({ state: 'detached' });
		await name.hover();
		await card.waitFor();
		await page.mouse.wheel(0, 200);
		await card.waitFor({ state: 'detached' });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a thread author hides a reply for everyone and takes their post out of a quote', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		const mine = { ...post('mine', 'My thread'), uri: `at://${me.did}/app.bsky.feed.post/mine` };
		mine.author = me;
		const reply = (id, text, extra = {}) => {
			const view = post(id, text);
			view.record.reply = { root: { uri: mine.uri, cid: mine.cid }, parent: mine };
			return { ...view, ...extra };
		};
		const quoting = reply('quoting', 'Look at this', {
			embed: {
				$type: 'app.bsky.embed.record#view',
				record: {
					$type: 'app.bsky.embed.record#viewRecord',
					uri: mine.uri,
					cid: mine.cid,
					author: me,
					value: mine.record,
					indexedAt: date
				}
			}
		});
		const node = (view, replies = []) => ({
			$type: 'app.bsky.feed.defs#threadViewPost',
			post: view,
			replies
		});
		// The thread's rules already hide one reply, and limit who may answer.
		mine.threadgate = {
			record: {
				$type: 'app.bsky.feed.threadgate',
				post: mine.uri,
				allow: [],
				hiddenReplies: [`at://${author.did}/app.bsky.feed.post/hidden`],
				createdAt: date
			}
		};
		const records = {
			'app.bsky.feed.threadgate': { value: mine.threadgate.record, cid: 'bafygate' }
		};
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) =>
			route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					thread: node(mine, [
						node(reply('rude', 'A rude reply')),
						node(reply('hidden', 'Hidden earlier')),
						node(quoting)
					])
				})
			})
		);
		await page.route(
			/\/xrpc\/com\.atproto\.repo\.(getRecord|putRecord|deleteRecord)\b/,
			(route) => {
				const url = new URL(route.request().url());
				const json = (body, status = 200) =>
					route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
				if (url.pathname.endsWith('getRecord')) {
					const found = records[url.searchParams.get('collection')];
					return found
						? json({ uri: 'at://x', ...found })
						: json({ error: 'RecordNotFound', message: 'none' }, 400);
				}
				const input = route.request().postDataJSON();
				state.writes.push({ ...input, method: url.pathname.split('.').at(-1) });
				return json({ uri: 'at://x', cid: 'bafynew' });
			}
		);
		await homeLink(page).click();
		const tree = page.locator('[data-thread-view]');
		await tree.getByText('A rude reply').waitFor();
		// A reply hidden before is out of the thread until asked for.
		assert.equal(await tree.getByText('Hidden earlier').count(), 0);
		const more = (text) =>
			tree.locator('article', { hasText: text }).getByRole('button', { name: 'More' });
		await more('A rude reply').click();
		await page.getByRole('menuitem', { name: 'Hide reply for everyone' }).click();
		await tree.getByText('A rude reply').waitFor({ state: 'detached' });
		const gate = state.writes.at(-1);
		assert.equal(gate.method, 'putRecord');
		assert.equal(gate.collection, 'app.bsky.feed.threadgate');
		assert.equal(gate.rkey, 'mine');
		assert.equal(gate.swapRecord, 'bafygate');
		// Who may reply stays as it was; the reply joins the one hidden before.
		assert.deepEqual(gate.record.allow, []);
		assert.deepEqual(gate.record.hiddenReplies, [
			`at://${author.did}/app.bsky.feed.post/hidden`,
			`at://${author.did}/app.bsky.feed.post/rude`
		]);
		await page.getByRole('button', { name: 'Show 2 hidden replies' }).click();
		await tree.getByText('Hidden earlier').waitFor();
		assert.equal(await tree.getByText("Hidden by the thread's author").count(), 2);
		await page.screenshot({ path: '/tmp/atmo-interactions-hidden-replies.png' });

		// A post of mine, quoted: taken out, with a gate made for it, then put back.
		await more('Look at this').click();
		await page.getByRole('menuitem', { name: 'Remove my post from this quote' }).click();
		await tree
			.locator('article', { hasText: 'Look at this' })
			.getByText('Removed by author')
			.waitFor();
		const postgate = state.writes.at(-1);
		assert.equal(postgate.collection, 'app.bsky.feed.postgate');
		assert.equal(postgate.rkey, 'mine');
		assert.equal(postgate.record.post, mine.uri);
		assert.deepEqual(postgate.record.detachedEmbeddingUris, [quoting.uri]);
		records['app.bsky.feed.postgate'] = { value: postgate.record, cid: 'bafypostgate' };
		await more('Look at this').click();
		await page.getByRole('menuitem', { name: 'Put my post back in this quote' }).click();
		await tree.locator('article', { hasText: 'Look at this' }).getByText('My thread').waitFor();
		// With nothing left to say, the gate is deleted, not left empty.
		assert.equal(state.writes.at(-1).method, 'deleteRecord');
		assert.equal(state.writes.at(-1).swapRecord, 'bafypostgate');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a followed account offers notifications for its posts', async () => {
	const following = { following: 'at://did:plc:me/app.bsky.graph.follow/1' };
	// Each case in a session of its own: a profile just read is not asked for again.
	async function visit(viewer, allowSubscriptions, check) {
		const { browser, page, errors } = await open({ signedIn: true });
		try {
			const sent = [];
			await page.route(/\/xrpc\/app\.bsky\.actor\.getProfile\b/, (route) =>
				route.fulfill({
					contentType: 'application/json',
					body: JSON.stringify({
						...author,
						followersCount: 3,
						followsCount: 2,
						postsCount: 1,
						associated: { activitySubscription: { allowSubscriptions } },
						viewer
					})
				})
			);
			await page.route(/\/xrpc\/app\.bsky\.notification\.putActivitySubscription\b/, (route) => {
				sent.push(route.request().postDataJSON());
				return route.fulfill({ contentType: 'application/json', body: JSON.stringify(sent[0]) });
			});
			await page.locator('[data-home-view] article a[href="/profile/author.test"]').nth(1).click();
			const header = page.getByRole('region', { name: 'Profile' });
			await header.getByText('3 followers').waitFor();
			await check(page, header.getByRole('button', { name: /^Post notifications/ }), sent);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
	// Not for someone you do not follow, nor where they allow only those they follow back.
	await visit({}, 'followers', async (page, bell) => assert.equal(await bell.count(), 0));
	await visit(following, 'mutuals', async (page, bell) => assert.equal(await bell.count(), 0));
	await visit(following, 'followers', async (page, bell, sent) => {
		await bell.click();
		await page.getByRole('menuitem', { name: 'Posts and replies' }).click();
		await page.getByRole('button', { name: 'Post notifications on' }).waitFor();
		assert.deepEqual(sent, [
			{ subject: author.did, activitySubscription: { post: true, reply: true } }
		]);
		await page.screenshot({ path: '/tmp/atmo-interactions-bell.png' });
	});
});

test('a photo is uploaded without its location, camera and time', async () => {
	const { default: sharp } = await import('sharp');
	const photo = (orientation) =>
		sharp({ create: { width: 40, height: 20, channels: 3, background: '#39c' } })
			.jpeg()
			.withMetadata({ orientation })
			.withExif({ IFD0: { Copyright: 'SECRET-OWNER', Make: 'SECRET-CAMERA' } })
			.toBuffer();
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		const uploads = [];
		await page.route(/\/xrpc\/com\.atproto\.repo\.uploadBlob\b/, (route) => {
			uploads.push(route.request().postDataBuffer());
			return route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					blob: {
						$type: 'blob',
						ref: { $link: 'bafkreiblob' },
						mimeType: 'image/jpeg',
						size: uploads.at(-1).length
					}
				})
			});
		});
		const upright = await photo(1);
		const sideways = await photo(6);
		assert.ok(upright.includes('SECRET-OWNER') && sideways.includes('SECRET-CAMERA'));
		await page.getByRole('button', { name: 'New post', exact: true }).first().click();
		const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
		await dialog.locator('input[type=file][accept="image/*"]').setInputFiles([
			{ name: 'upright.jpg', mimeType: 'image/jpeg', buffer: upright },
			{ name: 'sideways.jpg', mimeType: 'image/jpeg', buffer: sideways }
		]);
		await dialog.getByRole('button', { name: 'Post', exact: true }).click();
		await dialog.waitFor({ state: 'hidden' });
		assert.equal(uploads.length, 2);
		for (const upload of uploads) assert.equal(upload.includes('SECRET'), false);
		// The upright one is the same picture, only its notes cut out.
		const [first, second] = await Promise.all(uploads.map((upload) => sharp(upload).metadata()));
		assert.ok(uploads[0].length < upright.length);
		assert.deepEqual([first.width, first.height, first.orientation], [40, 20, undefined]);
		// The other was shown turned by its notes, so it is redrawn that way.
		assert.deepEqual([second.width, second.height, second.orientation], [20, 40, undefined]);
		const [first$, second$] = state.writes[0].record.embed.images;
		assert.deepEqual(first$.aspectRatio, { width: 40, height: 20 });
		assert.deepEqual(second$.aspectRatio, { width: 20, height: 40 });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a small picture fills the window when opened', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="teal"/></svg>')}`;
		await page.evaluate(async (src) => {
			const module = performance
				.getEntriesByType('resource')
				.map((entry) => entry.name)
				.find((url) => new URL(url).pathname === '/src/lib/state/ui.svelte.ts');
			(await import(module)).showPhotos([{ src, width: 120, height: 80 }]);
		}, src);
		const image = page.locator('[data-lightbox-slide] img');
		await image.waitFor();
		const drawn = await image.evaluate((img) => {
			const box = img.getBoundingClientRect();
			const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
			return [Math.round(img.naturalWidth * scale), Math.round(img.naturalHeight * scale)];
		});
		// 3:2 in a 1200×900 window: as wide as the window, its shape kept.
		assert.deepEqual(drawn, [1200, 800]);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a thread ends with room under its last reply, and under a reply being written', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const node = (view, replies = []) => ({
			$type: 'app.bsky.feed.defs#threadViewPost',
			post: view,
			replies
		});
		const replies = Array.from({ length: 12 }, (_, index) => node(post(`reply-${index}`)));
		// The first post has replies; the second has none.
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) => {
			const first = new URL(route.request().url()).searchParams.get('uri').endsWith('/post-0');
			return route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({ thread: first ? node(posts[0], replies) : node(posts[1]) })
			});
		});
		/** Space between the end of what is shown and the end of the page, scrolled to the end. */
		const room = (selector) =>
			page.evaluate((selector) => {
				scrollTo(0, document.documentElement.scrollHeight);
				const last = [...document.querySelectorAll(selector)].at(-1);
				return (
					document.documentElement.scrollHeight - scrollY - last.getBoundingClientRect().bottom
				);
			}, selector);
		await homeLink(page).click();
		await page.locator('[data-thread-view]').getByText('Post reply-11').waitFor();
		assert.ok((await room('[data-thread-view] article')) >= 90, 'room under the last reply');
		// A post nobody has answered, with its reply field open and taller than the window.
		await page.setViewportSize({ width: 1200, height: 420 });
		await page.getByRole('link', { name: 'Home', exact: true }).click();
		await homeLink(page, 'post-1').click();
		await page.getByRole('button', { name: /Write your reply/ }).click();
		await page.locator('[data-inline-reply]').waitFor();
		assert.ok((await room('[data-inline-reply]')) >= 90, 'room under the reply field');
		await page.screenshot({ path: '/tmp/atmo-interactions-thread-end.png' });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the top bar is back whenever Home is at its top, and Profile is marked on any profile', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		await page.evaluate(async () => {
			const load = (path) =>
				import(
					performance
						.getEntriesByType('resource')
						.map((entry) => entry.name)
						.find((url) => new URL(url).pathname === path)
				);
			const { session } = await load('/src/lib/state/session.svelte.ts');
			const { parsePrefs } = await load('/src/lib/state/prefs.ts');
			// A second feed, so that Home has its bar of tabs.
			session.prefs = parsePrefs([
				{
					$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
					items: [
						{ id: 'timeline', type: 'timeline', value: 'following', pinned: true },
						{
							id: 'other',
							type: 'feed',
							value: 'at://did:plc:author/app.bsky.feed.generator/other',
							pinned: true
						}
					]
				}
			]);
		});
		const bar = page.locator('[data-top-bar]');
		await bar.waitFor();
		const gone = () => bar.evaluate((node) => node.inert);
		const read = async () => {
			await page.mouse.move(600, 400);
			for (let index = 0; index < 5; index++) {
				await page.mouse.wheel(0, 150);
				await wait(60);
			}
		};
		await wait(400);
		await read();
		assert.equal(await gone(), true);
		// Choosing Home again goes to the top without the reader scrolling there.
		await page.getByRole('link', { name: 'Home', exact: true }).click();
		await page.waitForFunction(() => scrollY === 0);
		await wait(300);
		assert.equal(await gone(), false);
		// So does coming back to a Home that was left at its top with the bars away.
		await read();
		await page.evaluate(() => scrollTo(0, 0));
		await wait(300);
		assert.equal(await gone(), false);

		const profile = page.getByRole('navigation').getByRole('link', { name: 'Profile' });
		const marked = () => profile.getAttribute('aria-current');
		assert.equal(await marked(), null);
		await page.locator('[data-home-view] article a[href="/profile/author.test"]').nth(1).click();
		await page.waitForURL('**/profile/author.test');
		assert.equal(await marked(), 'page');
		// A post is not a profile, though its address is under one.
		await page.goBack();
		await homeLink(page).click();
		await page.waitForURL('**/post/post-0');
		assert.equal(await marked(), null);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('on a phone the menu opens from the top bar or a swipe, a pull refreshes, and a photo is pulled away', async () => {
	const { browser, page, state, errors } = await open({
		signedIn: true,
		mobile: true,
		touch: true
	});
	try {
		const cdp = await page.context().newCDPSession(page);
		const send = (type, points) =>
			cdp.send('Input.dispatchTouchEvent', {
				type,
				touchPoints: points.map(([x, y]) => ({ x, y }))
			});
		const swipe = async (from, to) => {
			await send('touchStart', [from]);
			for (let step = 1; step <= 24; step++)
				await send('touchMove', [
					[from[0] + ((to[0] - from[0]) * step) / 24, from[1] + ((to[1] - from[1]) * step) / 24]
				]);
			await send('touchEnd', []);
		};
		// The bottom bar holds destinations only.
		const bar = page.getByRole('navigation', { name: 'Navigation' });
		assert.deepEqual(
			await bar.getByRole('link').evaluateAll((links) => links.map((link) => link.ariaLabel)),
			['Home', 'Notifications', 'Messages', 'Profile']
		);
		assert.equal(await bar.getByRole('button').count(), 0);

		const menu = page.getByRole('dialog', { name: 'Menu' });
		await page.locator('[data-top-bar]').getByRole('button', { name: 'Menu' }).tap();
		await menu.getByRole('link', { name: 'Settings' }).waitFor();
		await page.keyboard.press('Escape');
		await menu.waitFor({ state: 'detached' });

		// Up and down scrolls the feed and opens nothing.
		await swipe([200, 600], [205, 300]);
		assert.ok((await page.evaluate(() => scrollY)) > 100);
		assert.equal(await menu.count(), 0);
		// The feed coasts on for a moment after the finger lifts.
		await wait(1200);
		await page.evaluate(() => scrollTo(0, 0));

		await swipe([120, 500], [340, 508]);
		await menu.getByRole('link', { name: 'Mini-apps' }).waitFor();
		await swipe([370, 500], [140, 506]);
		await menu.waitFor({ state: 'detached' });
		// Top-level pages have the button too.
		await swipe([120, 500], [340, 508]);
		await menu.getByRole('link', { name: 'Search' }).tap();
		await page.locator('[data-page-header]').getByRole('button', { name: 'Menu' }).waitFor();
		await page.goBack();
		await page.locator('[data-home-view] article').first().waitFor();

		// In a post the swipe goes back, to Home as it was left, and opens no menu.
		const bars = async () => [
			await page.locator('[data-top-bar]').evaluate((node) => node.offsetHeight),
			0
		];
		const heights = await bars();
		await page.evaluate(() => scrollTo(0, 300));
		await wait(200);
		const left = await page.evaluate(() => scrollY);
		await page.locator('[data-home-view] article[data-post-uri$="/post-3"]').tap();
		await page.waitForURL('**/post/post-3');
		const header = page.locator('[data-page-header]');
		await header.getByRole('button', { name: 'Back' }).waitFor();
		heights[1] = await header.evaluate((node) => node.offsetHeight);
		// Both top bars are the same height.
		assert.equal(heights[0], heights[1]);
		await wait(400);
		await swipe([120, 500], [190, 504]);
		await wait(400);
		assert.equal(new URL(page.url()).pathname, postPath('post-3'));
		assert.equal(await menu.count(), 0);
		await swipe([120, 500], [340, 508]);
		await page.waitForURL((url) => url.pathname === '/');
		await wait(600);
		assert.equal(await menu.count(), 0);
		assert.equal(await page.evaluate(() => scrollY), left);
		assert.equal(
			await page.locator('main').evaluate((node) => node.getBoundingClientRect().left),
			0
		);
		// Back on Home it opens the menu again.
		await swipe([120, 500], [340, 508]);
		await menu.getByRole('link', { name: 'Mini-apps' }).waitFor();
		await page.keyboard.press('Escape');
		await menu.waitFor({ state: 'detached' });

		// Scrolled, a pull down is only scrolling; at the top it asks for the feed again.
		await page.evaluate(() => scrollTo(0, 400));
		const scrolled = state.firstPages;
		await swipe([200, 250], [206, 520]);
		await wait(1200);
		assert.equal(state.firstPages, scrolled);
		await page.evaluate(() => scrollTo(0, 0));
		const indicator = page.locator('[data-slot="pull-to-refresh"]');
		const before = state.firstPages;
		await swipe([200, 250], [204, 330]);
		await wait(300);
		assert.equal(state.firstPages, before);
		await swipe([200, 250], [206, 520]);
		await page.waitForFunction(
			() => document.querySelector('[data-slot="pull-to-refresh"]')?.dataset.state === 'idle'
		);
		assert.equal(state.firstPages, before + 1);
		assert.equal(await indicator.count(), 1);
		assert.equal((await page.locator('[data-home-view] article').count()) > 0, true);

		// A photo pulled down goes away.
		const src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="teal"/></svg>')}`;
		await page.evaluate(async (src) => {
			const module = performance
				.getEntriesByType('resource')
				.map((entry) => entry.name)
				.find((url) => new URL(url).pathname === '/src/lib/state/ui.svelte.ts');
			(await import(module)).showPhotos([{ src, width: 120, height: 80 }]);
		}, src);
		const image = page.locator('[data-lightbox-slide] img');
		await image.waitFor();
		await swipe([195, 380], [205, 620]);
		await image.waitFor({ state: 'detached' });
		assert.equal(await menu.count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a post quoted while writing shows no mini-app, and nothing opens under a modal', async () => {
	const { browser, page, errors } = await open({ signedIn: true, lead: tilePost });
	try {
		const play = page.getByRole('button', { name: /^Play mini-app/ });
		const row = page.locator(`[data-post-uri="${tilePost.uri}"]`);
		await row.locator('[data-tile]').waitFor();
		await play.waitFor();
		assert.equal(await play.count(), 1);
		// Quoted in the composer: who wrote it and what, with no card and nothing to start.
		await page.keyboard.press('j');
		// Q acts on the post in focus: wait for J to have moved there, under load too.
		await page.waitForFunction(
			(uri) => document.activeElement?.getAttribute('data-post-uri') === uri,
			tilePost.uri
		);
		await page.keyboard.press('q');
		const sheet = page.getByRole('dialog');
		await sheet.locator('[data-quote]').getByText('Try this').waitFor();
		assert.equal(await sheet.locator('[data-tile]').count(), 0);
		assert.equal(await sheet.getByRole('button', { name: /^Play/ }).count(), 0);
		await page.keyboard.press('Escape');
		await sheet.waitFor({ state: 'detached' });
		// A mini-app over the page is a modal dialog in the top layer: `?` must not open the
		// list of shortcuts underneath it.
		await page.evaluate(() => {
			const modal = document.createElement('dialog');
			modal.id = 'over';
			modal.innerHTML = '<button>Inside</button>';
			document.body.append(modal);
			modal.showModal();
		});
		await page.keyboard.press('?');
		await wait(300);
		assert.equal(await page.getByRole('dialog').filter({ hasText: 'New post' }).count(), 0);
		await page.evaluate(() => document.getElementById('over').remove());
		await page.keyboard.press('?');
		await page.getByRole('dialog').filter({ hasText: 'New post' }).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a tile post whose media is covered for good shows no picture on its card', async () => {
	const labelled = {
		...tilePost,
		uri: `at://${author.did}/app.bsky.feed.post/tile-porn`,
		labels: [
			{
				src: author.did,
				uri: `at://${author.did}/app.bsky.feed.post/tile-porn`,
				val: 'porn',
				cts: date
			}
		],
		embed: {
			...tilePost.embed,
			external: {
				...tilePost.embed.external,
				thumb: 'https://cdn.bsky.app/img/feed_thumbnail/plain/x/y'
			}
		}
	};
	const { browser, page, errors } = await open({
		path: `/profile/${author.handle}`,
		lead: labelled
	});
	try {
		const row = page.locator(`[data-post-uri="${labelled.uri}"]`);
		await row.locator('[data-tile]').waitFor();
		await row.getByText('Runs a mini-app by').waitFor();
		assert.equal(await row.locator('[data-tile] img').count(), 0);
		assert.equal(await row.getByRole('button', { name: 'Show' }).count(), 0);
		assert.equal(await row.getByRole('button', { name: /^Play mini-app/ }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

// An account's own mini-apps on its profile. The account's server, the DID directory and the
// image CDN are mocked; `getProfile` for the account answers as each test says.
const MODERATION = 'did:plc:ar7c4by46qjdydhdevvrndac';
// A blob address is base32: letters, and the digits 2 to 7.
const tileCid = (index) =>
	`bafkrei${[...String(index).padStart(4, '0')].map((digit) => 'abcdefghij'[digit]).join('')}${'a'.repeat(48)}`;
const tileRecord = (index, { picture = true, name = `Tile ${index}` } = {}) => ({
	uri: `at://${tileDid}/ing.dasl.masl/tile${index}`,
	value: {
		$type: 'ing.dasl.masl',
		tile: {
			name,
			description: 'A mini-app',
			resources: {
				'/': {
					src: { ref: { $link: tileCid(index + 5000) }, mimeType: 'text/html' },
					'content-type': 'text/html'
				},
				...(picture
					? { '/shot.png': { src: { ref: { $link: tileCid(index) }, mimeType: 'image/png' } } }
					: {})
			},
			...(picture ? { screenshots: [{ src: '/shot.png' }] } : {})
		}
	}
});
async function openTiles({ labels = [], records, mobile = false, profile = {} }) {
	const opened = await open({ mobile });
	const { page } = opened;
	const maker = { did: tileDid, handle: 'tiles.test', displayName: 'Tiles', labels };
	const tiles = {
		pictures: [],
		loader: [],
		listings: 0,
		profiles: 0,
		failListing: false,
		...profile
	};
	const json = (route, body, status = 200) =>
		route.fulfill({
			status,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*' },
			body: JSON.stringify(body)
		});
	// The page reads the account once. Whatever asks for it again is told it cannot be had:
	// the cards go by what the page knows.
	await page.route(
		/https:\/\/public\.api\.bsky\.app\/xrpc\/app\.bsky\.actor\.getProfile/,
		(route) =>
			tiles.profiles++ ? json(route, { error: 'InternalServerError' }, 500) : json(route, maker)
	);
	await page.route(/https:\/\/public\.api\.bsky\.app\/xrpc\/com\.atproto\.identity\./, (route) =>
		json(route, { did: tileDid })
	);
	await page.route(/^https:\/\/plc\.directory\//, (route) =>
		json(route, {
			id: tileDid,
			service: [
				{
					id: '#atproto_pds',
					type: 'AtprotoPersonalDataServer',
					serviceEndpoint: 'https://tiles.pds.example'
				}
			]
		})
	);
	await page.route(/^https:\/\/tiles\.pds\.example\//, (route) => {
		const url = new URL(route.request().url());
		if (url.pathname.endsWith('describeRepo'))
			return json(route, { did: tileDid, collections: ['ing.dasl.masl'] });
		if (url.pathname.endsWith('listRecords')) {
			tiles.listings++;
			return tiles.failListing ? json(route, {}, 502) : json(route, { records: tiles.records });
		}
		return json(route, {}, 404);
	});
	tiles.records = records;
	await page.route(/^https:\/\/cdn\.bsky\.app\/img\/feed_thumbnail\//, (route) => {
		tiles.pictures.push(route.request().url());
		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="191" height="100"/>'
		});
	});
	await page.route(/webtil\.es/, (route) => {
		tiles.loader.push(route.request().url());
		return route.abort();
	});
	await page.goto(`${base}/profile/tiles.test`);
	await page.getByRole('radio', { name: 'Mini-apps' }).click();
	return { ...opened, tiles };
}

for (const val of ['porn', '!hide'])
	test(`mini-apps of an account labelled ${val} ask for no picture and show none`, async () => {
		const { browser, page, tiles, errors } = await openTiles({
			labels: [{ src: MODERATION, uri: tileDid, val, cts: date }],
			records: Array.from({ length: 6 }, (_, index) => tileRecord(index))
		});
		try {
			const cards = page.locator('[data-tile-card]');
			await cards.nth(5).getByText('Tile 5').waitFor();
			// Long enough for a picture to have been asked for, had one been let through.
			await wait(800);
			assert.deepEqual(tiles.pictures, []);
			assert.equal(await cards.locator('img').count(), 0);
			assert.equal(await cards.getByRole('button', { name: 'Show' }).count(), 0);
			assert.equal(await page.getByRole('button', { name: /^Play mini-app/ }).count(), 0);
			assert.deepEqual(tiles.loader, []);
			// The account was not looked up a second time for its cards.
			assert.equal(tiles.profiles, 1);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});

test('a mini-app card in a post shows no picture until its author is known, nor when they cannot be', async () => {
	const pictured = {
		...tilePost,
		embed: {
			...tilePost.embed,
			external: {
				...tilePost.embed.external,
				thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${tileDid}/${tileCid(1)}@jpeg`
			}
		}
	};
	const { browser, page, errors } = await open({ lead: pictured });
	try {
		const pictures = [];
		await page.route(/^https:\/\/cdn\.bsky\.app\/img\/feed_thumbnail\//, (route) => {
			pictures.push(route.request().url());
			return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg/>' });
		});
		// The author's lookup is held, then fails.
		const gate = deferred();
		let asked = 0;
		await page.route(
			(url) => url.pathname.endsWith('app.bsky.actor.getProfile'),
			async (route) => {
				if (new URL(route.request().url()).searchParams.get('actor') !== tileDid)
					return route.fallback();
				asked++;
				await gate.promise;
				return route.fulfill({
					status: 500,
					contentType: 'application/json',
					body: JSON.stringify({ error: 'InternalServerError', message: 'Down' })
				});
			}
		);
		await page.reload();
		const card = page.locator(`[data-post-uri="${pictured.uri}"] [data-tile]`);
		await card.getByText('Pong').waitFor();
		await wait(600);
		assert.ok(asked > 0, 'the author was looked up');
		assert.deepEqual(pictures, []);
		assert.equal(await card.locator('img').count(), 0);
		// The picture's room is kept meanwhile, with nothing in it.
		const box = await card.getByRole('button', { name: /^Play mini-app/ }).boundingBox();
		assert.ok(Math.abs(box.width / box.height - 1.91) < 0.05, `held ${box.width}×${box.height}`);
		gate.resolve();
		await card.getByText('The author’s account is unavailable.').waitFor();
		await wait(300);
		assert.deepEqual(pictures, []);
		assert.equal(await card.locator('img').count(), 0);
		assert.deepEqual(
			errors.filter((error) => !/500/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

test('a mini-app card in a post does not grow when its author arrives', async () => {
	const pictured = {
		...tilePost,
		embed: {
			...tilePost.embed,
			external: {
				...tilePost.embed.external,
				thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${tileDid}/${tileCid(1)}@jpeg`
			}
		}
	};
	for (const mobile of [false, true]) {
		const { browser, page, errors } = await open({ lead: pictured, mobile });
		try {
			const pictures = [];
			await page.route(/^https:\/\/cdn\.bsky\.app\/img\/feed_thumbnail\//, (route) => {
				pictures.push(route.request().url());
				return route.fulfill({
					status: 200,
					contentType: 'image/svg+xml',
					body: '<svg xmlns="http://www.w3.org/2000/svg" width="191" height="100"/>'
				});
			});
			const gate = deferred();
			await page.route(
				(url) => url.pathname.endsWith('app.bsky.actor.getProfile'),
				async (route) => {
					if (new URL(route.request().url()).searchParams.get('actor') !== tileDid)
						return route.fallback();
					await gate.promise;
					return route.fulfill({
						status: 200,
						contentType: 'application/json',
						body: JSON.stringify({ did: tileDid, handle: 'tiles.test', labels: [] })
					});
				}
			);
			await page.reload();
			const card = page.locator(`[data-post-uri="${pictured.uri}"] [data-tile]`);
			const next = page.locator('[data-home-view] article[data-post-uri$="/post-0"]');
			await card.getByText('Pong').waitFor();
			await next.waitFor();
			await wait(500);
			const top = async () => Math.round((await next.boundingBox()).y);
			const before = { card: Math.round((await card.boundingBox()).height), next: await top() };
			assert.deepEqual(pictures, []);
			gate.resolve();
			await card.locator('img').waitFor();
			await wait(300);
			assert.equal(pictures.length, 1);
			// The name of the author replaces their address, which may wrap differently.
			const after = { card: Math.round((await card.boundingBox()).height), next: await top() };
			assert.ok(
				Math.abs(after.next - before.next) <= 24,
				`the next post moved from ${before.next} to ${after.next}`
			);
			assert.ok(Math.abs(after.card - before.card) <= 24, `${before.card} to ${after.card}`);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('mini-apps on a profile load pictures as cards come near, list a mini-app once, and can be retried', async () => {
	const records = [
		...Array.from({ length: 30 }, (_, index) => tileRecord(index)),
		tileRecord(30, { picture: false, name: 'No picture' }),
		// The first mini-app published again: the same start page under the same name.
		{ ...tileRecord(0), uri: `at://${tileDid}/ing.dasl.masl/again` }
	];
	const { browser, page, tiles, errors } = await openTiles({
		records,
		mobile: true,
		profile: { failListing: true }
	});
	try {
		// A listing that fails says so plainly, and can be tried again.
		await page.getByText('These mini-apps could not be loaded').waitFor();
		tiles.failListing = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		const cards = page.locator('[data-tile-card]');
		await cards.first().getByText('Tile 0').waitFor();
		await cards.first().locator('img').waitFor();
		await wait(600);
		// Many cards are in the page; only those near the window have asked for a picture.
		assert.ok((await cards.count()) >= 12);
		const early = tiles.pictures.length;
		assert.ok(early >= 1 && early <= 6, `${early} pictures asked for at first`);
		assert.equal(await cards.locator('img').count(), early);
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		await page.waitForFunction(
			(count) => document.querySelectorAll('[data-tile-card] img').length > count,
			early
		);
		// Every record once, the one without a picture among them.
		await page.getByText('No picture').waitFor();
		await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
		await wait(400);
		assert.equal(await cards.count(), 31);
		assert.equal(await cards.filter({ hasText: 'No picture' }).locator('img').count(), 0);
		assert.equal(new Set(tiles.pictures).size, tiles.pictures.length);
		// Nothing of a mini-app itself before Play.
		assert.deepEqual(tiles.loader, []);
		assert.deepEqual(
			errors.filter((error) => !/502/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

test('your events: the next ones first, a cancelled one marked, and Past set apart on a profile', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const day = 24 * 3600_000;
		const at = (offset) => new Date(Date.now() + offset).toISOString();
		const event = (rkey, name, startsAt, more = {}) => ({
			uri: `at://${author.did}/community.lexicon.calendar.event/${rkey}`,
			cid: 'bafyreievent',
			did: author.did,
			rkey,
			value: {
				$type: 'community.lexicon.calendar.event',
				name,
				startsAt,
				mode: 'community.lexicon.calendar.event#virtual',
				...more
			}
		});
		const answer = (status, about) => ({
			uri: `at://${me.did}/community.lexicon.calendar.rsvp/${about.rkey}`,
			did: me.did,
			rkey: about.rkey,
			value: {
				status: `community.lexicon.calendar.rsvp#${status}`,
				subject: { uri: about.uri, cid: about.cid }
			},
			event: about
		});
		const off = { status: 'community.lexicon.calendar.event#cancelled' };
		const records = [
			answer('going', event('later', 'Later meetup', at(9 * day))),
			answer('going', event('gone', 'Last week', at(-7 * day))),
			answer('going', event('off', 'Called off', at(2 * day), off)),
			answer('going', event('soon', 'Soon meetup', at(day))),
			answer('interested', event('maybe', 'Maybe meetup', at(3 * day))),
			// Started an hour ago and names no end: still on.
			answer('going', event('now', 'Under way', at(-3600_000)))
		];
		const answers = (page, actor) =>
			page.route(/^https:\/\/atmo\.rsvp\/xrpc\//, (route) => {
				const url = new URL(route.request().url());
				const body = url.pathname.endsWith('rsvp.atmo.rsvp.listRecords')
					? { records: url.searchParams.get('actor') === actor ? records : [] }
					: { records: [] };
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					headers: { 'access-control-allow-origin': '*' },
					body: JSON.stringify(body)
				});
			});
		await answers(page, me.did);
		await page.getByRole('link', { name: 'Events', exact: true }).first().click();
		const upcoming = page.locator('section[aria-labelledby="events-upcoming"]');
		await upcoming.getByText('Soon meetup').waitFor();
		const titles = (scope) =>
			scope
				.locator('a[href*="/event/"]')
				.evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute('href')))]);
		const href = (rkey) => `/profile/${encodeURIComponent(author.did)}/event/${rkey}`;
		// Soonest first, three at most; nothing called off, over, or only of interest.
		assert.deepEqual(await titles(upcoming), [href('now'), href('soon'), href('later')]);
		await page.getByText('Popular').waitFor();

		await upcoming.getByRole('link', { name: 'See all your events' }).click();
		const going = page.getByRole('tabpanel');
		await going.getByText('Called off').waitFor();
		assert.deepEqual(await titles(going), [href('now'), href('soon'), href('off'), href('later')]);
		assert.deepEqual(
			await going
				.locator('[data-event-off]')
				.allInnerTexts()
				.then((all) => all.length),
			1
		);
		await going
			.locator('[data-event-off="Cancelled"]')
			.getByText('Cancelled', { exact: true })
			.waitFor();
		await page.getByRole('tab', { name: 'Interested' }).click();
		assert.deepEqual(await titles(page.getByRole('tabpanel')), [href('maybe')]);
		await page.getByRole('tab', { name: 'Past' }).click();
		assert.deepEqual(await titles(page.getByRole('tabpanel')), [href('gone')]);

		assert.deepEqual(errors, []);

		// On a profile's Going tab the same answers are one list, with what is over set apart
		// under Past, and nothing called off.
		const other = await open({ path: `/profile/${author.handle}` });
		try {
			const json = (route, body) =>
				route.fulfill({
					status: 200,
					contentType: 'application/json',
					headers: { 'access-control-allow-origin': '*' },
					body: JSON.stringify(body)
				});
			await answers(other.page, author.did);
			await other.page.route(/^https:\/\/plc\.directory\//, (route) =>
				json(route, {
					service: [{ id: '#atproto_pds', serviceEndpoint: 'https://events.pds.example' }]
				})
			);
			await other.page.route(/^https:\/\/events\.pds\.example\//, (route) =>
				json(route, { collections: ['community.lexicon.calendar.rsvp'] })
			);
			await other.page.reload();
			await other.page.getByRole('radio', { name: 'Events' }).click();
			await other.page.getByRole('tab', { name: 'Going' }).click();
			const list = other.page.getByRole('tabpanel');
			await list.getByText('Last week').waitFor();
			assert.deepEqual(
				await list
					.locator('h2, h3, a[href*="/event/"]')
					.evaluateAll((nodes) => [
						...new Set(
							nodes
								.filter((node) => node.matches('a') || node.innerText === 'Past')
								.map((node) =>
									node.matches('a') ? node.getAttribute('href').split('/').pop() : 'Past'
								)
						)
					]),
				['now', 'soon', 'maybe', 'later', 'Past', 'gone']
			);
			assert.deepEqual(other.errors, []);
		} finally {
			await other.browser.close();
		}
	} finally {
		await browser.close();
	}
});

test('post reports use the reasons supported by Bluesky moderation', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const endpoint = 'https://fixture.invalid/xrpc/com.atproto.moderation.createReport';
		await page.route(endpoint, (route) => route.fulfill({ json: { id: 1 } }));
		const row = page.locator('[data-home-view] article', { hasText: 'Post post-2' }).first();
		const dialog = page.getByRole('dialog');
		for (const [label, code] of [
			['Spam', 'reasonMisleadingSpam'],
			['Harmful or illegal content', 'reasonRuleOther'],
			['Other', 'reasonOther']
		]) {
			await row.getByRole('button', { name: 'More' }).click();
			await page.getByRole('menuitem', { name: 'Report post' }).click();
			await dialog.getByLabel('Reason').selectOption({ label });
			await dialog.getByLabel('Details').fill('Example details');
			const sent = page.waitForRequest(endpoint);
			await dialog.getByRole('button', { name: 'Send report' }).click();
			const request = await sent;
			assert.equal(
				request.headers()['atproto-proxy'],
				'did:plc:ar7c4by46qjdydhdevvrndac#atproto_labeler'
			);
			assert.deepEqual(request.postDataJSON(), {
				reasonType: `tools.ozone.report.defs#${code}`,
				reason: 'Example details',
				subject: { $type: 'com.atproto.repo.strongRef', uri: posts[2].uri, cid: posts[2].cid }
			});
			await dialog.getByText('Report sent.').waitFor();
			await dialog.getByRole('button', { name: 'Done' }).click();
			await dialog.waitFor({ state: 'detached' });
		}
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a dialog opened from a menu takes the focus, and closing it lets the page scroll again', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const row = page.locator('[data-home-view] article', { hasText: 'Post post-2' }).first();
		await row.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Report post' }).click();
		const dialog = page.getByRole('dialog');
		await dialog.waitFor();
		assert.equal(await page.getByRole('menu').count(), 0);
		assert.ok(await dialog.evaluate((node) => node.contains(document.activeElement)));
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		await page.waitForFunction(
			() =>
				getComputedStyle(document.body).overflow !== 'hidden' &&
				!document.body.hasAttribute('data-scroll-locked') &&
				getComputedStyle(document.body).pointerEvents !== 'none'
		);
		const top = await page.evaluate(() => scrollY);
		await page.mouse.move(600, 450);
		await page.mouse.wheel(0, 400);
		await page.waitForFunction((top) => scrollY > top + 200, top, { timeout: 3000 });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a reply with nothing under it has no fold strip over its text or Reply button', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		const reply = (id, count) => ({
			...post(id, `@someone Reply ${id} with a mention at the start`),
			replyCount: count
		});
		const fork = threadNode(reply('b1', 2), [
			threadNode(reply('b2', 0), []),
			threadNode(reply('b3', 0), [])
		]);
		await page.route(/\/xrpc\/app\.bsky\.feed\.getPostThread\b/, (route) =>
			fulfillJson(route, { thread: threadNode(posts[0], [fork]) })
		);
		await page.goto(`${base}/profile/author.test/post/post-0`);
		const view = page.locator('[data-thread-view]');
		await view.getByText('Reply b3').first().waitFor();
		const b2 = view.locator('article[data-post-uri$="/b2"]');
		// What sits under the Reply icon and the first letters of the text.
		const hits = await b2.evaluate((article) => {
			const at = (x, y) => !!document.elementFromPoint(x, y)?.closest('[data-thread-toggle]');
			const icon = article.querySelector('[data-post-actions] button svg').getBoundingClientRect();
			const text = [...article.querySelectorAll('p, span, div')]
				.find((node) => /Reply b2 with/.test(node.textContent ?? '') && !node.children.length)
				.getBoundingClientRect();
			return {
				icon: at(icon.left + icon.width / 2, icon.top + icon.height / 2),
				text: at(text.left + 8, text.top + text.height / 2)
			};
		});
		assert.deepEqual(hits, { icon: false, text: false });
		const icon = await b2
			.locator('[data-post-actions] button')
			.first()
			.locator('svg')
			.boundingBox();
		await page.mouse.click(icon.x + icon.width / 2, icon.y + icon.height / 2);
		await wait(300);
		assert.equal(
			await view.locator('[data-thread-toggle$="/b2"][aria-expanded="false"]').count(),
			0
		);
		// The reply with replies under it still folds through the strip beside its line.
		assert.equal(await view.locator('[data-thread-toggle$="/b1"]').count(), 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
