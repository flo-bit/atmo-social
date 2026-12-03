// Streamplace in a real browser against pnpm dev. Every request is mocked, stream.place and its
// socket included: no real account, channel or chat is used. Logins are fixtures, and the one
// message written goes to a fixture server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const alice = { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' };
const streamer = { did: 'did:plc:streamer', handle: 'streamer.test', displayName: 'Streamer' };
const blocked = { did: 'did:plc:blocked', handle: 'blocked.test', displayName: 'Blocked' };
const muted = { did: 'did:plc:muted', handle: 'muted.test', displayName: 'Muted' };
const adult = { did: 'did:plc:adult', handle: 'adult.test', displayName: 'Adult' };
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const labels = {
	[adult.did]: [{ src: LABELER, uri: adult.did, val: 'porn', cts: '2026-01-01T00:00:00Z' }]
};
const date = '2026-11-18T12:00:00.000Z';
const thumb = { $type: 'blob', ref: { $link: 'bafkreithumb' }, mimeType: 'image/jpeg', size: 1 };
const viewers = {
	[blocked.did]: { blocking: `at://${alice.did}/app.bsky.graph.block/b` },
	[muted.did]: { muted: true }
};
const profileOf = (did) => {
	const person = [alice, streamer, blocked, muted, adult].find(
		(p) => p.did === did || p.handle === did
	);
	return (
		person && { ...person, labels: labels[person.did] ?? [], viewer: viewers[person.did] ?? {} }
	);
};
const livestream = (person, title = `${person.displayName} live`) => ({
	uri: `at://${person.did}/place.stream.livestream/one`,
	cid: 'bafyreidummy',
	author: { did: person.did, handle: person.handle },
	record: { $type: 'place.stream.livestream', title, createdAt: date, thumb },
	indexedAt: date,
	viewerCount: { count: 3 }
});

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

/**
 * A browser with everything mocked. `live` is who the node says is live; `hang` makes the node
 * never answer; `posts` are what a thread read returns, by rkey.
 */
async function open({
	signedIn = true,
	live = [streamer],
	hang = false,
	posts = {},
	failProfiles = false,
	mobile = false,
	viewport
} = {}) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: viewport ?? (mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 }),
		hasTouch: mobile,
		isMobile: mobile,
		serviceWorkers: 'block'
	});
	const state = { written: [], node: [], sockets: 0 };
	const json = (route, body) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.split('/').at(-1);
		if (url.hostname === 'stream.place') {
			state.node.push(url.pathname);
			if (hang) return; // never answered
			if (url.pathname.startsWith('/api/livestream/')) {
				const person = profileOf(decodeURIComponent(url.pathname.split('/').at(-1)));
				return person ? json(route, livestream(person)) : route.fulfill({ status: 404, body: '' });
			}
			if (nsid === 'place.stream.live.getLiveUsers')
				return json(route, { streams: live.map((person) => livestream(person)) });
			if (nsid === 'place.stream.media.getVideoList') {
				const person = profileOf(url.searchParams.get('repo'));
				return json(route, {
					videos: person
						? [
								{
									uri: `at://${person.did}/place.stream.video/v1`,
									cid: 'bafy',
									author: { did: person.did, handle: person.handle },
									record: {
										$type: 'place.stream.video',
										title: `${person.displayName} video`,
										createdAt: date,
										durationMs: 60_000,
										thumb
									}
								}
							]
						: []
				});
			}
			return route.fulfill({ status: 404, body: '' });
		}
		if (url.hostname === 'cdn.bsky.app' || url.hostname.endsWith('.invalid') === false) {
			if (url.pathname.startsWith('/img/'))
				return route.fulfill({ status: 200, contentType: 'image/gif', body: '' });
		}
		if (nsid === 'com.atproto.repo.createRecord') {
			const body = JSON.parse(request.postData() ?? '{}');
			state.written.push({ host: url.hostname, ...body });
			return json(route, { uri: `at://${alice.did}/${body.collection}/three`, cid: 'bafy' });
		}
		if (nsid === 'com.atproto.repo.describeRepo')
			return json(route, {
				collections: ['app.bsky.feed.post', 'place.stream.livestream', 'place.stream.video']
			});
		if (url.hostname === 'plc.directory')
			return json(route, {
				service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.fixture.invalid' }]
			});
		if (nsid === 'app.bsky.actor.getProfile')
			return json(route, profileOf(url.searchParams.get('actor')) ?? streamer);
		if (nsid === 'app.bsky.actor.getProfiles') {
			if (failProfiles) return route.fulfill({ status: 500, body: '' });
			return json(route, {
				profiles: url.searchParams.getAll('actors').map(profileOf).filter(Boolean)
			});
		}
		if (nsid === 'app.bsky.feed.getPostThread') {
			const rkey = url.searchParams.get('uri').split('/').at(-1);
			return json(route, {
				thread: { $type: 'app.bsky.feed.defs#threadViewPost', post: posts[rkey], replies: [] }
			});
		}
		if (nsid === 'app.bsky.feed.getAuthorFeed') return json(route, { feed: [] });
		if (nsid === 'com.atproto.identity.resolveHandle')
			return json(route, { did: profileOf(url.searchParams.get('handle'))?.did ?? streamer.did });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		return json(route, {});
	});
	// The channel's socket: nothing arrives, nothing leaves.
	await context.routeWebSocket(/stream\.place/, () => void state.sockets++);
	const errors = [];
	const page = await context.newPage();
	page.on('pageerror', (error) => errors.push(String(error)));
	await page.goto(`${base}/favicon.svg`);
	const stored = signedIn ? await login() : null;
	await page.evaluate((stored) => {
		if (!stored) return;
		localStorage.setItem('atcute-oauth:version', '2');
		localStorage.setItem(`atcute-oauth:sessions:did:plc:alice`, JSON.stringify(stored));
		localStorage.setItem('atproto-current-login', 'did:plc:alice');
	}, stored);
	return { browser, page, state, errors };
}

/** A post by the streamer linking to their channel, labelled as `labels` say. */
const linkPost = (rkey, labels = []) => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: `at://${streamer.did}/app.bsky.feed.post/${rkey}`,
	cid: 'bafyreidummy',
	author: { ...streamer, labels: [], viewer: {} },
	record: { $type: 'app.bsky.feed.post', text: 'Live now', createdAt: date },
	embed: {
		$type: 'app.bsky.embed.external#view',
		external: {
			uri: `https://stream.place/${streamer.handle}`,
			title: 'Streamer is live',
			description: '',
			thumb: 'https://cdn.bsky.app/img/feed_thumbnail/plain/x/y'
		}
	},
	labels: labels.map((val) => ({
		src: streamer.did,
		uri: `at://${streamer.did}/app.bsky.feed.post/${rkey}`,
		val,
		cts: date
	})),
	indexedAt: date
});

test('a signed-in viewer writes chat to their own repository', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/profile/streamer.test/live`);
		await page.getByText('Streamer live').waitFor();
		const box = page.getByRole('textbox').last();
		await box.waitFor();
		await box.fill('hello from a fixture');
		await box.press('Enter');
		await page.getByText('hello from a fixture').waitFor();
		for (let i = 0; i < 50 && !state.written.length; i++) await page.waitForTimeout(100);
		assert.equal(state.written.length, 1);
		assert.equal(state.written[0].host, 'alice.pds.fixture.invalid');
		assert.equal(state.written[0].repo, alice.did);
		assert.equal(state.written[0].collection, 'place.stream.chat.message');
		assert.equal(state.written[0].record.text, 'hello from a fixture');
		assert.equal(state.written[0].record.streamer, streamer.did);
		assert.deepEqual(errors, []);
		if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT });
	} finally {
		await browser.close();
	}
});

test('a stream link in a post with covered media shows no picture and nothing to play', async () => {
	const { browser, page, errors } = await open({
		signedIn: false,
		posts: { open: linkPost('open'), adult: linkPost('adult', ['porn']) }
	});
	try {
		// Uncovered: the card has its picture and a play button.
		await page.goto(`${base}/profile/streamer.test/post/open`);
		const card = page.locator('[data-stream-embed]');
		await card.waitFor();
		assert.equal(await card.getAttribute('data-stream-embed'), 'card');
		assert.equal(await card.getByRole('button', { name: /^Play/ }).count(), 1);
		// Adult content, signed out: covered for good, so no picture and nothing that plays.
		await page.goto(`${base}/profile/streamer.test/post/adult`);
		const covered = page.locator('[data-stream-embed="row"]');
		await covered.waitFor();
		assert.equal(await covered.locator('img').count(), 0);
		assert.equal(await covered.locator('button').count(), 0);
		assert.equal(await page.getByRole('button', { name: /^Play/ }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a blocked account has no Live link, no channel and no place on Live', async () => {
	const { browser, page, state, errors } = await open({ live: [streamer, blocked, muted] });
	try {
		await page.goto(`${base}/profile/blocked.test`);
		await page.getByText('You have blocked this account.').waitFor();
		await page.waitForTimeout(1000);
		assert.equal(await page.getByRole('link', { name: /^Live/ }).count(), 0);

		await page.goto(`${base}/profile/streamer.test`);
		await page.getByRole('link', { name: /Streamer live/ }).waitFor();

		const sockets = state.sockets;
		await page.goto(`${base}/profile/blocked.test/live`);
		await page.getByText('Blocked account').waitFor();
		assert.equal(state.sockets, sockets, 'no socket for a blocked channel');

		await page.goto(`${base}/profile/muted.test/live`);
		await page.getByRole('button', { name: 'Show' }).waitFor();
		assert.equal(state.sockets, sockets, 'no socket before Show');

		await page.goto(`${base}/live`);
		await page.getByText('Streamer live').waitFor();
		assert.equal(await page.getByText('Blocked live').count(), 0);
		assert.equal(await page.getByText('Muted live').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a node that never answers ends in a calm error, not a spinner', async () => {
	const { browser, page, errors } = await open({ signedIn: false, hang: true });
	try {
		await page.goto(`${base}/live`);
		await page.getByText('Streamplace did not answer').waitFor({ timeout: 15_000 });
		await page.getByRole('button', { name: 'Try again' }).waitFor();

		await page.goto(`${base}/profile/streamer.test/video/abc`);
		await page.getByText('Streamplace did not answer').waitFor({ timeout: 15_000 });

		// The channel goes on without the node's answer and lets the socket decide.
		await page.goto(`${base}/profile/streamer.test/live`);
		await page.getByRole('heading', { name: 'Chat' }).waitFor({ timeout: 15_000 });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('an adult-labelled streamer shows nothing of theirs, and nothing is asked before Show', async () => {
	const { browser, page, state, errors } = await open({ signedIn: false, live: [streamer, adult] });
	try {
		// Their profile: no Live link, and the Streamplace section is a notice, not pictures.
		await page.goto(`${base}/profile/adult.test`);
		await page.getByRole('radio', { name: 'Video' }).click();
		await page.locator('[data-stream-gate="hidden"]').waitFor();
		assert.equal(await page.locator('main img[src*="bafkreithumb"]').count(), 0);
		assert.equal(await page.getByRole('link', { name: /Adult live/ }).count(), 0);

		// Their channel and video pages: the notice, and no request to stream.place at all.
		const before = state.node.length;
		await page.goto(`${base}/profile/adult.test/live`);
		await page.locator('[data-stream-gate="hidden"]').waitFor();
		await page.goto(`${base}/profile/adult.test/video/v1`);
		await page.locator('[data-stream-gate="hidden"]').waitFor();
		await page.waitForTimeout(500);
		const asked = state.node.slice(before).filter((path) => !path.endsWith('getLiveUsers'));
		assert.deepEqual(asked, []);

		// A muted channel: nothing asked until Show, then the channel is read.
		const { browser: second, page: muting, state: seen } = await open({ live: [muted] });
		try {
			await muting.goto(`${base}/profile/muted.test/live`);
			await muting.getByRole('button', { name: 'Show' }).waitFor();
			await muting.waitForTimeout(500);
			assert.equal(seen.node.filter((path) => path.startsWith('/api/livestream/')).length, 0);
			await muting.getByRole('button', { name: 'Show' }).click();
			await muting.getByRole('heading', { name: 'Chat' }).waitFor();
			assert.ok(seen.node.some((path) => path.startsWith('/api/livestream/')));
		} finally {
			await second.close();
		}
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a stream link whose author cannot be looked up shows no picture', async () => {
	const { browser, page, errors } = await open({
		signedIn: false,
		failProfiles: true,
		posts: { open: linkPost('open') }
	});
	try {
		await page.goto(`${base}/profile/streamer.test/post/open`);
		const card = page.locator('[data-stream-embed="row"]');
		await card.waitFor();
		assert.equal(await card.locator('img').count(), 0);
		assert.equal(await card.locator('button').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('on a phone the channel fits the screen: the message box in view, no bottom bar, no New post', async () => {
	for (const signedIn of [true, false]) {
		const { browser, page, errors } = await open({ signedIn, mobile: true });
		try {
			await page.goto(`${base}/profile/streamer.test/live`);
			await page.getByRole('heading', { name: 'Chat' }).waitFor();
			const field = signedIn
				? page.getByRole('textbox', { name: 'Chat message' })
				: page.getByRole('button', { name: 'Sign in to chat' });
			await field.waitFor();
			await page.waitForTimeout(300);
			const inView = async (height) => {
				const box = await field.boundingBox();
				assert.ok(
					box.y > 0 && box.y + box.height <= height,
					`the field ends at ${box.y + box.height} of ${height}`
				);
				return box;
			};
			// At the bottom of the window, with nothing to scroll and nothing over it.
			const box = await inView(844);
			assert.ok(box.y + box.height > 844 - 40, `the field sits at ${box.y}, not at the bottom`);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
				0,
				'the page scrolls'
			);
			assert.equal(await page.getByRole('navigation', { name: 'Navigation' }).count(), 0);
			assert.equal(await page.getByRole('button', { name: 'New post' }).count(), 0);
			const top = await page.evaluate(
				([x, y]) => !!document.elementFromPoint(x, y)?.closest('[aria-label="Chat"]'),
				[box.x + box.width / 2, box.y + box.height / 2]
			);
			assert.ok(top, 'something covers the field');
			if (signedIn)
				assert.ok(
					(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))) >= 16,
					'the field is small enough for a phone to zoom in on it'
				);

			// The keyboard opens: the window keeps its size, only what can be seen of it shrinks.
			await page.evaluate(() => {
				Object.defineProperty(window.visualViewport, 'height', { value: 500, configurable: true });
				window.visualViewport.dispatchEvent(new Event('resize'));
			});
			await page.waitForTimeout(200);
			await inView(500);
			// The page is no taller than what can be seen: there is nothing to pan into.
			assert.ok(
				(await page.evaluate(() => document.querySelector('main').offsetHeight)) <= 500,
				'the page is taller than the channel'
			);
			const height = () =>
				page
					.locator('[data-channel]')
					.evaluate((node) => node.style.getPropertyValue('--channel-height'));
			const open = await height();
			assert.equal(open, '443px');
			// Where the browser pans what is seen under the keyboard, the channel follows.
			await page.evaluate(() => {
				Object.defineProperty(window.visualViewport, 'offsetTop', {
					value: 120,
					configurable: true
				});
				window.visualViewport.dispatchEvent(new Event('scroll'));
			});
			await page.waitForTimeout(100);
			// Further events while panned (the browser sends many) do not eat into its height.
			for (let again = 0; again < 3; again++) {
				await page.evaluate(() => window.visualViewport.dispatchEvent(new Event('scroll')));
				await page.waitForTimeout(50);
			}
			assert.equal(await height(), open, 'the channel shrank while panned');
			const panned = await field.boundingBox();
			assert.ok(
				panned.y >= 120 && panned.y + panned.height <= 620,
				`panned, the field is at ${panned.y}`
			);
			await page.evaluate(() => {
				delete window.visualViewport.offsetTop;
				window.visualViewport.dispatchEvent(new Event('scroll'));
			});
			await page.waitForTimeout(100);
			assert.equal(await height(), open, 'the channel stayed short after the pan');
			const back = await field.boundingBox();
			assert.ok(back.y + back.height > 500 - 40, `the field is at ${back.y}, not at the bottom`);
			// The player gives way too: never more than two fifths of the room.
			const player = await page.locator('[data-channel-player]').boundingBox();
			assert.ok(player.height <= (500 - 57) * 0.4 + 1, `the player is ${player.height}px tall`);
			// The player stays; the title makes room for the chat.
			assert.ok(await page.locator('[data-channel-player]').isVisible());
			assert.equal(await page.getByRole('heading', { name: 'Streamer live' }).isVisible(), false);
			await page.evaluate(() => {
				delete window.visualViewport.height;
				window.visualViewport.dispatchEvent(new Event('resize'));
			});
			await page.waitForTimeout(200);
			await inView(844);
			await page.getByRole('heading', { name: 'Streamer live' }).waitFor();

			// The video page keeps the bottom bar, without New post; Live has both.
			await page.goto(`${base}/profile/streamer.test/video/v1`);
			await page.getByRole('navigation', { name: 'Navigation' }).waitFor();
			await page.getByRole('heading', { name: 'Video' }).waitFor();
			await page.waitForTimeout(300);
			assert.equal(await page.getByRole('button', { name: 'New post' }).count(), 0);
			await page.goto(`${base}/live`);
			await page.getByText('Streamer live').waitFor();
			assert.equal(await page.getByRole('button', { name: 'New post' }).count(), signedIn ? 1 : 0);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('on a wide screen the channel is as before: chat beside the player, New post in the sidebar', async () => {
	const { browser, page, errors } = await open();
	try {
		await page.goto(`${base}/profile/streamer.test/live`);
		await page.getByRole('heading', { name: 'Chat' }).waitFor();
		const chat = await page.getByRole('region', { name: 'Chat' }).boundingBox();
		const player = await page.locator('[data-channel-player]').boundingBox();
		assert.ok(chat.x >= player.x + player.width - 1, 'the chat is not beside the player');
		assert.equal(Math.round(chat.height), 900 - 56);
		assert.equal(await page.getByRole('button', { name: 'New post' }).count(), 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a phone on its side has the chat beside the player, both in view', async () => {
	for (const viewport of [
		{ width: 844, height: 390 },
		{ width: 932, height: 430 }
	]) {
		const { browser, page, errors } = await open({ mobile: true, viewport });
		try {
			await page.goto(`${base}/profile/streamer.test/live`);
			await page.getByRole('heading', { name: 'Chat' }).waitFor();
			const field = page.getByRole('textbox', { name: 'Chat message' });
			await field.waitFor();
			await page.waitForTimeout(300);
			const box = await field.boundingBox();
			assert.ok(box.y + box.height <= viewport.height, `the field ends at ${box.y + box.height}`);
			const chat = await page.getByRole('region', { name: 'Chat' }).boundingBox();
			const player = await page.locator('[data-channel-player]').boundingBox();
			assert.ok(chat.x >= player.x + player.width - 1, 'the chat is not beside the player');
			assert.ok(player.y + player.height <= viewport.height, 'the player does not fit');
			assert.ok(player.height > 150, `the player is ${player.height}px tall`);
			assert.equal(
				await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
				0,
				'the page scrolls'
			);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});
