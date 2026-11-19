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
const posts = Array.from({ length: 300 }, (_, index) => post(`post-${index}`));
const deferred = () => {
	let resolve;
	const promise = new Promise((yes) => {
		resolve = yes;
	});
	return { promise, resolve };
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function open({ path = '/', signedIn = false, mobile = false } = {}) {
	const browser = await chromium.launch();
	const page = await browser.newPage({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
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
		searches: [],
		writes: [],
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
			const offset = Number(url.searchParams.get('cursor') ?? 0);
			return json(route, {
				feed: posts.slice(offset, offset + 30).map((post) => ({ post })),
				cursor: offset + 30 < posts.length ? String(offset + 30) : undefined
			});
		}
		if (nsid === 'app.bsky.feed.searchPostsV2') {
			state.searches.push(url.search);
			return json(route, { posts: posts.slice(0, 3) });
		}
		if (nsid === 'app.bsky.actor.searchActorsTypeahead') return json(route, { actors: [author] });
		if (nsid === 'app.bsky.actor.searchActors') return json(route, { actors: [author] });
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
		if (nsid === 'com.atproto.repo.uploadBlob')
			return json(route, {
				blob: {
					$type: 'blob',
					ref: { $link: 'bafkreiblob' },
					mimeType: 'image/png',
					size: route.request().postDataBuffer()?.length ?? 0
				}
			});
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
				feedMeta[value] = { name };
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
		const choose = async (from, to) => {
			await page.getByRole('button', { name: from, exact: true }).click();
			await page.getByRole('menuitem', { name: to, exact: true }).click();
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
		await choose('Two', 'Three');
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
		path: '/profile/author.test/post/post-6'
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
	const path = '/profile/author.test/post/post-0';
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
		await page
			.locator('[data-home-view] a[href="/profile/author.test/post/post-0"]')
			.first()
			.click();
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
		await page
			.locator('[data-home-view] a[href="/profile/author.test/post/post-0"]')
			.first()
			.click();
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
		assert.equal(new URL(page.url()).pathname, '/profile/author.test/post/post-0');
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
		await page
			.locator('[data-home-view] a[href="/profile/author.test/post/post-0"]')
			.first()
			.click();
		const view = page.locator('[data-thread-view]');
		await view.getByText('Reply c5').waitFor();
		assert.equal(await view.getByText('Reply c6').count(), 0);
		await view.getByRole('button', { name: 'Show more' }).click();
		// One press brings the rest, including what had to be fetched.
		await view.getByText('Reply c6').waitFor();
		await view.getByText('Reply c7').waitFor();
		assert.equal(await view.getByRole('button', { name: 'Show more' }).count(), 0);
		assert.equal(new URL(page.url()).pathname, '/profile/author.test/post/post-0');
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
		await page
			.locator('[data-home-view] a[href="/profile/author.test/post/post-0"]')
			.first()
			.click();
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
		await page.route(/\/xrpc\/app\.bsky\.unspecced\.getPostThreadV2/, (route) =>
			fulfillJson(route, {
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
			})
		);
		await page
			.locator('[data-home-view] a[href="/profile/author.test/post/post-0"]')
			.first()
			.click();
		const box = (control) => control.evaluate((node) => node.getBoundingClientRect().toJSON());
		const enter = page.getByRole('link', { name: 'Read thread' });
		const entered = await box(enter);
		await enter.click();
		await page.waitForURL('**/post/post-0/thread');
		const reader = page.locator('[data-thread-reader]');
		await reader.getByText('The third part').waitFor();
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

test('a restored feed keeps its posts until newer ones are asked for', async () => {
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
		await page.reload();
		const button = page.getByRole('button', { name: 'New posts' });
		await button.waitFor();
		await wait(600);
		assert.equal(await page.getByText('A newer post').count(), 0);
		await first.getByText('Post post-0').waitFor();
		// The restored list goes on from where it ended.
		await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
		await page.locator('[data-home-view] article[data-post-uri$="/post-45"]').waitFor();
		assert.equal(await page.getByText('A newer post').count(), 0);
		await page.screenshot({ path: '/tmp/atmo-interactions-new-posts.png' });
		await button.click();
		await first.getByText('A newer post').waitFor();
		assert.equal(await button.count(), 0);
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
