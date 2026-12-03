// A signed-in fixture account, streamers, chatters and authors of mini-apps, against pnpm dev.
// Every request is mocked, stream.place and its socket included: no real account, channel or
// chat is used. Logins are fixtures, and what is written goes to a fixture server.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

export const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
export const alice = { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' };
export const streamer = {
	did: 'did:plc:streamer',
	handle: 'streamer.test',
	displayName: 'Streamer'
};
export const blocked = { did: 'did:plc:blocked', handle: 'blocked.test', displayName: 'Blocked' };
export const muted = { did: 'did:plc:muted', handle: 'muted.test', displayName: 'Muted' };
export const adult = { did: 'did:plc:adult', handle: 'adult.test', displayName: 'Adult' };
// Chatters, and authors of mini-apps; a mini-app is only read from a DID of the real shape.
export const carol = { did: 'did:plc:carol', handle: 'carol.test', displayName: 'Carol' };
export const rude = { did: 'did:plc:rude', handle: 'rude.test', displayName: 'Rude' };
export const ghost = { did: 'did:plc:ghost', handle: 'ghost.test', displayName: 'Ghost' };
export const tileDid = (letter) => `did:plc:${letter.repeat(24)}`;
export const tiler = { did: tileDid('t'), handle: 'tiler.test', displayName: 'Tiler' };
export const tilerHidden = { did: tileDid('h'), handle: 'tilerhidden.test', displayName: 'Hidden' };
export const tilerWarned = { did: tileDid('w'), handle: 'tilerwarned.test', displayName: 'Warned' };
export const tilerGone = { did: tileDid('g'), handle: 'tilergone.test', displayName: 'Gone' };
export const tilerDown = { did: tileDid('d'), handle: 'tilerdown.test', displayName: 'Down' };
export const tileUri = (who, rkey = '3n3p2o7y7g22o') => `at://${who.did}/ing.dasl.masl/${rkey}`;
export const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
export const label = (who, val) => ({
	src: LABELER,
	uri: who.did,
	val,
	cts: '2026-01-01T00:00:00Z'
});
export const labels = {
	[adult.did]: [label(adult, 'porn')],
	[rude.did]: [label(rude, '!warn')],
	[tilerHidden.did]: [label(tilerHidden, '!hide')],
	[tilerWarned.did]: [label(tilerWarned, '!warn')]
};
export const date = '2026-11-18T12:00:00.000Z';
/** A picture from the image CDN: one pixel. */
export const PIXEL = Buffer.from(
	'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
	'base64'
);
export const thumb = {
	$type: 'blob',
	ref: { $link: 'bafkreithumb' },
	mimeType: 'image/jpeg',
	size: 1
};
export const viewers = {
	[blocked.did]: { blocking: `at://${alice.did}/app.bsky.graph.block/b` },
	[muted.did]: { muted: true }
};
export const people = [alice, streamer, blocked, muted, adult, carol, rude, ghost, tiler];
export const tilers = [tilerHidden, tilerWarned, tilerGone, tilerDown];
export const profileOf = (did) => {
	// The app view does not have `ghost`.
	const person = [...people, ...tilers].find(
		(p) => p !== ghost && (p.did === did || p.handle === did)
	);
	return (
		person && { ...person, labels: labels[person.did] ?? [], viewer: viewers[person.did] ?? {} }
	);
};
export const livestream = (person, title = `${person.displayName} live`) => ({
	uri: `at://${person.did}/place.stream.livestream/one`,
	cid: 'bafyreidummy',
	author: { did: person.did, handle: person.handle },
	record: { $type: 'place.stream.livestream', title, createdAt: date, thumb },
	indexedAt: date,
	viewerCount: { count: 3 }
});

export async function login() {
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
export async function open({
	signedIn = true,
	live = [streamer],
	hang = false,
	posts = {},
	failProfiles = false,
	holdProfiles = [],
	video = {},
	mobile = false,
	viewport,
	scheme = 'light'
} = {}) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: viewport ?? (mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 }),
		hasTouch: mobile,
		isMobile: mobile,
		colorScheme: scheme,
		serviceWorkers: 'block'
	});
	let release;
	const held = new Promise((resolve) => (release = resolve));
	const state = {
		written: [],
		node: [],
		sockets: 0,
		socket: undefined,
		profiles: [],
		cards: [],
		hosts: new Set(),
		release
	};
	const json = (route, body) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.split('/').at(-1);
		state.hosts.add(url.hostname);
		if (url.hostname === 'stream.place') {
			state.node.push(url.pathname);
			if (hang) return; // never answered
			if (url.pathname.startsWith('/api/livestream/')) {
				const person = profileOf(decodeURIComponent(url.pathname.split('/').at(-1)));
				return person ? json(route, livestream(person)) : route.fulfill({ status: 404, body: '' });
			}
			if (nsid === 'place.stream.live.getLiveUsers')
				return json(route, { streams: live.map((person) => livestream(person)) });
			if (nsid === 'place.stream.media.getVideo') {
				const uri = url.searchParams.get('uri');
				const person = profileOf(uri.split('/')[2]);
				if (!person) return route.fulfill({ status: 404, body: '' });
				return json(route, {
					uri,
					cid: 'bafy',
					author: { did: person.did, handle: person.handle },
					record: {
						$type: 'place.stream.video',
						title: `${person.displayName} video`,
						createdAt: date,
						durationMs: 60_000,
						thumb,
						...video
					}
				});
			}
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
										thumb,
										...video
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
				return route.fulfill({ status: 200, contentType: 'image/gif', body: PIXEL });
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
		// A mini-app's author is looked up by the loader only after Play: never answered, so an
		// opened mini-app stays loading.
		if (
			url.hostname === 'plc.directory' &&
			url.pathname.startsWith('/did:plc:') &&
			/(.)\1{23}$/.test(url.pathname)
		)
			return;
		if (url.hostname === 'plc.directory')
			return json(route, {
				service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.fixture.invalid' }]
			});
		if (nsid === 'app.bsky.actor.getProfile')
			return json(route, profileOf(url.searchParams.get('actor')) ?? streamer);
		if (nsid === 'app.bsky.actor.getProfiles') {
			const actors = url.searchParams.getAll('actors');
			state.profiles.push(...actors);
			if (failProfiles) return route.fulfill({ status: 500, body: '' });
			if (actors.some((did) => holdProfiles.includes(did))) await held;
			return json(route, { profiles: actors.map(profileOf).filter(Boolean) });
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
	// A mini-app's card, from this app's own endpoint: a fixture, as the Worker would answer.
	// `tilerGone` has no such mini-app, and `tilerDown`'s server cannot be read.
	await context.route(/\/api\/tile-card\?/, async (route) => {
		const uri = new URL(route.request().url()).searchParams.get('uri');
		state.cards.push(uri);
		const did = uri.split('/')[2];
		const person = [...people, ...tilers].find((p) => p.did === did);
		if (did === tilerGone.did)
			return route.fulfill({ status: 404, contentType: 'application/json', body: 'null' });
		if (did === tilerDown.did || !person)
			return route.fulfill({ status: 502, contentType: 'application/json', body: 'null' });
		return json(route, {
			title: `${person.displayName}’s game`,
			description: 'A small game.',
			image: `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/bafkreishot@jpeg`,
			author: { did }
		});
	});
	// The loading server is never reached: a mini-app that is opened stays loading.
	await context.route(/webtil\.es/, () => {});
	// The channel's socket: nothing leaves, and only what a test sends arrives.
	await context.routeWebSocket(/stream\.place/, (socket) => {
		state.sockets++;
		state.socket = socket;
	});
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
export const linkPost = (rkey, labels = []) => ({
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

// Chat messages as the node sends them, each a little later than the one before.
let sequence = 0;
export const chatMessage = (person, text) => {
	const at = new Date(Date.parse('2026-12-03T12:00:00.000Z') + ++sequence * 1000).toISOString();
	return {
		$type: 'place.stream.chat.defs#messageView',
		uri: `at://${person.did}/place.stream.chat.message/m${sequence}`,
		cid: 'bafyreidummy',
		author: { did: person.did, handle: person.handle },
		record: { $type: 'place.stream.chat.message', text, createdAt: at, streamer: streamer.did },
		indexedAt: at
	};
};
/** Sends events over the channel's socket, once the page has opened it. */
export async function say(page, state, ...events) {
	for (let tries = 0; tries < 100 && !state.socket; tries++) await page.waitForTimeout(50);
	assert.ok(state.socket, 'the channel never opened its socket');
	for (const event of events) state.socket.send(JSON.stringify(event));
}
export const row = (page, message) => page.locator(`[data-uri="${message.uri}"]`);
/** Waits until every account named has been looked up, and a moment more. */
export async function lookedUp(page, state, people) {
	for (let tries = 0; tries < 100; tries++) {
		if (people.every((person) => state.profiles.includes(person.did))) break;
		await page.waitForTimeout(50);
	}
	await page.waitForTimeout(600);
}
export async function channel(options) {
	const opened = await open(options);
	await opened.page.goto(`${base}/profile/streamer.test/live`);
	await opened.page.getByRole('heading', { name: 'Chat' }).waitFor();
	return opened;
}
