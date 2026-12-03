// A signed-in fixture account with a busy notification list, against pnpm dev. Auth state is
// injected through Vite modules and every API request is mocked: no real account is used.
import { chromium } from 'playwright';

export const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
export const me = { did: 'did:plc:me', handle: 'me.test', displayName: 'Me' };

const names = [
	'Ada Wren',
	'Bo Lindqvist',
	'Cleo Marsh',
	'Dana Okafor',
	'Eli Brandt',
	'Fern Castell',
	'Gus Hartley',
	'Hana Sato',
	'Ines Duarte',
	'Jon Avery',
	'Kai Morrow',
	'Lena Fuchs'
];
const hues = [210, 20, 280, 150, 45, 330, 190, 0, 100, 250, 30, 300];
const avatar = (hue) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="hsl(${hue} 45% 62%)"/><circle cx="32" cy="26" r="11" fill="hsl(${hue} 45% 88%)"/><rect x="12" y="42" width="40" height="30" rx="15" fill="hsl(${hue} 45% 88%)"/></svg>`
	)}`;
export const people = names.map((displayName, index) => ({
	did: `did:plc:p${index}`,
	handle: `${displayName.split(' ')[0].toLowerCase()}.test`,
	displayName,
	// Some accounts have no picture.
	...(index % 4 === 3 ? {} : { avatar: avatar(hues[index]) }),
	viewer: index < 4 ? { following: `at://${me.did}/app.bsky.graph.follow/f${index}` } : {}
}));
const everyone = [me, ...people];
const picture = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="hsl(215 30% 55%)"/><circle cx="290" cy="90" r="40" fill="hsl(45 80% 75%)"/><path d="M0 300 140 150 230 240 300 190 400 300z" fill="hsl(215 30% 35%)"/></svg>'
)}`;

const texts = {
	garden:
		'Spent the weekend rebuilding the raised beds. The tomatoes get the sunny corner this year, and the herbs move next to the kitchen door.',
	release: 'Version 2 is out. Notes and a short changelog are on the blog.',
	photo: 'Morning light over the harbour',
	question: 'Does anyone have a good recipe for sourdough that works in a small oven?',
	trip: 'Three days on the coast path, mostly in fog. Worth it.',
	book: 'Finished the book everyone recommended. It is as good as they said.'
};
const texted = (id) =>
	texts[id] ??
	(id === 'warned' || id === 'adult'
		? 'Words that a feed keeps covered'
		: id.startsWith('spoiler')
			? 'Big spoilers for the finale'
			: id.startsWith('reply')
				? 'That corner gets the most sun in the afternoon. Good choice, mine did best there too.'
				: id.startsWith('mention')
					? 'The person to ask about this is @me.test, who did the same thing last spring.'
					: id.startsWith('quote')
						? 'This is the best explanation of raised beds I have read.'
						: id.startsWith('alert')
							? `A new post from an account with alerts on (${id}).`
							: `An earlier post (${id}).`);

/** Any post the list asks for, made from its address. */
export function post(uri, at = '2026-11-30T09:00:00.000Z') {
	const [, , did, , id] = uri.split('/');
	const author = everyone.find((p) => p.did === did) ?? me;
	const view = {
		$type: 'app.bsky.feed.defs#postView',
		uri,
		cid: 'bafyreidummy',
		author,
		record: { $type: 'app.bsky.feed.post', text: texted(id), createdAt: at },
		indexedAt: at,
		likeCount: 3,
		replyCount: 1,
		repostCount: 0
	};
	if (id === 'photo')
		view.embed = {
			$type: 'app.bsky.embed.images#view',
			images: [{ thumb: picture, fullsize: picture, alt: 'A harbour' }]
		};
	// Posts a feed covers: by a moderator's warning, and as adult content.
	const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
	const cover = { warned: '!warn', adult: 'porn' }[id];
	if (cover) {
		view.labels = [{ src: LABELER, uri, val: cover, cts: at }];
		view.embed = {
			$type: 'app.bsky.embed.images#view',
			images: [{ thumb: picture, fullsize: picture, alt: 'Covered' }]
		};
	}
	if (id.startsWith('reply'))
		view.record.reply = {
			parent: { uri: mine('garden'), cid: 'bafyreidummy' },
			root: { uri: mine('garden'), cid: 'bafyreidummy' }
		};
	return view;
}
export const mine = (id) => `at://${me.did}/app.bsky.feed.post/${id}`;

const HOUR = 3600_000;
/** The list as the service returns it, newest first. `now` anchors the times. */
export function notifications(now = Date.now()) {
	let serial = 0;
	const list = [];
	const add = (hoursAgo, reason, person, extra = {}, isRead = true) => {
		const author = people[person];
		const indexedAt = new Date(now - hoursAgo * HOUR).toISOString();
		const id = `n${serial++}`;
		const collection = ['reply', 'mention', 'quote', 'subscribed-post'].includes(reason)
			? 'app.bsky.feed.post'
			: reason.startsWith('like')
				? 'app.bsky.feed.like'
				: reason.startsWith('repost')
					? 'app.bsky.feed.repost'
					: 'app.bsky.graph.follow';
		list.push({
			uri: extra.uri ?? `at://${author.did}/${collection}/${id}`,
			cid: 'bafyreidummy',
			author,
			reason,
			reasonSubject: extra.subject,
			record: { $type: collection, createdAt: indexedAt, ...extra.record },
			isRead,
			indexedAt
		});
	};
	const subject = (uri) => ({ subject: uri, record: { subject: { uri, cid: 'bafyreidummy' } } });
	const own = (kind, person, id) => ({
		uri: `at://${people[person].did}/app.bsky.feed.post/${id}`
	});

	// Unread.
	add(0.1, 'like', 0, subject(mine('garden')), false);
	add(0.2, 'like', 4, subject(mine('garden')), false);
	add(0.3, 'reply', 1, own('reply', 1, 'reply1'), false);
	add(0.4, 'follow', 5, {}, false);
	add(0.5, 'like', 6, subject(mine('garden')), false);
	add(0.6, 'follow', 2, {}, false);
	// Read.
	for (const person of [7, 8, 9, 10, 11, 1])
		add(2 + person / 10, 'like', person, subject(mine('garden')));
	add(3, 'repost', 3, subject(mine('garden')));
	add(3.2, 'repost', 9, subject(mine('garden')));
	add(4, 'mention', 6, own('mention', 6, 'mention1'));
	add(5, 'follow', 7);
	add(5.5, 'follow', 8);
	add(6, 'quote', 0, own('quote', 0, 'quote1'));
	for (const id of ['release', 'photo', 'question', 'trip']) add(7, 'like', 10, subject(mine(id)));
	add(8, 'like', 2, subject(mine('photo')));
	add(8.5, 'like', 11, subject(mine('photo')));
	add(9, 'subscribed-post', 3, own('alert', 3, 'alert1'));
	add(9.5, 'subscribed-post', 3, own('alert', 3, 'alert2'));
	add(10, 'subscribed-post', 3, own('alert', 3, 'alert3'));
	add(11, 'subscribed-post', 0, own('alert', 0, 'alert4'));
	const repost = `at://${me.did}/app.bsky.feed.repost/r1`;
	const other = `at://${people[5].did}/app.bsky.feed.post/trip`;
	const via = {
		subject: repost,
		record: { subject: { uri: other, cid: 'x' }, via: { uri: repost } }
	};
	add(12, 'like-via-repost', 4, via);
	add(12.5, 'like-via-repost', 8, via);
	add(13, 'repost-via-repost', 6, via);
	add(14, 'verified', 1);
	add(15, 'starterpack-joined', 9, {
		subject: `at://${me.did}/app.bsky.graph.starterpack/pack1`
	});
	add(16, 'like', 5, { subject: `at://${me.did}/app.bsky.feed.generator/quiet` });
	add(17, 'something-new', 10);
	add(18, 'unverified', 1);
	add(19, 'contact-match', 11);
	// A long tail, for scrolling and paging.
	for (let i = 0; i < 90; i++) {
		const person = i % people.length;
		const hours = 30 + i * 5;
		if (i % 5 === 0) add(hours, 'reply', person, own('reply', person, `reply-old${i}`));
		else if (i % 5 === 1) add(hours, 'follow', person);
		else
			add(
				hours,
				i % 5 === 2 ? 'repost' : 'like',
				person,
				subject(mine(`old${Math.floor(i / 10)}`))
			);
	}
	return list;
}

export const defaults = () => {
	const filterable = { include: 'all', list: true, push: true };
	const plain = { list: true, push: true };
	return {
		chat: { include: 'all', push: true },
		follow: { ...filterable },
		like: { ...filterable },
		likeViaRepost: { ...filterable, include: 'follows' },
		mention: { ...filterable },
		quote: { ...filterable },
		reply: { ...filterable },
		repost: { ...filterable },
		repostViaRepost: { ...filterable, push: false },
		starterpackJoined: { ...plain },
		subscribedPost: { ...plain },
		unverified: { ...plain },
		verified: { ...plain }
	};
};

/** A browser page signed in as the fixture account, on Home. */
export async function open({
	mobile = false,
	scheme = 'dark',
	/** Changes to what the service has, made before the app starts. */
	setup,
	/** The account's saved preferences, beyond its feeds. */
	prefs = []
} = {}) {
	const browser = await chromium.launch();
	const page = await browser.newPage({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		hasTouch: mobile,
		colorScheme: scheme,
		serviceWorkers: 'block'
	});
	const errors = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	const state = {
		/** What the service would list now; tests add to it. */
		list: notifications(),
		seenAt: null,
		requests: [],
		preferences: defaults(),
		saved: [],
		subscriptions: [people[3], people[0]].map((p) => ({
			...p,
			viewer: { ...p.viewer, activitySubscription: { post: true, reply: p === people[0] } }
		})),
		subscriptionWrites: [],
		declaration: null,
		writes: [],
		failPreferences: false,
		/** The service cannot be read: posts, the preferences, the declaration record. */
		failPosts: false,
		failPreferencesRead: false,
		failDeclaration: false,
		/** Post alerts: page after page with nothing in it, as for something rare. */
		sparse: false
	};
	setup?.(state);
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	await page.route(/https:\/\/(public\.api\.bsky\.app|fixture\.invalid)\/xrpc\//, async (route) => {
		const url = new URL(route.request().url());
		const nsid = url.pathname.split('/').at(-1);
		const input = () => route.request().postDataJSON();
		const unread = (n) => !n.isRead && (!state.seenAt || n.indexedAt > state.seenAt);
		if (nsid === 'app.bsky.notification.listNotifications') {
			state.requests.push(url.search);
			const reasons = url.searchParams.getAll('reasons');
			if (state.sparse && reasons.includes('subscribed-post'))
				return json(route, {
					notifications: [],
					cursor: String(Number(url.searchParams.get('cursor') ?? 0) + 1)
				});
			const all = state.list.filter((n) => !reasons.length || reasons.includes(n.reason));
			const offset = Number(url.searchParams.get('cursor') ?? 0);
			const limit = Number(url.searchParams.get('limit') ?? 50);
			return json(route, {
				notifications: all.slice(offset, offset + limit).map((n) => ({ ...n, isRead: !unread(n) })),
				cursor: offset + limit < all.length ? String(offset + limit) : undefined,
				seenAt: state.seenAt ?? undefined
			});
		}
		if (nsid === 'app.bsky.notification.getUnreadCount')
			return json(route, { count: state.list.filter(unread).length });
		if (nsid === 'app.bsky.notification.updateSeen') {
			state.seenAt = input().seenAt;
			return json(route, {});
		}
		if (nsid === 'app.bsky.notification.getPreferences')
			return state.failPreferencesRead
				? json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500)
				: json(route, { preferences: state.preferences });
		if (nsid === 'app.bsky.notification.putPreferencesV2') {
			if (state.failPreferences)
				return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
			state.saved.push(input());
			Object.assign(state.preferences, input());
			return json(route, { preferences: state.preferences });
		}
		if (nsid === 'app.bsky.notification.listActivitySubscriptions')
			return json(route, { subscriptions: state.subscriptions });
		if (nsid === 'app.bsky.notification.putActivitySubscription') {
			state.subscriptionWrites.push(input());
			return json(route, input());
		}
		if (nsid === 'app.bsky.feed.getPosts' && state.failPosts)
			return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
		if (nsid === 'app.bsky.feed.getPosts')
			return json(route, {
				posts: url.searchParams
					.getAll('uris')
					.map((uri) => post(uri, state.list.find((n) => n.uri === uri)?.indexedAt))
			});
		if (nsid === 'com.atproto.repo.getRecord') {
			if (state.failDeclaration)
				return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
			if (url.searchParams.get('collection') === 'app.bsky.notification.declaration')
				return state.declaration
					? json(route, { uri: 'at://x/y/self', cid: 'bafyreidecl', value: state.declaration })
					: json(route, { error: 'RecordNotFound', message: 'Could not locate record' }, 400);
			return json(route, { error: 'RecordNotFound' }, 400);
		}
		if (nsid === 'com.atproto.repo.putRecord' || nsid === 'com.atproto.repo.createRecord') {
			state.writes.push(input());
			if (input().collection === 'app.bsky.notification.declaration')
				state.declaration = input().record;
			return json(route, { uri: `at://${me.did}/${input().collection}/x`, cid: 'bafyreinew' });
		}
		if (nsid === 'app.bsky.feed.getTimeline' || nsid === 'app.bsky.feed.getFeed')
			return json(route, { feed: [{ post: post(mine('garden')) }] });
		if (nsid === 'app.bsky.actor.getProfile') {
			const actor = url.searchParams.get('actor');
			return json(route, everyone.find((p) => p.did === actor || p.handle === actor) ?? me);
		}
		if (nsid === 'app.bsky.actor.getPreferences') return json(route, { preferences: [] });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		if (nsid === 'chat.bsky.convo.listConvos') return json(route, { convos: [] });
		if (nsid === 'app.bsky.bookmark.getBookmarks') return json(route, { bookmarks: [] });
		if (/^app\.bsky\.feed\.get/.test(nsid)) return json(route, { feed: [], feeds: [] });
		return json(route, { error: 'NotImplemented', message: nsid }, 400);
	});
	await page.goto(`${base}/settings`);
	await page.waitForFunction(() => document.querySelector('main')?.textContent.trim());
	await page.evaluate(
		async ([me, prefs]) => {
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
				{ handle: (pathname, init) => fetch(new URL(pathname, 'https://fixture.invalid'), init) },
				me.did
			);
			settleAuth();
			session.did = me.did;
			session.profile = me;
			session.prefs = parsePrefs([
				{
					$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
					items: [{ id: 'timeline', type: 'timeline', value: 'following', pinned: true }]
				},
				...prefs
			]);
			session.ready = session.prefsReady = true;
			// The app asks for the unread counts on a timer; tests ask when they need to.
			window.poll = () => session.pollUnread();
			await session.pollUnread();
		},
		[me, prefs]
	);
	await page.getByRole('link', { name: 'Home', exact: true }).click();
	await page.locator('[data-home-view] article').first().waitFor();
	const goto = async (name) => {
		await page.getByRole('link', { name, exact: false }).first().click();
	};
	return { browser, page, state, errors, goto };
}
