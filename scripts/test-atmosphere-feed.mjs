// Atmosphere items mixed into the main For You feed, in a real browser against pnpm dev.
// Every external request is mocked: Bluesky AppView, foryou.club skeleton, authors' PDSs,
// atmo.rsvp, stream.place, and Bluesky's image CDN. No real account or network is touched.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const shot = (page, name) =>
	process.env.SCREENSHOTS
		? page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}.png` })
		: undefined;

const FOR_YOU_URI = 'at://did:plc:3guzzweuqraryl3rdkimjamk/app.bsky.feed.generator/for-you';
const DAYLIGHT_URI =
	'at://did:plc:3guzzweuqraryl3rdkimjamk/app.bsky.feed.generator/daylight-for-you';
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const date = '2026-12-01T12:00:00.000Z';
const futureStart = '2027-06-15T18:00:00.000Z';
const futureEnd = '2027-06-15T21:00:00.000Z';

const person = (name, extra = {}) => ({
	did: `did:plc:${name}`,
	handle: `${name}.test`,
	displayName: name[0].toUpperCase() + name.slice(1),
	...extra
});

const alice = person('alice');
const poster = person('poster');
const writer = person('writer');
const host = person('host');
const photographer = person('photographer');
const streamer = person('streamer');
const warned = person('warned');
const muted = person('muted');
const friend = person('friend');
const stranger = person('stranger');
const developer = person('developer', { did: 'did:plc:abcdefghijklmnopqrstuvwx' });
const repoDid = 'did:plc:zyxwvutsrqponmlkjihgfedc';
const repoUri = `at://${developer.did}/sh.tangled.repo/3repo`;
const reviewUri = `at://${writer.did}/social.popfeed.feed.review/3movie`;
const people = [
	developer,
	alice,
	poster,
	writer,
	host,
	photographer,
	streamer,
	warned,
	muted,
	friend,
	stranger
];

const labelsByDid = {
	[warned.did]: [{ src: LABELER, uri: warned.did, val: '!warn', cts: date }]
};
const viewersByDid = {
	[muted.did]: { muted: true },
	[friend.did]: { following: `at://${alice.did}/app.bsky.graph.follow/f1` }
};

const find = (id) => people.find((who) => who.did === id || who.handle === id);
const profileOf = (id) => {
	const who = find(id);
	return (
		who && {
			...who,
			labels: labelsByDid[who.did] ?? [],
			viewer: viewersByDid[who.did] ?? {}
		}
	);
};

const COVER = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const PHOTO_1 = 'bafkreibmowpffr6mk4p5r7nsnalpafawjig4aqe3wmhqiiyvthub3whruq';
const PHOTO_2 = 'bafkreiefnl6obbto2bm3ucu3tujf77bs6yej43p5756qgawaeismht7l4i';
const STREAM_THUMB = 'bafkreithumbstreamplace000000000000000000000000000000000001';
const blob = (cid, mimeType = 'image/jpeg') => ({
	$type: 'blob',
	ref: { $link: cid },
	mimeType,
	size: 10
});

const BLOG_RKEY = '3kblogaaaaaaa';
const WARNED_BLOG_RKEY = '3kwarnedaaaaa';
const EVENT_RKEY = '3keventaaaaaa';
const GRAIN_RKEY = '3kgrainaaaaaa';
const STREAM_RKEY = '3kstreamaaaaa';

const BLOG_URI = `at://${writer.did}/site.standard.document/${BLOG_RKEY}`;
const WARNED_BLOG_URI = `at://${warned.did}/site.standard.document/${WARNED_BLOG_RKEY}`;
const EVENT_URI = `at://${host.did}/community.lexicon.calendar.event/${EVENT_RKEY}`;
const GRAIN_URI = `at://${photographer.did}/social.grain.gallery/${GRAIN_RKEY}`;
const STREAM_URI = `at://${streamer.did}/place.stream.livestream/${STREAM_RKEY}`;

const GIF = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');

const postView = (n) => ({
	post: {
		$type: 'app.bsky.feed.defs#postView',
		uri: `at://${poster.did}/app.bsky.feed.post/p${n}`,
		cid: `bafyreipost${n}`,
		author: { ...poster, labels: [], viewer: {} },
		record: {
			$type: 'app.bsky.feed.post',
			text: `For You post number ${n}`,
			createdAt: date
		},
		likeCount: n,
		replyCount: 0,
		repostCount: 0,
		viewer: {},
		labels: [],
		indexedAt: date
	}
});

const blogPublication = (who) => ({
	$type: 'site.standard.publication',
	name: `${who.displayName}'s Notebook`,
	url: `https://${who.handle.split('.')[0]}.leaflet.pub`
});

const blogDocument = (who, rkey) => ({
	$type: 'site.standard.document',
	site: `at://${who.did}/site.standard.publication/3pub`,
	path: `/${rkey}`,
	title: `${who.displayName} writes about Atmosphere`,
	description: `An essay by ${who.displayName} exploring open social feeds.`,
	publishedAt: date,
	coverImage: blob(COVER),
	content: {
		$type: 'pub.leaflet.content',
		pages: [
			{
				$type: 'pub.leaflet.pages.linearDocument',
				blocks: [
					{
						$type: 'pub.leaflet.pages.linearDocument#block',
						block: {
							$type: 'pub.leaflet.blocks.text',
							plaintext: `Full article body by ${who.displayName}.`,
							facets: []
						}
					}
				]
			}
		]
	}
});

const eventRecord = {
	uri: EVENT_URI,
	cid: 'bafyreieventcid',
	did: host.did,
	rkey: EVENT_RKEY,
	value: {
		$type: 'community.lexicon.calendar.event',
		name: 'Atmosphere Meetup Berlin',
		description: 'Evening talks and demos.',
		startsAt: futureStart,
		endsAt: futureEnd,
		mode: 'community.lexicon.calendar.event#inperson',
		locations: [{ name: 'c-base', locality: 'Berlin', country: 'DE' }],
		createdAt: date
	},
	rsvpsGoingCount: 12,
	rsvpsInterestedCount: 4,
	rsvps: {
		going: [host, stranger, friend, muted].map((who) => ({
			uri: `at://${who.did}/community.lexicon.calendar.rsvp/r1`,
			did: who.did,
			// The muted account answered last, so it would be the first face.
			value: {
				status: 'community.lexicon.calendar.rsvp#going',
				createdAt: who === muted ? futureStart : date
			}
		}))
	},
	// atmo.rsvp's profiles, with avatars but nothing of the reader's mutes.
	profiles: [host, stranger, friend, muted].map((who) => ({
		did: who.did,
		handle: who.handle,
		value: { displayName: who.displayName, avatar: blob(`bafkreiavatar${who.did.slice(8)}`) }
	}))
};

const livestreamView = {
	uri: STREAM_URI,
	cid: 'bafyreistreamcid',
	author: { did: streamer.did, handle: streamer.handle, displayName: streamer.displayName },
	record: {
		$type: 'place.stream.livestream',
		title: 'Live coding Atmosphere feeds',
		createdAt: date,
		thumb: blob(STREAM_THUMB)
	},
	indexedAt: date,
	viewerCount: { count: 42 }
};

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

const DEFAULT_PREFS = [
	{
		$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
		items: [
			{ id: 'for-you', type: 'feed', value: FOR_YOU_URI, pinned: true },
			{ id: 'daylight', type: 'feed', value: DAYLIGHT_URI, pinned: true },
			{ id: 'following', type: 'timeline', value: 'following', pinned: true }
		]
	}
];

const defaultSkeleton = [
	{ record: BLOG_URI },
	{ record: EVENT_URI },
	{ record: GRAIN_URI },
	{ record: STREAM_URI },
	{ record: WARNED_BLOG_URI },
	{ record: `at://${muted.did}/site.standard.document/${BLOG_RKEY}` }
];

async function open({
	signedIn = true,
	homeTab = FOR_YOU_URI,
	prefs = DEFAULT_PREFS,
	skeleton = defaultSkeleton,
	skeletonStatus = 200,
	skeletonHang = false,
	feedPages = 1,
	makePost = postView,
	makeBlog = blogDocument,
	photoCount = 2,
	skeletonHeaders = {},
	localSettings
} = {}) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: { width: 1200, height: 900 },
		serviceWorkers: 'block'
	});
	const state = {
		skeleton,
		skeletonCalls: 0,
		skeletonRequests: [],
		profileBatches: [],
		pdsLookups: [],
		images: [],
		writes: [],
		libraryReads: 0,
		catalogRequests: [],
		ownedTitle: 'A Film',
		reviewPoster: false,
		uploads: [],
		watchHead: `bafyrei${'a'.repeat(52)}`,
		failNext: null,
		gallery: { uri: GRAIN_URI, favCount: 2, commentCount: 0 },
		comments: [],
		likes: []
	};

	const json = (route, value, status = 200, extraHeaders = {}) =>
		route.fulfill({
			status,
			contentType: 'application/json',
			headers: {
				'access-control-allow-origin': '*',
				'access-control-expose-headers': '*',
				...extraHeaders
			},
			body: JSON.stringify(value)
		});

	await context.route(/^https:\/\//, async (route) => {
		const url = new URL(route.request().url());
		const nsid = url.pathname.split('/').at(-1);

		if (url.hostname === 'cdn.bsky.app') {
			state.images.push(decodeURIComponent(url.pathname));
			return route.fulfill({
				status: 200,
				headers: { 'access-control-allow-origin': '*' },
				contentType: 'image/gif',
				body: GIF
			});
		}
		if (url.hostname === 'plc.directory') {
			const did = decodeURIComponent(url.pathname.slice(1));
			state.pdsLookups.push(did);
			return json(route, {
				id: did,
				service: [
					{
						id: '#atproto_pds',
						type: 'AtprotoPersonalDataServer',
						serviceEndpoint: 'https://pds.fixture.invalid'
					}
				]
			});
		}
		if (nsid === 'com.bad-example.identity.resolveMiniDoc') {
			const identifier = url.searchParams.get('identifier');
			if (identifier) state.pdsLookups.push(identifier);
			const who = find(identifier);
			if (!who) return json(route, { error: 'NotFound' }, 404);
			return json(route, {
				did: who.did,
				handle: who.handle,
				pds: who === developer ? 'https://fixture.host.bsky.network' : 'https://pds.fixture.invalid'
			});
		}
		if (nsid === 'club.foryou.feed.getFeedSkeleton') {
			state.skeletonCalls++;
			state.skeletonRequests.push({
				proxy: route.request().headers()['atproto-proxy'] ?? null,
				nsid: url.searchParams.get('nsid'),
				limit: url.searchParams.get('limit'),
				cursor: url.searchParams.get('cursor')
			});
			if (skeletonStatus !== 200) {
				return json(
					route,
					{
						error: skeletonStatus === 429 ? 'RateLimitExceeded' : 'InternalServerError',
						message: `Simulated ${skeletonStatus}`
					},
					skeletonStatus,
					skeletonHeaders
				);
			}
			// foryou.club that never answers.
			if (skeletonHang) return;
			return json(
				route,
				typeof state.skeleton === 'function' ? state.skeleton(url) : { feed: state.skeleton }
			);
		}
		if (nsid === 'app.bsky.feed.getFeed') {
			const start = Number(url.searchParams.get('cursor') ?? 0);
			return json(route, {
				feed: Array.from({ length: 25 }, (_, i) => makePost(start + i)),
				...(start + 25 < feedPages * 25 ? { cursor: String(start + 25) } : {})
			});
		}
		if (nsid === 'app.bsky.feed.getFeedGenerators') {
			return json(route, {
				feeds: [
					{
						uri: FOR_YOU_URI,
						cid: 'bafyfy',
						did: 'did:plc:3guzzweuqraryl3rdkimjamk',
						creator: { did: 'did:plc:3guzzweuqraryl3rdkimjamk', handle: 'foryou.club' },
						displayName: 'For You',
						indexedAt: date
					},
					{
						uri: DAYLIGHT_URI,
						cid: 'bafydfy',
						did: 'did:plc:3guzzweuqraryl3rdkimjamk',
						creator: { did: 'did:plc:3guzzweuqraryl3rdkimjamk', handle: 'foryou.club' },
						displayName: 'Daylight For You',
						indexedAt: date
					}
				]
			});
		}
		if (nsid === 'app.bsky.actor.getProfile') {
			const who = find(url.searchParams.get('actor'));
			return json(route, profileOf(who?.did) ?? profileOf(alice.did));
		}
		if (nsid === 'app.bsky.actor.getProfiles') {
			const actors = url.searchParams.getAll('actors');
			state.profileBatches.push(actors);
			return json(route, { profiles: actors.map(profileOf).filter(Boolean) });
		}
		if (nsid === 'app.bsky.actor.getPreferences') {
			return json(route, { preferences: prefs });
		}
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		if (nsid === 'com.atproto.identity.resolveHandle') {
			const who = find(url.searchParams.get('handle'));
			return json(route, { did: who?.did ?? poster.did });
		}
		if (nsid === 'watch.atmo.review.getRecord' && url.searchParams.get('uri') === reviewUri) {
			return json(route, {
				uri: reviewUri,
				did: writer.did,
				value: {
					$type: 'social.popfeed.feed.review',
					creativeWorkType: 'movie',
					title: 'A Film',
					genres: ['Drama'],
					...(state.reviewPoster && {
						poster: blob(PHOTO_1),
						posterUrl: 'https://image.tmdb.org/t/p/original/not-shown.jpg'
					}),
					identifiers: { tmdbId: '123' },
					text: 'The big twist',
					containsSpoilers: true,
					createdAt: date,
					rating: 8
				}
			});
		}
		if (nsid === 'org.tangled.query.enrichResponse') {
			const { xrpc, params } = route.request().postDataJSON();
			if (
				xrpc === 'org.tangled.repo.getRepoByName' &&
				params.owner === developer.did &&
				params.name === 'hello'
			) {
				return json(route, {
					output: {
						uri: `at://${repoDid}/org.tangled.repo.manifest/self`,
						value: {
							declaration: { name: 'hello', owner: developer.did },
							description: 'A test repository',
							createdAt: date
						}
					}
				});
			}
		}
		if (nsid === 'org.tangled.feed.getStar') return json(route, { error: 'RecordNotFound' }, 404);
		if (nsid === 'social.grain.gallery.getGalleries' || nsid === 'social.grain.comment.getThread') {
			if (route.request().headers()['atproto-proxy'] !== 'did:web:grain.social#grain_appview')
				return json(route, { error: 'BadProxy' }, 400);
			if (url.searchParams.get('uris') === GRAIN_URI)
				return json(route, { galleries: [state.gallery] });
			if (url.searchParams.get('subject') === GRAIN_URI)
				return json(route, { comments: state.comments });
			return json(route, { error: 'BadSubject' }, 400);
		}
		if (nsid === 'com.atproto.repo.getRecord') {
			const repo = url.searchParams.get('repo');
			if (repo) state.pdsLookups.push(repo);
			const who = find(repo);
			const collection = url.searchParams.get('collection');
			const rkey = url.searchParams.get('rkey');
			if (collection === 'sh.tangled.repo' && who === developer && rkey === '3repo')
				return json(route, { uri: repoUri, value: { $type: collection, name: 'hello', repoDid } });
			if (collection === 'site.standard.document' && who) {
				return json(route, {
					uri: `at://${who.did}/${collection}/${rkey}`,
					cid: 'bafydoc',
					value: makeBlog(who, rkey)
				});
			}
			if (collection === 'site.standard.publication' && who) {
				return json(route, {
					uri: `at://${who.did}/${collection}/${rkey}`,
					cid: 'bafypub',
					value: blogPublication(who)
				});
			}
			if (collection === 'social.grain.gallery' && who) {
				return json(route, {
					uri: GRAIN_URI,
					cid: 'bafygrain',
					value: {
						title: 'Autumn in Kyoto',
						description: 'Morning walks around the shrines.',
						createdAt: date,
						address: { name: 'Kyoto', country: 'JP' }
					}
				});
			}
			if (collection === 'social.grain.photo' && who) {
				const cid = rkey === 'ph1' ? PHOTO_1 : PHOTO_2;
				return json(route, {
					uri: `at://${who.did}/social.grain.photo/${rkey}`,
					cid: 'bafyphoto',
					value: {
						alt: rkey === 'ph1' ? 'Red torii gates' : 'Moss garden',
						photo: blob(cid),
						aspectRatio: { width: 1200, height: 800 }
					}
				});
			}
			return json(route, { error: 'RecordNotFound' }, 400);
		}
		if (nsid === 'watch.atmo.catalog.getTitle') {
			state.catalogRequests.push(url.href);
			return json(route, {}, 404);
		}
		if (nsid === 'com.atproto.sync.getLatestCommit') {
			state.libraryReads++;
			return json(route, { cid: state.watchHead, rev: '3ldmti2ii3k2s' });
		}
		if (nsid === 'com.atproto.repo.uploadBlob') {
			const size = route.request().postDataBuffer().length;
			state.uploads.push({ size, host: url.hostname });
			return json(route, { blob: { ...blob(PHOTO_2), size } });
		}
		if (nsid === 'com.atproto.repo.applyWrites') {
			if (state.failNext === nsid) {
				state.failNext = null;
				return json(route, { error: 'InvalidSwap' }, 400);
			}
			const input = route.request().postDataJSON();
			if (input.repo !== alice.did || input.swapCommit !== state.watchHead)
				return json(route, { error: 'InvalidSwap' }, 400);
			state.writes.push(input);
			state.watchHead = `bafyrei${'b'.repeat(51)}${String.fromCharCode(97 + state.writes.length)}`;
			return json(route, {
				commit: { cid: state.watchHead, rev: '3ldmti2ii3k2s' },
				results: input.writes.map(({ $type, collection, rkey }) => ({
					$type: `${$type}Result`,
					uri: `at://${alice.did}/${collection}/${rkey}`,
					cid: state.watchHead
				}))
			});
		}
		if (nsid === 'com.atproto.repo.listRecords') {
			const who = find(url.searchParams.get('repo'));
			const collection = url.searchParams.get('collection');
			if (who === alice && collection === 'social.popfeed.feed.review' && state.ownedTitle) {
				return json(route, {
					records: [
						{
							uri: `at://${alice.did}/${collection}/3ldmti2ii3k2s`,
							cid: state.watchHead,
							value: {
								$type: collection,
								creativeWorkType: 'movie',
								identifiers: { tmdbId: '123' },
								title: state.ownedTitle,
								genres: ['Comedy'],
								releaseDate: '2001-02-03T00:00:00.000Z',
								createdAt: date,
								rating: 0
							}
						}
					]
				});
			}
			if (who === photographer && collection === 'social.grain.gallery') {
				return json(route, {
					records: [
						{
							uri: GRAIN_URI,
							cid: 'bafygrain',
							value: {
								title: 'Autumn in Kyoto',
								description: 'Morning walks around the shrines.',
								createdAt: date,
								address: { name: 'Kyoto', country: 'JP' }
							}
						}
					]
				});
			}
			if (who === photographer && collection === 'social.grain.gallery.item') {
				return json(route, {
					records: [
						{
							uri: `at://${photographer.did}/social.grain.gallery.item/i1`,
							cid: 'bafyi1',
							value: {
								gallery: GRAIN_URI,
								item: `at://${photographer.did}/social.grain.photo/ph1`,
								position: 0
							}
						},
						{
							uri: `at://${photographer.did}/social.grain.gallery.item/i2`,
							cid: 'bafyi2',
							value: {
								gallery: GRAIN_URI,
								item: `at://${photographer.did}/social.grain.photo/ph2`,
								position: 1
							}
						}
					].slice(0, photoCount)
				});
			}
			if (who === photographer && collection === 'social.grain.photo') {
				return json(route, {
					records: [
						{
							uri: `at://${photographer.did}/social.grain.photo/ph1`,
							cid: 'bafyp1',
							value: {
								alt: 'Red torii gates',
								photo: blob(PHOTO_1),
								aspectRatio: { width: 1200, height: 800 }
							}
						},
						{
							uri: `at://${photographer.did}/social.grain.photo/ph2`,
							cid: 'bafyp2',
							value: {
								alt: 'Moss garden',
								photo: blob(PHOTO_2),
								aspectRatio: { width: 1200, height: 800 }
							}
						}
					]
				});
			}
			return json(route, { records: [] });
		}
		if (url.hostname === 'atmo.rsvp') {
			if (nsid === 'rsvp.atmo.event.getRecord') return json(route, eventRecord);
			if (nsid === 'rsvp.atmo.rsvp.listRecords') return json(route, { records: [] });
		}
		if (url.hostname === 'stream.place') {
			if (nsid === 'place.stream.live.getLiveUsers')
				return json(route, { streams: [livestreamView] });
			if (url.pathname.startsWith('/api/livestream/')) return json(route, livestreamView);
		}
		if (nsid === 'com.atproto.repo.deleteRecord') {
			state.writes.push(route.request().postDataJSON());
			return json(route, { error: 'UnexpectedDelete' }, 400);
		}
		if (nsid === 'com.atproto.repo.putRecord' || nsid === 'com.atproto.repo.createRecord') {
			const input = route.request().postDataJSON();
			state.writes.push(input);
			if (state.failNext === input.collection) {
				state.failNext = null;
				return json(route, { error: 'InvalidRequest', message: 'Fixture write rejected' }, 400);
			}
			if (input.collection === 'app.bsky.feed.like') state.likes.push(input);
			return json(route, {
				uri: `at://${alice.did}/${input.collection}/${input.rkey ?? '3new'}`,
				cid: 'bafywritten'
			});
		}
		return json(route, {});
	});

	const errors = [];
	const page = await context.newPage();
	page.on('pageerror', (error) => errors.push(String(error)));

	await page.goto(`${base}/favicon.svg`);
	const stored = signedIn ? await login() : null;
	await page.evaluate(
		({ stored, homeTab, localSettings }) => {
			if (stored) {
				localStorage.setItem('atcute-oauth:version', '2');
				localStorage.setItem('atcute-oauth:sessions:did:plc:alice', JSON.stringify(stored));
				localStorage.setItem('atproto-current-login', 'did:plc:alice');
			}
			if (homeTab) localStorage.setItem('atmo-social:home-tab', homeTab);
			if (localSettings)
				localStorage.setItem('atmo-social:settings', JSON.stringify(localSettings));
		},
		{ stored, homeTab, localSettings }
	);

	return { browser, page, state, errors };
}

test('Grain retries the summary without changing a favorite and refreshes a reopened thread', async () => {
	const { browser, page, state, errors } = await open({ skeleton: [{ record: GRAIN_URI }] });
	try {
		state.gallery.viewer = { fav: `at://${alice.did}/social.grain.favorite/existing` };
		const comment = (text) => ({
			uri: `at://${friend.did}/social.grain.comment/${text}`,
			author: friend,
			text,
			createdAt: date
		});
		state.comments = [comment('Old')];
		const release = Promise.withResolvers();
		await page.route(
			/social\.grain\.gallery\.getGalleries\?/,
			async (route) => {
				await release.promise;
				await route.fulfill({
					status: 500,
					json: { error: 'Unavailable' },
					headers: { 'access-control-allow-origin': '*' }
				});
			},
			{ times: 1 }
		);
		await page.goto(`${base}/`);
		const grain = page.locator('[data-atmosphere-kind="grain"]');
		await grain.scrollIntoViewIfNeeded();
		const loading = grain.getByRole('button', { name: 'Loading gallery likes' });
		await loading.waitFor();
		assert.ok(await loading.isDisabled());
		assert.equal(await loading.getAttribute('aria-pressed'), null);
		release.resolve();
		await grain.getByRole('button', { name: 'Retry loading gallery likes' }).click();
		await grain.getByRole('button', { name: 'Like gallery (2)', pressed: true }).waitFor();
		const comments = grain.getByRole('button', { name: /^Gallery comments/ });
		await comments.click();
		const dialog = page.getByRole('dialog', { name: 'Gallery comments' });
		await dialog.getByText('Old', { exact: true }).waitFor();
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'hidden' });
		state.comments = [comment('New')];
		await page.clock.setFixedTime(new Date(Date.now() + 31000));
		await comments.click();
		await dialog.getByText('New', { exact: true }).waitFor();
		assert.equal(await dialog.getByText('Old', { exact: true }).count(), 0);
		assert.deepEqual(state.writes, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

// Compare icon positions, not button centers: counts extend the hit area to the right.
async function actionGeometry(row) {
	await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
	return row.evaluate((el) => {
		const bar = el.querySelector('[data-post-actions], [data-atmosphere-actions]');
		const bounds = el.getBoundingClientRect();
		const end = bar.previousElementSibling.getBoundingClientRect().bottom;
		return [...bar.querySelectorAll('button, a[aria-label]')].map((control) => {
			const icon = control.querySelector('svg').getBoundingClientRect();
			const hit = control.getBoundingClientRect();
			return {
				x: Math.round(icon.left - bounds.left),
				above: Math.round((icon.top - end) * 2) / 2,
				below: Math.round((bounds.bottom - icon.bottom) * 2) / 2,
				width: icon.width,
				height: icon.height,
				target: hit.height,
				wideEnough: hit.width >= 29
			};
		});
	});
}

for (const width of [1200, 360]) {
	test(`Native feed actions use the post anchors and spacing at ${width}px`, async () => {
		const single = width === 360;
		const { browser, page, state, errors } = await open({
			skeleton: [BLOG_URI, GRAIN_URI, EVENT_URI, STREAM_URI, reviewUri, repoUri].map((record) => ({
				record
			})),
			photoCount: single ? 1 : 2,
			makeBlog: (who, key) => ({
				...blogDocument(who, key),
				...(single && {
					title:
						'A long walk through the gardens and streets of Kyoto on the first morning of autumn',
					bskyPostRef: { uri: `at://${who.did}/app.bsky.feed.post/3kblogaaaaaaa`, cid: COVER }
				})
			}),
			makePost: (i) => {
				const row = postView(i);
				if (i === 0)
					row.post.embed = {
						$type: 'app.bsky.embed.images#view',
						images: [
							{
								thumb: 'https://cdn.bsky.app/photo',
								fullsize: 'https://cdn.bsky.app/photo',
								alt: 'Park',
								aspectRatio: { width: 1200, height: 800 }
							}
						]
					};
				return row;
			}
		});
		try {
			page.setDefaultTimeout(10000);
			await page.setViewportSize({ width, height: 900 });
			state.gallery.commentCount = 245;
			state.gallery.favCount = 26231;
			const release = Promise.withResolvers();
			await page.route(/social\.grain\.gallery\.getGalleries\?/, async (route) => {
				await release.promise;
				await route.fallback();
			});
			await page.goto(base);
			const native = (kind) => page.locator(`[data-atmosphere-kind="${kind}"]`);
			const post = page.locator('article[data-post-uri]').first();
			await post.locator('img[alt="Park"]').waitFor();
			await page.evaluate(() => document.fonts.ready);
			const [reply, , like, save, share] = await actionGeometry(post);
			assert.equal(reply.width, 17);
			assert.equal(reply.target, 36);
			assert.ok(reply.wideEnough);
			assert.deepEqual(
				await actionGeometry(native('blog')),
				single ? [reply, like, save, share] : [like, save, share]
			);
			const grain = native('grain');
			await grain.getByLabel('Loading gallery likes').waitFor();
			assert.deepEqual(await actionGeometry(grain), [reply, like, share]);
			release.resolve();
			await grain.getByLabel('Like gallery (26231)').waitFor();
			assert.deepEqual(await actionGeometry(grain), [reply, like, share]);
			for (const kind of ['event', 'livestream', 'review', 'repo']) {
				assert.deepEqual(await actionGeometry(native(kind)), [share], kind);
			}
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});

	test(`Blog and Grain actions stay in For You and share reader state at ${width}px`, async () => {
		const { browser, page, state, errors } = await open({
			skeleton: [{ record: BLOG_URI }, { record: GRAIN_URI }]
		});
		try {
			page.setDefaultTimeout(10000);
			await page.setViewportSize({ width, height: 780 });
			await page.goto(`${base}/`);
			const actions = (kind) =>
				page.locator(`[data-atmosphere-kind="${kind}"] [data-atmosphere-actions]`);
			const blog = actions('blog');
			const grain = actions('grain');
			const ready = (row, name) => row.getByRole('button', { name, exact: true, disabled: false });
			for (const row of [blog, grain]) {
				await row.scrollIntoViewIfNeeded();
				const boxes = await row
					.getByRole('button')
					.evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().toJSON()));
				assert.equal(boxes.length, 3);
				assert.ok(
					boxes.every(
						(b, i) => b.left >= 0 && b.right <= width && (!i || boxes[i - 1].right <= b.left)
					)
				);
			}
			state.failNext = 'social.grain.favorite';
			await ready(grain, 'Like gallery (2)').click();
			await page.getByText('Couldn’t update your like. Try again.').waitFor();
			await ready(grain, 'Like gallery (2)').press('Enter');
			await ready(grain, 'Like gallery (3)').waitFor();
			assert.equal(state.writes.at(-1).record.subject, GRAIN_URI);
			assert.equal(state.writes.at(-1).rkey, state.writes.at(-2).rkey);
			await shot(page, `feed-grain-${width}`);
			await ready(grain, 'Gallery comments (0)').click();
			const dialog = page.getByRole('dialog', { name: 'Gallery comments' });
			const draft = dialog.getByLabel('Public comment');
			await draft.fill('Beautiful photos');
			state.failNext = 'social.grain.comment';
			await ready(dialog, 'Post').click();
			await dialog.getByRole('alert').waitFor();
			assert.equal(await draft.inputValue(), 'Beautiful photos');
			await ready(dialog, 'Post').click();
			await dialog.getByText('Beautiful photos', { exact: true }).waitFor();
			assert.equal(state.writes.at(-1).record.subject, GRAIN_URI);
			assert.equal(state.writes.at(-1).record.text, 'Beautiful photos');
			await page.keyboard.press('Escape');
			await ready(grain, 'Gallery comments (1)').waitFor();
			state.failNext = 'site.standard.graph.recommend';
			await ready(blog, 'Recommend').click();
			await page.getByText('Fixture write rejected').waitFor();
			await ready(blog, 'Recommend').press('Enter');
			await ready(blog, 'Undo recommendation').waitFor();
			assert.equal(state.writes.at(-1).record.document, BLOG_URI);
			await ready(blog, 'Subscribe to publication').click();
			await ready(blog, 'Unsubscribe from publication').waitFor();
			assert.equal(
				state.writes.at(-1).record.publication,
				`at://${writer.did}/site.standard.publication/3pub`
			);
			assert.ok(state.writes.every((w) => w.repo === alice.did));
			assert.equal(page.url(), `${base}/`);
			assert.equal(page.context().pages().length, 1);
			assert.equal(await page.getByRole('dialog').count(), 0);
			await shot(page, `feed-blog-${width}`);
			await page.getByRole('link', { name: 'Writer writes about Atmosphere' }).click();
			await page.waitForURL(`**/profile/${writer.handle}/blog/${BLOG_RKEY}`);
			await ready(page, 'Undo recommendation').waitFor();
			await ready(page, 'Unsubscribe from publication').waitFor();
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});

	test(`Feed controls refresh in place and filter the actual skeleton at ${width}px`, async () => {
		const { browser, page, state, errors } = await open({ localSettings: { appsOff: ['grain'] } });
		try {
			await page.setViewportSize({ width, height: 720 });
			await page.goto(`${base}/`);
			const feed = page.locator(`[data-home-feed="${FOR_YOU_URI}"]`);
			const first = feed.getByText('For You post number 0');
			await first.waitFor();
			const button = (name) => page.getByRole('button', { name, exact: true });
			const filter = button('Filter For You');
			const picker = page.getByRole('dialog', { name: 'Filter For You' });
			const blog = picker.getByLabel('Blog posts');
			await filter.press('Enter');
			await blog.waitFor();
			assert.equal(await picker.getByLabel('Photo galleries').count(), 0);
			assert.equal(await picker.getByLabel('Movie and TV reviews').isChecked(), true);
			assert.equal(await picker.getByLabel('Repositories').isChecked(), true);
			assert.equal(await picker.getByLabel(/snippet/i).count(), 0);
			const box = await picker.boundingBox();
			assert.ok(box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 720);
			await shot(page, `feed-filter-${width}`);
			await page.keyboard.press('Escape');
			await picker.waitFor({ state: 'hidden' });
			await filter.click();
			await button('None').click();
			await blog.check();
			const skeleton = () =>
				page.waitForRequest((request) =>
					request.url().includes('club.foryou.feed.getFeedSkeleton')
				);
			const subset = skeleton();
			await button('Apply').click();
			assert.equal(
				new URL((await subset).url()).searchParams.get('nsid'),
				'site.standard.document'
			);
			await first.waitFor();
			await page.reload();
			await first.waitFor();
			await filter.click();
			assert.equal(await blog.isChecked(), true);
			assert.equal(await picker.getByLabel('Events').isChecked(), false);
			await button('None').click();
			const posts = () =>
				page.waitForRequest(
					(request) =>
						new URL(request.url()).searchParams.get('feed') === FOR_YOU_URI &&
						request.url().includes('app.bsky.feed.getFeed?')
				);
			await Promise.all([posts(), button('Apply').click()]);
			await first.waitFor();
			assert.equal(await feed.locator('[data-atmosphere-uri]').count(), 0);
			const calls = state.skeletonCalls;
			const origin = await page.evaluate(() => performance.timeOrigin);
			await Promise.all([posts(), button('Refresh feed').click()]);
			await first.waitFor();
			assert.equal(await page.evaluate(() => performance.timeOrigin), origin);
			assert.equal(state.skeletonCalls, calls);
			await filter.click();
			await button('All').click();
			const all = skeleton();
			await button('Apply').click();
			const nsids = new URL((await all).url()).searchParams.get('nsid');
			assert.equal(
				nsids,
				'site.standard.document,community.lexicon.calendar.event,place.stream.livestream,social.popfeed.feed.review,sh.tangled.repo'
			);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});
}

test('Settings -> Apps toggles Show in For You cleanly without jargon', async () => {
	const { browser, page, errors } = await open();
	try {
		await page.goto(`${base}/settings/apps`);
		const toggle = page.getByLabel(/Show in For You/);
		await toggle.waitFor();
		assert.equal(await toggle.isChecked(), true);

		const copy = await page.locator('main').innerText();
		assert.doesNotMatch(copy, /at\s*protocol|atproto/i);
		assert.match(
			copy,
			/blog posts, events, photo galleries, live streams, reviews and repositories/i
		);

		await toggle.uncheck();
		const savedOff = await page.evaluate(() =>
			JSON.parse(localStorage.getItem('atmo-social:settings') ?? '{}')
		);
		assert.equal(savedOff.atmosphereInForYou, false);

		await page.reload();
		await page.getByLabel(/Show in For You/).waitFor();
		assert.equal(await page.getByLabel(/Show in For You/).isChecked(), false);

		await page.getByLabel(/Show in For You/).check();
		const savedOn = await page.evaluate(() =>
			JSON.parse(localStorage.getItem('atmo-social:settings') ?? '{}')
		);
		assert.equal(savedOn.atmosphereInForYou, true);

		await shot(page, 'settings-apps');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('For You blends blog, event, Grain gallery, and live stream rows with J/K nav and warnings', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/`);
		await page.getByText('For You post number 0').waitFor();

		// Wait for Atmosphere items hydrated from club.foryou.feed.getFeedSkeleton.
		const blogRow = page.locator(`article[data-atmosphere-uri="${BLOG_URI}"]`);
		await blogRow.waitFor({ timeout: 10_000 });
		assert.match(await blogRow.innerText(), /Writer writes about Atmosphere/);
		assert.match(await blogRow.innerText(), /Writer's Notebook/);
		const activity = (row) => row.locator('[data-atmosphere-activity]').innerText();
		assert.match(await activity(blogRow), /Writer\s+wrote in\s+Writer/);
		assert.match(await blogRow.locator('[data-atmosphere-provenance]').innerText(), /article/i);

		// Verify the real XRPC proxy header and NSID filter sent to foryou.club.
		assert.ok(state.skeletonRequests.length >= 1, 'expected at least one skeleton call');
		assert.equal(state.skeletonRequests[0].proxy, 'did:web:foryou.club#fy_club');
		assert.equal(
			state.skeletonRequests[0].nsid,
			'site.standard.document,community.lexicon.calendar.event,social.grain.gallery,place.stream.livestream,social.popfeed.feed.review,sh.tangled.repo'
		);

		// Verify author moderation batching ran via app.bsky.actor.getProfiles before any PDS lookup.
		assert.ok(
			state.profileBatches.some(
				(batch) =>
					batch.includes(writer.did) &&
					batch.includes(host.did) &&
					batch.includes(photographer.did) &&
					batch.includes(streamer.did) &&
					batch.includes(warned.did) &&
					batch.includes(muted.did)
			),
			'expected batched app.bsky.actor.getProfiles lookup for all candidate authors'
		);
		assert.equal(
			state.pdsLookups.includes(muted.did) || state.pdsLookups.includes(muted.handle),
			false,
			'muted author PDS must never be contacted'
		);

		const eventRow = page.locator(`article[data-atmosphere-uri="${EVENT_URI}"]`);
		await eventRow.waitFor();
		assert.match(await eventRow.innerText(), /Atmosphere Meetup Berlin/);
		// A followed friend going leads the row; unfollowed RSVPs and the organizer do not.
		assert.match(await activity(eventRow), /Friend\s+is going/);
		assert.doesNotMatch(await activity(eventRow), /Stranger|Host|is hosting/);
		// The going faces leave out the muted account, and its avatar is never loaded.
		await page.waitForFunction(
			(uri) =>
				document.querySelectorAll(`article[data-atmosphere-uri="${uri}"] img[src*="avatar"]`)
					.length >= 2,
			EVENT_URI
		);
		const faces = await eventRow
			.locator('img[src*="avatar"]')
			.evaluateAll((imgs) => imgs.map((img) => img.getAttribute('src')));
		assert.equal(
			faces.some((src) => src.includes(muted.did)),
			false,
			`muted face shown: ${faces}`
		);
		assert.equal(
			state.images.some((path) => path.includes(`avatar${muted.did.slice(8)}`)),
			false,
			'muted going avatar must not load'
		);
		// Inline RSVP works without leaving the feed.
		await eventRow.getByRole('button', { name: 'Go' }).click();
		await eventRow.getByRole('button', { name: 'Going' }).waitFor();
		assert.ok(
			state.writes.some((w) => w.collection === 'community.lexicon.calendar.rsvp'),
			'expected RSVP record write'
		);

		const grainRow = page.locator(`article[data-atmosphere-uri="${GRAIN_URI}"]`);
		await grainRow.waitFor();
		assert.match(await grainRow.innerText(), /Autumn in Kyoto/);
		assert.match(await grainRow.innerText(), /Gallery on Grain ↗/i);
		assert.match(await activity(grainRow), /Photographer\s+shared \d+ photos?/);
		assert.match(await grainRow.innerText(), /2 photos/);
		// Clicking a Grain photo opens the lightbox.
		await grainRow.getByRole('button', { name: /View image: Red torii gates/ }).click();
		await page.getByRole('button', { name: 'Close' }).waitFor();
		await page.keyboard.press('Escape');

		const streamRow = page.locator(`article[data-atmosphere-uri="${STREAM_URI}"]`);
		await streamRow.waitFor();
		assert.match(await streamRow.innerText(), /Live coding Atmosphere feeds/);
		assert.match(await streamRow.innerText(), /42 watching/);
		assert.match(await activity(streamRow), /Streamer\s+is live/);

		for (const row of [blogRow, eventRow, grainRow, streamRow]) {
			assert.equal(
				await row
					.locator('[data-atmosphere-actions]')
					.getByRole('button', { name: 'Share' })
					.count(),
				1
			);
		}

		// Muted author's Atmosphere item is excluded.
		assert.equal(await page.locator(`article[data-atmosphere-uri*="${muted.did}"]`).count(), 0);

		// Warned author's Atmosphere item is gated behind Show and loads no images beforehand.
		const warnedRow = page.locator(`article[data-atmosphere-uri="${WARNED_BLOG_URI}"]`);
		await warnedRow.waitFor();
		assert.equal(await warnedRow.locator('[data-atmosphere-warning]').count(), 1);
		assert.equal(
			state.images.some((path) => path.includes(warned.did)),
			false,
			'warned author images must not load before Show'
		);
		assert.equal(await warnedRow.locator('[data-blog-actions]').count(), 0);
		await warnedRow.getByRole('button', { name: 'Show' }).click();
		await warnedRow.locator('[data-blog-actions]').waitFor();
		await warnedRow.getByText('Warned writes about Atmosphere').waitFor();

		// J/K steps across posts and Atmosphere rows; L on an Atmosphere row does not like anything.
		await page.locator('article[data-post-uri]').first().focus();
		for (let i = 0; i < 6; i++) await page.keyboard.press('j');
		const focusedKind = await page.evaluate(() =>
			document.activeElement?.getAttribute('data-atmosphere-kind')
		);
		assert.ok(
			['blog', 'event', 'grain', 'livestream'].includes(focusedKind ?? '') ||
				(await page.evaluate(() => !!document.activeElement?.hasAttribute('data-post-uri'))),
			'J moved focus along feed rows'
		);

		await blogRow.focus();
		const likesBefore = state.likes.length;
		await page.keyboard.press('l');
		await page.waitForTimeout(150);
		assert.equal(state.likes.length, likesBefore, 'L on an Atmosphere row must be a no-op');

		// Pressing Enter on the focused blog row opens the blog reader.
		await page.keyboard.press('Enter');
		await page.waitForURL(new RegExp(`/profile/${writer.handle}/blog/${BLOG_RKEY}`));

		// The original article may already count as seen. Offer an unread one on warm reload.
		const unread = `at://${writer.did}/site.standard.document/3kfreshhhhhhh`;
		state.skeleton = [{ record: unread }];
		await page.goto(`${base}/`);
		await page.reload();
		await page.getByText('For You post number 0').waitFor();
		await page.locator(`article[data-atmosphere-uri="${unread}"]`).waitFor({ timeout: 10_000 });

		await shot(page, 'foryou-blended');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

for (const width of [1200, 375]) {
	test(`Public film controls keep focus and spoilers intact at ${width}px`, async () => {
		const { browser, page, state, errors } = await open({ skeleton: [{ record: reviewUri }] });
		try {
			await page.setViewportSize({ width, height: 760 });
			await page.goto(`${base}/`);
			const trigger = page.getByRole('button', { name: 'Rate or add A Film to watchlist' });
			await trigger.waitFor({ timeout: 20000 });
			assert.equal(state.libraryReads, 0);
			assert.deepEqual(state.catalogRequests, []);
			await trigger.press('Enter');
			const dialog = page.getByRole('dialog', { name: 'Rate or add A Film to watchlist' });
			const first = dialog.getByRole('radio').first();
			await first.waitFor({ timeout: 10000 });
			assert.deepEqual(state.catalogRequests, []);
			await dialog.getByText('A Film (2001)').waitFor();
			assert.ok(
				await dialog
					.getByRole('button', { name: 'Close', exact: true })
					.evaluate((el) => el === document.activeElement)
			);
			assert.equal(await dialog.getByRole('radio', { checked: true }).count(), 0);
			assert.ok(await dialog.getByRole('button', { name: 'Save rating' }).isDisabled());
			const rect = await dialog.boundingBox();
			assert.ok(rect.x >= 0 && rect.x + rect.width <= width);
			await first.press('Space');
			assert.equal(state.writes.length, 0);
			assert.equal(await first.evaluate((el) => el === document.activeElement), true);
			await dialog.getByRole('button', { name: 'Save rating' }).click();
			await dialog.getByRole('button', { name: 'Clear latest rating', disabled: false }).waitFor();
			assert.equal(state.writes.at(-1).writes[0].value.rating, 1);
			assert.deepEqual(state.writes.at(-1).writes[0].value.genres, ['Comedy']);
			assert.equal(await first.evaluate((el) => el === document.activeElement), true);
			await dialog.getByRole('button', { name: 'Add to watchlist' }).click();
			await dialog.getByRole('button', { name: 'Remove from watchlist' }).click();
			await dialog.getByRole('button', { name: 'Add to watchlist' }).waitFor();
			await dialog.getByRole('button', { name: 'Clear latest rating' }).click();
			await dialog
				.getByRole('button', { name: 'Clear latest rating' })
				.waitFor({ state: 'detached' });
			assert.equal(state.writes.length, 4);
			await page.keyboard.press('Escape');
			await page.waitForFunction(
				() =>
					document.activeElement?.getAttribute('aria-label') === 'Rate or add A Film to watchlist'
			);
			assert.ok(await page.getByRole('button', { name: 'Show review' }).isVisible());
			assert.equal(page.context().pages().length, 1);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	});
}

test('a first review confirms public details, saves only my text and uploads the displayed poster', async () => {
	const { browser, page, state, errors } = await open({ skeleton: [{ record: reviewUri }] });
	try {
		state.ownedTitle = null;
		state.reviewPoster = true;
		await page.goto(`${base}/`);
		await page.getByRole('button', { name: 'Rate or add A Film to watchlist' }).click();
		const dialog = page.getByRole('dialog', { name: 'Rate or add A Film to watchlist' });
		await dialog.getByText('Drama').waitFor({ timeout: 10000 });
		await dialog.getByRole('img', { name: 'Poster for A Film' }).waitFor();
		assert.equal(
			await dialog.getByRole('link', { name: 'TMDB 123' }).getAttribute('href'),
			'https://www.themoviedb.org/movie/123'
		);
		await dialog.getByRole('radio').first().press('Space');
		await dialog.getByRole('textbox', { name: 'Your review' }).fill('My own take');
		assert.deepEqual(state.writes, []);
		assert.deepEqual(state.uploads, []);
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await dialog.getByRole('button', { name: 'Clear latest rating' }).waitFor({ timeout: 10000 });
		assert.equal(state.uploads.length, 1);
		assert.equal(state.writes.length, 1);
		const review = state.writes[0].writes[0].value;
		assert.equal(review.text, 'My own take');
		assert.equal(review.containsSpoilers, false);
		assert.equal(review.rating, 1);
		assert.equal(review.poster.ref.$link, PHOTO_2);
		assert.equal(review.posterUrl, undefined);
		assert.deepEqual(state.catalogRequests, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a rejected first review keeps the draft on reload and never retries the batch', async () => {
	const { browser, page, state, errors } = await open({ skeleton: [{ record: reviewUri }] });
	try {
		state.ownedTitle = null;
		state.failNext = 'com.atproto.repo.applyWrites';
		await page.goto(`${base}/`);
		await page.getByRole('button', { name: 'Rate or add A Film to watchlist' }).click();
		const dialog = page.getByRole('dialog', { name: 'Rate or add A Film to watchlist' });
		await dialog.getByRole('radio').first().press('Space');
		const draft = dialog.getByRole('textbox', { name: 'Your review' });
		await draft.fill('Still here');
		const spoiler = dialog.getByRole('checkbox', { name: 'Contains spoilers' });
		await spoiler.check();
		await dialog.getByRole('button', { name: 'Save review' }).click();
		await dialog.getByText('Change not confirmed. Reload to check.').waitFor({ timeout: 10000 });
		await dialog.getByRole('button', { name: 'Reload' }).click();
		assert.equal(await draft.inputValue(), 'Still here');
		assert.ok(await spoiler.isChecked());
		assert.deepEqual(state.writes, []);
		await dialog.getByRole('button', { name: 'Add to watchlist' }).click();
		await dialog.getByRole('button', { name: 'Remove from watchlist' }).waitFor({ timeout: 10000 });
		assert.equal(state.writes.length, 1);
		assert.equal(state.writes[0].writes[1].value.title, 'A Film');
		assert.equal(state.writes[0].writes[1].value.text, undefined);
		assert.deepEqual(state.catalogRequests, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a different owned title blocks edits and links to Watch', async () => {
	const { browser, page, state, errors } = await open({ skeleton: [{ record: reviewUri }] });
	try {
		state.ownedTitle = 'A different film';
		await page.goto(`${base}/`);
		await page.getByRole('button', { name: 'Rate or add A Film to watchlist' }).click();
		const dialog = page.getByRole('dialog', { name: 'Rate or add A Film to watchlist' });
		await dialog.getByText(/library lists “A different film”/).waitFor({ timeout: 10000 });
		assert.equal(
			await dialog.getByRole('link', { name: 'Open on atmo.watch' }).getAttribute('href'),
			'https://atmo.watch/movie/123'
		);
		assert.equal(await dialog.getByRole('radio').count(), 0);
		assert.equal(await dialog.getByRole('button', { name: 'Add to watchlist' }).count(), 0);
		assert.deepEqual(state.catalogRequests, []);
		assert.deepEqual(state.writes, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('Native review and repo rows reveal spoilers, share and star without opening the row', async () => {
	const { browser, page, state, errors } = await open({
		skeleton: [{ record: reviewUri }, { record: repoUri }, { record: repoUri }]
	});
	try {
		await page.addInitScript(() =>
			Object.defineProperty(navigator, 'clipboard', {
				value: {
					writeText: async (text) => {
						window.copied = text;
					}
				}
			})
		);
		await page.goto(`${base}/`);
		const review = page.locator('[data-atmosphere-kind="review"]');
		const repo = page.locator('[data-atmosphere-kind="repo"]');
		await review.getByRole('button', { name: 'Show review' }).click({ timeout: 15000 });
		await review.getByText('The big twist').waitFor();
		await review.getByRole('button', { name: /^Like this review/ }).press('Enter');
		await review.getByRole('button', { name: /^Unlike this review/, disabled: false }).waitFor();
		const like = state.writes.at(-1);
		assert.equal(like.repo, alice.did);
		assert.equal(like.collection, 'social.popfeed.feed.like');
		assert.equal(like.record.subjectUri, reviewUri);
		assert.equal(like.record.subjectType, 'review');
		assert.equal(page.context().pages().length, 1);
		await review.getByRole('button', { name: 'Share', exact: true }).click();
		assert.equal(
			await page.evaluate(() => window.copied),
			`https://atmo.watch/profile/${writer.did}/review/3movie`
		);
		await repo.scrollIntoViewIfNeeded({ timeout: 10000 });
		await repo.getByRole('button', { name: 'Star', pressed: false }).click({ timeout: 10000 });
		// Pressed is optimistic; wait for the fixture PDS response as well.
		await repo
			.getByRole('button', { name: 'Star', pressed: true })
			.and(repo.locator('[aria-busy="false"]'))
			.waitFor({ timeout: 5000 });
		assert.ok(state.writes.some((write) => write.collection === 'org.tangled.feed.star'));
		await repo.getByRole('button', { name: 'Share', exact: true }).click();
		assert.match(
			await page.evaluate(() => window.copied),
			/^https:\/\/tangled\.org\/[^/]+\/hello$/
		);
		assert.equal(await repo.count(), 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('Disabling Show in For You, disabling an app, and Daylight For You behave cleanly', async () => {
	const { browser, page, state, errors } = await open({
		localSettings: { atmosphereInForYou: false }
	});
	try {
		await page.goto(`${base}/`);
		await page.getByText('For You post number 0').waitFor();
		await page.waitForTimeout(400);
		assert.equal(state.skeletonCalls, 0);
		assert.equal(await page.locator('article[data-atmosphere-uri]').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}

	// Disabling Grain in Settings -> Apps omits social.grain.gallery from the skeleton query and feed.
	const noGrain = await open({ localSettings: { appsOff: ['grain'] } });
	try {
		await noGrain.page.goto(`${base}/`);
		await noGrain.page.locator(`article[data-atmosphere-uri="${BLOG_URI}"]`).waitFor({
			timeout: 10_000
		});
		assert.equal(
			noGrain.state.skeletonRequests[0]?.nsid,
			'site.standard.document,community.lexicon.calendar.event,place.stream.livestream,social.popfeed.feed.review,sh.tangled.repo'
		);
		assert.equal(
			await noGrain.page.locator(`article[data-atmosphere-uri="${GRAIN_URI}"]`).count(),
			0
		);
		assert.deepEqual(noGrain.errors, []);
	} finally {
		await noGrain.browser.close();
	}

	// Daylight For You never requests Atmosphere items when For You is not pinned alongside it.
	const daylightOnlyPrefs = [
		{
			$type: 'app.bsky.actor.defs#savedFeedsPrefV2',
			items: [
				{ id: 'daylight', type: 'feed', value: DAYLIGHT_URI, pinned: true },
				{ id: 'following', type: 'timeline', value: 'following', pinned: true }
			]
		}
	];
	const daylight = await open({ homeTab: DAYLIGHT_URI, prefs: daylightOnlyPrefs });
	try {
		await daylight.page.goto(`${base}/`);
		await daylight.page.getByText('For You post number 0').waitFor();
		assert.equal(await daylight.page.getByRole('button', { name: 'Filter For You' }).count(), 0);
		await Promise.all([
			daylight.page.waitForRequest(
				(request) => new URL(request.url()).searchParams.get('feed') === DAYLIGHT_URI
			),
			daylight.page.getByRole('button', { name: 'Refresh feed' }).click()
		]);
		assert.equal(daylight.state.skeletonCalls, 0);
		assert.equal(await daylight.page.locator('article[data-atmosphere-uri]').count(), 0);
		assert.deepEqual(daylight.errors, []);
	} finally {
		await daylight.browser.close();
	}

	// Even when For You is also pinned (warm-preloaded by Home), Daylight renders zero Atmosphere rows.
	const daylightWithForYou = await open({ homeTab: DAYLIGHT_URI });
	try {
		await daylightWithForYou.page.goto(`${base}/`);
		await daylightWithForYou.page.getByText('For You post number 0').waitFor();
		await daylightWithForYou.page.waitForTimeout(400);
		assert.equal(await daylightWithForYou.page.locator('article[data-atmosphere-uri]').count(), 0);
		assert.deepEqual(daylightWithForYou.errors, []);
	} finally {
		await daylightWithForYou.browser.close();
	}
});

test('For You fails open cleanly when foryou.club returns 500 or 429', async () => {
	for (const { status, headers } of [
		{ status: 500, headers: {} },
		{ status: 429, headers: { 'retry-after': '30' } }
	]) {
		const { browser, page, state, errors } = await open({
			skeletonStatus: status,
			skeletonHeaders: headers
		});
		try {
			await page.goto(`${base}/`);
			await page.getByText('For You post number 0').waitFor();
			await page.getByText('For You post number 5').waitFor();
			await page.waitForTimeout(300);
			assert.equal(state.skeletonCalls, 1, `expected one skeleton attempt on HTTP ${status}`);
			assert.equal(await page.locator('article[data-atmosphere-uri]').count(), 0);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('A hung foryou.club does not hold up For You posts', async () => {
	const { browser, page, state, errors } = await open({ skeletonHang: true });
	try {
		const started = Date.now();
		await page.goto(`${base}/`);
		await page.getByText('For You post number 0').waitFor({ timeout: 8000 });
		await page.getByText('For You post number 24').waitFor();
		// The page waits for the companion about 3 s at most, on top of loading the app.
		assert.ok(Date.now() - started < 8000, `posts took ${Date.now() - started} ms`);
		assert.ok(state.skeletonCalls >= 1);
		assert.equal(await page.locator('article[data-atmosphere-uri]').count(), 0);
		assert.equal(await page.getByRole('button', { name: 'Try again' }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('Refreshing For You after reading its Atmosphere rows brings different ones', async () => {
	// Skeleton pages of five blog posts each.
	const doc = (n) => `at://${writer.did}/site.standard.document/3kdoc${String(n).padStart(6, '0')}`;
	const { browser, page, state, errors } = await open({
		feedPages: 10,
		skeleton: (url) => {
			const start = Number(url.searchParams.get('cursor') ?? 0);
			return {
				feed: [0, 1, 2, 3, 4].map((i) => ({ record: doc(start + i) })),
				cursor: start < 60 ? String(start + 5) : undefined
			};
		}
	});
	// With linked Kit modules Vite can serve more than Chromium’s first 250 resources
	// before seen.ts. Keep its exact module URL so we read the app’s live instance.
	await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
	/** Scroll a row onto the screen and wait until it counts as seen. */
	const isSeen = (uri) =>
		page.evaluate(async (uri) => {
			const entry = performance
				.getEntriesByType('resource')
				.find((e) => new URL(e.name).pathname === '/src/lib/atmosphere/seen.ts');
			if (!entry) throw new Error('Missing seen.ts resource timing entry');
			return (await import(entry.name)).isSeen(uri);
		}, uri);
	const read = async (uri) => {
		await page.locator(`article[data-atmosphere-uri="${uri}"]`).scrollIntoViewIfNeeded();
		for (let tries = 0; tries < 50 && !(await isSeen(uri)); tries++) await page.waitForTimeout(100);
		assert.ok(await isSeen(uri), `${uri} never counted as seen`);
	};
	const shown = () =>
		page
			.locator('article[data-atmosphere-uri]')
			.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-atmosphere-uri')));
	try {
		await page.goto(`${base}/`);
		await page.getByText('For You post number 0').waitFor();
		await page.locator('article[data-atmosphere-uri]').first().waitFor({ timeout: 10_000 });
		const before = await shown();
		assert.ok(before.length >= 3, `expected a few Atmosphere rows, got ${before.length}`);

		// Fetched is not seen: rows below the fold do not count yet.
		await page.waitForTimeout(1500);
		assert.equal(await isSeen(before.at(-1)), false);
		// Each row counts as seen once it has been mostly on screen for about a second.
		for (const uri of before) await read(uri);
		// Within one visit nothing changes: rows on screen stay, more may come below.
		const onScreen = await shown();
		assert.deepEqual(onScreen.slice(0, before.length), before);

		// Choosing Home again reloads the feed.
		const calls = state.skeletonCalls;
		// The refresh starts the Atmosphere feed over from its first page.
		const firstPages = () => state.skeletonRequests.filter((r) => !r.cursor).length;
		const startedOver = firstPages();
		await page.getByRole('link', { name: 'Home' }).first().click();
		for (let tries = 0; tries < 50 && firstPages() === startedOver; tries++)
			await page.waitForTimeout(100);
		assert.ok(firstPages() > startedOver, 'expected a fresh skeleton request');
		await page.waitForFunction(
			(old) =>
				![...document.querySelectorAll('article[data-atmosphere-uri]')].some((row) =>
					old.includes(row.getAttribute('data-atmosphere-uri'))
				),
			before
		);
		// A refresh that reads past seen items may take longer than the page waits for them;
		// they then come with the next page.
		for (let tries = 0; tries < 20 && !(await shown()).length; tries++) {
			await page.mouse.wheel(0, 4000);
			await page.waitForTimeout(500);
		}
		const after = await shown();
		assert.ok(state.skeletonCalls > calls);
		assert.equal(
			after.some((uri) => before.includes(uri)),
			false,
			`seen rows came back: ${after}`
		);
		// Only the rows read count, not every row that was fetched.
		assert.ok(after.length > 0);

		// A reload is a new visit too: the kept first page leaves out what was seen.
		for (const uri of after) await read(uri);
		await page.reload();
		await page.getByText('For You post number 0').waitFor();
		const reloaded = await shown();
		assert.equal(
			reloaded.some((uri) => before.includes(uri) || after.includes(uri)),
			false,
			`seen rows came back after a reload: ${reloaded}`
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
