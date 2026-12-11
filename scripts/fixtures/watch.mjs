// Movies & TV against pnpm dev: a signed-in fixture reader, the people they follow, and
// atmo.watch's index. Every request is mocked, atmo.watch included: no real account is used,
// nothing is written, and nothing leaves the machine.
import { chromium } from 'playwright';
import { LABELER, PIXEL, base, login } from './stream.mjs';

export { base };
export const alice = { did: 'did:plc:alice', handle: 'alice.test', displayName: 'Alice' };
/** Reviews films and shows, has favourites, a watchlist and much watched. */
export const critic = { did: 'did:plc:critic', handle: 'critic.test', displayName: 'Critic' };
/** Followed too, in another batch of 200. */
export const friend = { did: 'did:plc:friend', handle: 'friend.test', displayName: 'Friend' };
export const blocked = { did: 'did:plc:blocked', handle: 'blocked.test', displayName: 'Blocked' };
export const muted = { did: 'did:plc:muted', handle: 'muted.test', displayName: 'Muted' };
export const adult = { did: 'did:plc:adult', handle: 'adult.test', displayName: 'Adult' };
export const hidden = { did: 'did:plc:hidden', handle: 'hidden.test', displayName: 'Hidden' };
/** Has Popfeed records, but nothing of films or shows. */
export const reader = { did: 'did:plc:reader', handle: 'reader.test', displayName: 'Reader' };
/** Labelled with a warning: its own profile shows its lists, without the pictures it chose. */
export const warned = { did: 'did:plc:warned', handle: 'warned.test', displayName: 'Warned' };
export const people = [alice, critic, friend, blocked, muted, adult, hidden, reader, warned];

const label = (who, val) => ({ src: LABELER, uri: who.did, val, cts: '2026-01-01T00:00:00Z' });
const labels = {
	[adult.did]: [label(adult, 'porn')],
	[hidden.did]: [label(hidden, '!hide')],
	[warned.did]: [label(warned, '!warn')]
};
const viewers = {
	[blocked.did]: { blocking: `at://${alice.did}/app.bsky.graph.block/b` },
	[muted.did]: { muted: true }
};
export const profileOf = (actor) => {
	const person = people.find((p) => p.did === actor || p.handle === actor);
	return (
		person && {
			...person,
			labels: labels[person.did] ?? [],
			viewer: viewers[person.did] ?? {},
			followersCount: 10,
			followsCount: 10,
			postsCount: 1
		}
	);
};

/** Accounts the reader follows that have nothing on atmo.watch: enough for three batches. */
export const filler = Array.from(
	{ length: 445 },
	(_, n) => `did:plc:filler${String(n).padStart(4, '0')}`
);
/** The reader's follows, newest first: the friend sits in the second batch of 200. */
export const follows = [
	critic.did,
	blocked.did,
	...filler.slice(0, 250),
	friend.did,
	muted.did,
	adult.did,
	...filler.slice(250)
];

const TITLES = [
	'The Long Field',
	'Night Ferry',
	'Glass Harbour',
	'Paper Moons',
	'Quiet Engines',
	'Salt Road',
	'The Orchard',
	'Low Tide',
	'North of Here',
	'Lanterns',
	'Small Hours',
	'Copper Sky'
];
export const media = (n, more = {}) => ({
	creativeWorkType: n % 4 === 3 ? 'tv_show' : 'movie',
	tmdbId: 1000 + n,
	title:
		TITLES[n % TITLES.length] + (n >= TITLES.length ? ` ${Math.floor(n / TITLES.length) + 1}` : ''),
	posterUrl: `https://image.tmdb.org/t/p/w500/poster${n}.jpg`,
	releaseDate: `${1990 + (n % 30)}-05-01T00:00:00.000Z`,
	...more
});
const day = (n) => new Date(Date.parse('2026-12-09T12:00:00Z') - n * 86_400_000).toISOString();

/** A written review as the index lists it. */
export const review = (who, rkey, n, text, more = {}) => {
	const { tmdbId, ...title } = media(n);
	return {
		uri: `at://${who.did}/social.popfeed.feed.review/${rkey}`,
		cid: 'bafyreidummy',
		did: who.did,
		rkey,
		collection: 'social.popfeed.feed.review',
		time_us: Date.parse(day(n)) * 1000,
		likesCount: n === 0 ? 3 : 0,
		commentsCount: 0,
		value: {
			$type: 'social.popfeed.feed.review',
			...title,
			identifiers: { tmdbId: String(tmdbId) },
			text,
			rating: 10 - (n % 6),
			containsSpoilers: false,
			isRevisit: false,
			createdAt: day(n),
			...more
		}
	};
};
export const reviews = {
	[critic.did]: [
		review(critic, 'c0', 0, 'Slow, patient and worth every minute.'),
		review(critic, 'cbook', 1, 'A book, not a film.', {
			creativeWorkType: 'book',
			identifiers: { isbn13: '9781504645720' }
		}),
		review(critic, 'c2', 2, 'The second half drags, the ending lands.'),
		review(critic, 'c4', 4, 'Funny, then very sad.')
	],
	[friend.did]: [
		review(friend, 'f1', 1, 'My favourite this year.'),
		review(friend, 'f3', 3, 'Watched it twice in a week.')
	],
	[blocked.did]: [review(blocked, 'b0', 0, 'From someone the reader blocked.')],
	[muted.did]: [review(muted, 'm0', 0, 'From someone the reader muted.')],
	[adult.did]: [review(adult, 'a0', 0, 'From an account labelled adult.')]
};
/** Everyone's reviews, newest first. */
export const everyone = () =>
	Object.values(reviews)
		.flat()
		.sort((a, b) => b.time_us - a.time_us);

const listItem = (who, rkey, n) => {
	const { tmdbId, ...title } = media(n);
	return {
		uri: `at://${who.did}/social.popfeed.feed.listItem/${rkey}`,
		did: who.did,
		value: {
			...title,
			identifiers: { tmdbId: String(tmdbId) },
			listUri: `at://${who.did}/social.popfeed.feed.list/favs`,
			addedAt: day(n)
		}
	};
};
const favourites = [5, 6, 7, 8, 9].map((n) => listItem(critic, `fav${n}`, n));

/**
 * A browser with everything mocked. `index` changes how atmo.watch answers: 'hold' (never), or
 * a function of the method and parameters that returns `[body, status]` to answer instead, or
 * nothing for the usual answer.
 */
export async function open({
	signedIn = true,
	mobile = false,
	scheme = 'light',
	index,
	likes,
	posts = {},
	feeds = {},
	appsOff
} = {}) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		hasTouch: mobile,
		isMobile: mobile,
		colorScheme: scheme,
		serviceWorkers: 'block'
	});
	// What atmo.watch was asked, and every other method by its host.
	const state = { index: [], calls: [] };
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.split('/').at(-1);
		const params = url.searchParams;
		if (url.hostname === 'atmo.watch') {
			state.index.push({ method: nsid, params: Object.fromEntries(params) });
			if (index === 'hold') return;
			const custom = typeof index === 'function' ? index(nsid, params) : undefined;
			return json(route, ...(custom ?? answer(nsid, params)));
		}
		state.calls.push({ host: url.hostname, method: nsid, params: Object.fromEntries(params) });
		if (url.hostname === 'image.tmdb.org' || url.pathname.startsWith('/img/'))
			return route.fulfill({ status: 200, contentType: 'image/gif', body: PIXEL });
		if (url.hostname === 'hubble.microcosm.blue') return route.fulfill({ status: 404, body: '' });
		if (url.hostname === 'plc.directory')
			return json(route, {
				service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.fixture.invalid' }]
			});
		if (
			nsid === 'com.atproto.repo.listRecords' &&
			params.get('collection') === 'app.bsky.graph.follow'
		) {
			// The reader's follows, from their server, as the mirror does not have them.
			const from = Number(params.get('cursor') ?? 0);
			const page = follows.slice(from, from + 100);
			return json(route, {
				records: page.map((subject, n) => ({
					uri: `at://${alice.did}/app.bsky.graph.follow/f${from + n}`,
					value: { $type: 'app.bsky.graph.follow', subject, createdAt: day(from + n) }
				})),
				...(from + 100 < follows.length ? { cursor: String(from + 100) } : {})
			});
		}
		if (likes && nsid.startsWith('com.atproto.repo.')) {
			const data =
				request.method() === 'POST' ? request.postDataJSON() : Object.fromEntries(params);
			if (data.collection === 'social.popfeed.feed.like')
				return json(route, ...(await likes(nsid, data)));
		}
		if (nsid === 'com.atproto.repo.listRecords') return json(route, { records: [] });
		if (nsid === 'com.atproto.repo.describeRepo')
			return json(route, {
				collections: [
					'app.bsky.actor.profile',
					'app.bsky.feed.post',
					'social.popfeed.feed.review',
					'social.popfeed.feed.listItem'
				]
			});
		if (nsid === 'app.bsky.actor.getProfile') {
			const found = profileOf(params.get('actor'));
			return found ? json(route, found) : json(route, { error: 'InvalidRequest' }, 400);
		}
		if (nsid === 'app.bsky.actor.getProfiles')
			return json(route, { profiles: params.getAll('actors').map(profileOf).filter(Boolean) });
		if (nsid === 'com.atproto.identity.resolveHandle') {
			const found = profileOf(params.get('handle'));
			return found ? json(route, { did: found.did }) : json(route, { error: 'NotFound' }, 400);
		}
		if (nsid === 'app.bsky.feed.getPostThread') {
			const rkey = params.get('uri').split('/').at(-1);
			return json(route, {
				thread: { $type: 'app.bsky.feed.defs#threadViewPost', post: posts[rkey], replies: [] }
			});
		}
		if (nsid === 'app.bsky.feed.getAuthorFeed') {
			const author = profileOf(params.get('actor'))?.did;
			return json(route, { feed: (feeds[author] ?? []).map((post) => ({ post })) });
		}
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		return json(route, {});
	});
	const errors = [];
	const page = await context.newPage();
	page.on('pageerror', (error) => errors.push(String(error)));
	await page.goto(`${base}/favicon.svg`);
	const stored = signedIn ? await login() : null;
	await page.evaluate(
		({ stored, appsOff }) => {
			if (appsOff) localStorage.setItem('atmo-social:settings', JSON.stringify({ appsOff }));
			if (!stored) return;
			localStorage.setItem('atcute-oauth:version', '2');
			localStorage.setItem(`atcute-oauth:sessions:did:plc:alice`, JSON.stringify(stored));
			localStorage.setItem('atproto-current-login', 'did:plc:alice');
		},
		{ stored, appsOff }
	);
	return { browser, page, state, errors };
}

const PAGE = 2;
/** How atmo.watch's index answers, from the records above. */
function answer(method, params) {
	const actor = params.get('actor');
	const actors = params.get('actors')?.split(',') ?? [];
	const from = Number(params.get('cursor') ?? 0);
	const paged = (items, size = PAGE) => ({
		...(from + size < items.length ? { cursor: String(from + size) } : {}),
		slice: items.slice(from, from + size)
	});
	if (method === 'watch.atmo.review.getProfileFilms') {
		const watched =
			actor === critic.did
				? Array.from({ length: 70 }, (_, n) => n)
				: actor === warned.did
					? [0, 1, 2, 3]
					: [];
		const { slice, cursor } = paged(watched, 60);
		return [
			{
				items: slice.map((n) => ({
					...media(n),
					// The warned account's own pictures for the even ones; TMDB's for the rest.
					...(actor === warned.did && n % 2 === 0
						? { posterUrl: undefined, posterCid: `bafkreiown${'abcdefghij'[n]}` }
						: {}),
					watchedAt: day(n),
					...(n % 3 ? { rating: 10 - (n % 7) } : {})
				})),
				...(cursor ? { cursor } : {})
			}
		];
	}
	if (method === 'watch.atmo.listItem.getProfileWatchlist') {
		const listed = actor === critic.did ? [20, 21, 22, 23, 24] : [];
		return [{ items: listed.map((n) => ({ ...media(n), addedAt: day(n) })) }];
	}
	if (method === 'watch.atmo.list.listRecords')
		return [
			{
				records:
					actor === critic.did
						? [
								{
									uri: `at://${critic.did}/social.popfeed.feed.list/favs`,
									value: {
										listType: 'favorites',
										name: 'Favorites',
										itemOrder: [8, 5, 6, 7, 9].map(
											(n) => `at://${critic.did}/social.popfeed.feed.listItem/fav${n}`
										)
									},
									items: favourites,
									itemsCount: favourites.length
								}
							]
						: []
			}
		];
	if (method === 'watch.atmo.review.listWrittenRecords') {
		// Everyone's come a few at a time, so that the page goes on with the cursor.
		const kind = params.get('creativeWorkType');
		const all = (actor ? (reviews[actor] ?? []) : everyone()).filter(
			(record) => !kind || record.value.creativeWorkType === kind
		);
		const { slice, cursor } = paged(all, actor ? Number(params.get('limit')) || PAGE : PAGE);
		return [{ records: slice, ...(cursor ? { cursor } : {}) }];
	}
	if (method === 'watch.atmo.review.listWrittenByActors') {
		if (actors.length > 200) return [{ error: 'InvalidRequest', message: 'Too many' }, 400];
		const all = everyone().filter((record) => actors.includes(record.did));
		const { slice, cursor } = paged(all);
		return [{ records: slice, ...(cursor ? { cursor } : {}) }];
	}
	if (method === 'watch.atmo.review.listActivity') {
		if (actors.length > 200) return [{ error: 'InvalidRequest', message: 'Too many' }, 400];
		const items = everyone()
			.filter((record) => actors.includes(record.did))
			.map((record) => ({
				uri: record.uri,
				did: record.did,
				kind: 'review',
				creativeWorkType: record.value.creativeWorkType,
				tmdbId: Number(record.value.identifiers.tmdbId) || 1,
				title: record.value.title,
				posterUrl: record.value.posterUrl,
				watchedAt: record.value.createdAt,
				rating: record.value.rating,
				isRevisit: false,
				hasText: true
			}));
		return [{ items: items.slice(0, Number(params.get('limit')) || 12), profiles: [] }];
	}
	if (method === 'watch.atmo.review.getRecord') {
		const found = everyone().find((record) => record.uri === params.get('uri'));
		return found ? [found] : [{ error: 'Record not found' }, 404];
	}
	return [{ error: 'MethodNotImplemented' }, 501];
}

/** A post linking to a review on atmo.watch. */
export const reviewPost = (rkey, link, author = friend) => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: `at://${author.did}/app.bsky.feed.post/${rkey}`,
	cid: 'bafyreidummy',
	author: { ...author, labels: [], viewer: {} },
	record: { $type: 'app.bsky.feed.post', text: 'Have a look', createdAt: day(0) },
	embed: {
		$type: 'app.bsky.embed.external#view',
		external: { uri: link, title: 'A review on atmo.watch', description: 'atmo.watch' }
	},
	indexedAt: day(0)
});
