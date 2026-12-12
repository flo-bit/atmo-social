// The blog app in a real browser against pnpm dev. Every request is mocked: authors' servers,
// the app view, atmo.blog's index and the sample it falls back to. No real account or post is
// read, and nothing is written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
/** With SCREENSHOTS=<folder>, the states the tests reach are saved there. */
const shot = (page, name) =>
	process.env.SCREENSHOTS
		? page.screenshot({ path: `${process.env.SCREENSHOTS}/${name}.png` })
		: undefined;
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const RECOMMEND = 'site.standard.graph.recommend';
const SUBSCRIPTION = 'site.standard.graph.subscription';
const date = '2026-11-18T12:00:00.000Z';
const person = (name, extra = {}) => ({
	did: `did:plc:${name}`,
	handle: `${name}.test`,
	displayName: name[0].toUpperCase() + name.slice(1),
	...extra
});
const alice = person('alice');
const poster = person('poster');
const clean = person('clean');
const hidden = person('hidden');
const noauth = person('noauth');
const adult = person('adult');
const muted = person('muted');
const gone = person('gone');
const broken = person('broken');
const bridged = person('bridged', { handle: 'example.com.web.brid.gy' });
const mirror = person('mirror');
/** An account with several pages of documents, in two publications. */
const prolific = person('prolific');
/** One whose publication's only post lies under hundreds of another publication's documents. */
const buried = person('buried');
/** A clean account whose post labels itself adult. */
const selfLabelled = person('selflabelled');
// Authors of mini-apps (tiles); a tile is only read from a DID of the real shape.
const tileDid = (letter) => `did:plc:${letter.repeat(24)}`;
const tiler = {
	did: 'did:plc:izttpdp3l6vss5crelt5kcux',
	handle: 'tiler.test',
	displayName: 'Tiler'
};
const tilerBlocked = { did: tileDid('b'), handle: 'tilerblocked.test', displayName: 'Blocked' };
const tilerBroken = { did: tileDid('c'), handle: 'tilerbroken.test', displayName: 'Broken' };
const tilerAdult = { did: tileDid('d'), handle: 'tileradult.test', displayName: 'Adult' };
const tilerWarned = { did: tileDid('e'), handle: 'tilerwarned.test', displayName: 'Warned' };
/** The server their records are on: a public name, as Kit asks no other. */
const TILE_PDS = 'tiles.fixture-host.org';
const tileUri = (who) => `at://${who.did}/ing.dasl.masl/3n3p2o7y7g22o`;
const TILE_SHOT = 'bafkreibmowpffr6mk4p5r7nsnalpafawjig4aqe3wmhqiiyvthub3whruq';
const tileRecord = (who) => ({
	$type: 'ing.dasl.masl',
	tile: {
		name: `Anatomy of a Protist by ${who.displayName}`,
		description: 'The parts of a cell.',
		screenshots: [{ src: '/shot.png' }],
		resources: {
			'/': { src: { $type: 'blob', ref: { $link: TILE_SHOT }, mimeType: 'text/html' } },
			'/shot.png': { src: { $type: 'blob', ref: { $link: TILE_SHOT }, mimeType: 'image/png' } }
		}
	}
});
/** Accounts with an avatar and a banner, to see whether either is asked for. */
const pictured = (name) => {
	const who = person(name);
	return {
		...who,
		avatar: `https://cdn.bsky.app/img/avatar/plain/${who.did}/avatar@jpeg`,
		banner: `https://cdn.bsky.app/img/banner/plain/${who.did}/banner@jpeg`
	};
};
const pFine = pictured('pfine');
const pBlocked = pictured('pblocked');
const pBlocking = pictured('pblocking');
const pMuted = pictured('pmuted');
const pHidden = pictured('phidden');
const pAdult = pictured('padult');
const pNoauth = pictured('pnoauth');
const shut = [pBlocked, pBlocking, pMuted, pHidden, pAdult];
const people = [
	pFine,
	pBlocked,
	pBlocking,
	pMuted,
	pHidden,
	pAdult,
	pNoauth,
	tiler,
	tilerBlocked,
	tilerBroken,
	tilerAdult,
	tilerWarned,
	alice,
	poster,
	clean,
	hidden,
	noauth,
	adult,
	muted,
	gone,
	broken,
	bridged,
	mirror,
	prolific,
	buried,
	selfLabelled
];
const label = (who, val, src = LABELER) => ({ src, uri: who.did, val, cts: date });
const labels = {
	[hidden.did]: [label(hidden, '!hide')],
	[noauth.did]: [label(noauth, '!no-unauthenticated', noauth.did)],
	[adult.did]: [label(adult, 'porn')],
	[tilerAdult.did]: [label(tilerAdult, 'porn')],
	[tilerWarned.did]: [label(tilerWarned, '!warn')],
	[pHidden.did]: [label(pHidden, '!hide')],
	[pAdult.did]: [label(pAdult, 'porn')],
	[pNoauth.did]: [label(pNoauth, '!no-unauthenticated', pNoauth.did)]
};
const viewers = {
	[muted.did]: { muted: true },
	[tilerBlocked.did]: { blocking: `at://${alice.did}/app.bsky.graph.block/b` },
	[pBlocked.did]: { blocking: `at://${alice.did}/app.bsky.graph.block/c` },
	[pBlocking.did]: { blockedBy: true },
	[pMuted.did]: { muted: true }
};
const find = (id) => people.find((who) => who.did === id || who.handle === id);
const profileOf = (id) => {
	const who = find(id);
	return who && { ...who, labels: labels[who.did] ?? [], viewer: viewers[who.did] ?? {} };
};

const COVER = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const INSIDE = 'bafkreibmowpffr6mk4p5r7nsnalpafawjig4aqe3wmhqiiyvthub3whruq';
const ICON = 'bafkreiefnl6obbto2bm3ucu3tujf77bs6yej43p5756qgawaeismht7l4i';
const blob = (cid) => ({ $type: 'blob', ref: { $link: cid }, mimeType: 'image/png', size: 10 });
const RKEY = '3kdocaaaaaaaa';
const OWN = '3kownaaaaaaaa';
const site = (who) => `https://${who.handle.split('.')[0]}.leaflet.pub`;
const publicationUri = (who, rkey = '3pub') => `at://${who.did}/site.standard.publication/${rkey}`;
const leafletBlock = (block) => ({ $type: 'pub.leaflet.pages.linearDocument#block', block });
const body = (who) => `Body text of ${who.displayName}`;
/** A Leaflet post with a cover and a picture in its text. */
const document = (who, { content = true } = {}) => ({
	$type: 'site.standard.document',
	...(who === selfLabelled
		? { labels: { $type: 'com.atproto.label.defs#selfLabels', values: [{ val: 'porn' }] } }
		: {}),
	site: publicationUri(who),
	path: `/${RKEY}`,
	title: `${who.displayName} writes`,
	// Long, as some are: a list shows two lines of it.
	description: `Opening of ${who.displayName}. ${'More of the same sentence. '.repeat(40)}`,
	publishedAt: date,
	coverImage: blob(COVER),
	...(content
		? {
				textContent: body(who),
				content: {
					$type: 'pub.leaflet.content',
					pages: [
						{
							$type: 'pub.leaflet.pages.linearDocument',
							blocks: [
								leafletBlock({
									$type: 'pub.leaflet.blocks.text',
									plaintext: body(who),
									facets: []
								}),
								leafletBlock({
									$type: 'pub.leaflet.blocks.image',
									image: blob(INSIDE),
									aspectRatio: { width: 1600, height: 900 },
									alt: ''
								})
							]
						}
					]
				}
			}
		: {})
});
const publication = (who) => ({
	$type: 'site.standard.publication',
	name: `${who.displayName}'s notes`,
	url: site(who),
	icon: blob(ICON)
});
/** One written on atmo.blog, in the account's second publication. */
const ownUrl = (who) => `https://atmo.blog/profile/${who.did}/publication/3own`;
const ownPublication = (who) => ({
	$type: 'site.standard.publication',
	name: `${who.displayName} on atmo.blog`,
	url: ownUrl(who)
});
const ownDocument = (who, { content = true } = {}) => ({
	$type: 'site.standard.document',
	site: publicationUri(who, '3own'),
	path: `/article/${OWN}`,
	title: `${who.displayName} in Markdown`,
	publishedAt: date,
	...(content
		? { content: { $type: 'blog.atmo.content.markdown', text: `Markdown of ${who.displayName}` } }
		: {})
});
/** A post on atmo.blog with lines that are mini-apps, far below its start. */
const TILED = '3ktileaaaaaaa';
const tiledDocument = (who) => ({
	...ownDocument(who),
	path: `/article/${TILED}`,
	title: `${who.displayName} with mini-apps`,
	content: {
		$type: 'blog.atmo.content.markdown',
		text: [
			'Top of the post',
			...Array.from({ length: 40 }, (_, index) => `Paragraph ${index} of a long post.`),
			'Here it is:',
			tileUri(tiler),
			'Blocked:',
			tileUri(tilerBlocked),
			'Broken:',
			tileUri(tilerBroken),
			'Adult:',
			tileUri(tilerAdult),
			'Warned:',
			tileUri(tilerWarned),
			// A handle is never resolved, and a sentence is not a line.
			'at://tiler.test/ing.dasl.masl/3n3p2o7y7g22o',
			`See ${tileUri(tiler)} inline.`,
			'End of the post'
		].join('\n\n')
	}
});
/** A post on atmo.blog with lines that are links to a Bluesky post and profile. */
const LINKED = '3klinkedaaaaa';
const linkedDocument = (who) => ({
	...ownDocument(who),
	path: `/article/${LINKED}`,
	title: `${who.displayName} links`,
	content: {
		$type: 'blog.atmo.content.markdown',
		text: [
			'Top of the post',
			...Array.from({ length: 40 }, (_, index) => `Paragraph ${index} of a long post.`),
			'A post:',
			`https://bsky.app/profile/${poster.handle}/post/embedded`,
			'The same by its address:',
			`at://${poster.did}/app.bsky.feed.post/second`,
			'A muted one:',
			`https://bsky.app/profile/${muted.handle}/post/quiet`,
			'A profile:',
			`https://bsky.app/profile/${poster.handle}`,
			'Profiles that get no card:',
			...[pFine, ...shut, pNoauth].map((who) => `https://bsky.app/profile/${who.handle}`),
			'Posts there is no way to show:',
			...[pAdult, pBlocked, pHidden].map(
				(who) => `https://bsky.app/profile/${who.handle}/post/pictured`
			),
			`In a sentence: [a feed](https://bsky.app/profile/${poster.handle}/feed/abc), [a tag](https://bsky.app/hashtag/protists), [settings](https://bsky.app/settings) and [elsewhere](https://example.com/page).`,
			'End of the post'
		].join('\n\n')
	}
});
/** Posts on atmo.blog that name the Bluesky post announcing them; its replies are the comments. */
const COMMENTED = {
	'3kcommentaaaa': 'talk',
	'3kcommentbbbb': 'deleted',
	'3kcommentcccc': 'failing',
	'3kcommentdddd': 'long',
	'3kcommenteeee': 'foreign',
	'3kcommentffff': 'moderated',
	'3kcommentgggg': 'hiddenroot',
	'3kcommenthhhh': 'adultroot'
};
const announcementUri = (who, name) => `at://${who.did}/app.bsky.feed.post/${name}`;
const commentedDocument = (who, rkey) => ({
	...ownDocument(who),
	path: `/article/${rkey}`,
	title: `${who.displayName} is answered`,
	content: {
		$type: 'blog.atmo.content.markdown',
		text: [
			'Top of the post',
			...Array.from({ length: 60 }, (_, index) => `Paragraph ${index} of a long post.`),
			'End of the post'
		].join('\n\n')
	},
	bskyPostRef: {
		// Someone else's post is not this post's announcement.
		uri: announcementUri(COMMENTED[rkey] === 'foreign' ? poster : who, COMMENTED[rkey]),
		cid: 'bafyreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy'
	}
});
/** A picture in a post, on the image CDN under its author's DID. */
const photo = (who, name) => ({
	$type: 'app.bsky.embed.images#view',
	images: [
		{
			thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${who.did}/${name}@jpeg`,
			fullsize: `https://cdn.bsky.app/img/feed_fullsize/plain/${who.did}/${name}@jpeg`,
			alt: '',
			aspectRatio: { width: 4, height: 3 }
		}
	]
});
const threadNode = (view, replies = []) => ({
	$type: 'app.bsky.feed.defs#threadViewPost',
	post: view,
	replies
});
const comment = (who, rkey, text, extra = {}) => ({
	...post(who, rkey),
	record: { $type: 'app.bsky.feed.post', text, createdAt: date },
	likeCount: 0,
	replyCount: 0,
	repostCount: 0,
	viewer: {},
	...extra
});
/** The announcement's thread, by its name; `state.written` are replies made in the test. */
function commentThread(name, state) {
	const root = comment(clean, name, 'I wrote a post', { replyCount: 4, likeCount: 5 });
	const as = (who) => ({ ...who, labels: labels[who.did] ?? [], viewer: viewers[who.did] ?? {} });
	if (name === 'hiddenroot')
		return threadNode({ ...root, labels: [{ ...label(clean, '!hide'), uri: root.uri }] }, [
			threadNode(comment(poster, 'h1', 'Under a hidden announcement'))
		]);
	if (name === 'adultroot')
		return threadNode({ ...root, labels: [{ ...label(clean, 'porn'), uri: root.uri }] }, [
			threadNode(comment(poster, 'h2', 'Under an adult announcement'))
		]);
	if (name === 'moderated')
		// The author hid two replies that are not shown anyway: nothing is offered to show.
		return threadNode(
			{
				...root,
				threadgate: {
					record: {
						hiddenReplies: ['m5', 'm7'].map(
							(rkey) =>
								`at://${(rkey === 'm5' ? pBlocked : pHidden).did}/app.bsky.feed.post/${rkey}`
						)
					}
				}
			},
			[
				threadNode(comment(poster, 'm1', 'An ordinary reply', { likeCount: 9 })),
				// Covered until Show, with nothing of it drawn or asked for.
				threadNode(
					comment(pMuted, 'm2', 'A muted reply', {
						author: as(pMuted),
						embed: photo(pMuted, 'reply')
					}),
					[threadNode(comment(poster, 'm2a', 'Under the muted reply'))]
				),
				threadNode(
					comment(poster, 'm3', 'A warned reply', {
						labels: [
							{ ...label(poster, '!warn'), uri: `at://${poster.did}/app.bsky.feed.post/m3` }
						],
						embed: photo(poster, 'warned')
					})
				),
				// Not there at all, with what is under them.
				threadNode(
					comment(pAdult, 'm4', 'An adult reply', {
						author: as(pAdult),
						embed: photo(pAdult, 'reply')
					}),
					[threadNode(comment(poster, 'm4a', 'Under the adult reply'))]
				),
				threadNode(comment(pBlocked, 'm5', 'A blocked reply', { author: as(pBlocked) })),
				threadNode(comment(pBlocking, 'm6', 'A blocking reply', { author: as(pBlocking) })),
				threadNode(comment(pHidden, 'm7', 'A hidden reply', { author: as(pHidden) })),
				threadNode(
					comment(poster, 'm8', 'A reply labelled adult', {
						labels: [{ ...label(poster, 'porn'), uri: `at://${poster.did}/app.bsky.feed.post/m8` }],
						embed: photo(poster, 'adult')
					})
				)
			]
		);
	if (name === 'long')
		return threadNode(
			root,
			Array.from({ length: 30 }, (_, index) =>
				threadNode(
					comment(poster, `l${index}`, `Long comment ${index}`, { likeCount: 100 - index })
				)
			)
		);
	return threadNode(root, [
		threadNode(comment(poster, 'c1', 'A first comment', { likeCount: 3, replyCount: 1 }), [
			threadNode(comment(clean, 'c2', 'The author answers'))
		]),
		threadNode(comment(alice, 'c3', 'A second comment', { likeCount: 1 })),
		// As on the thread page: a blocked account's reply is not there, nor one by an account
		// moderators have hidden.
		{
			$type: 'app.bsky.feed.defs#blockedPost',
			uri: `at://${muted.did}/app.bsky.feed.post/c4`,
			blocked: true,
			author: { did: muted.did }
		},
		threadNode(
			comment(hidden, 'c5', 'A hidden comment', {
				author: { ...hidden, labels: labels[hidden.did], viewer: {} }
			})
		),
		...state.written.map((record, index) =>
			threadNode(comment(alice, `w${index}`, record.text, { uri: record.uri }))
		)
	]);
}
/** As atmo.blog's index lists it: no content, with its publication. */
const indexed = (who, own = false) => ({
	uri: `at://${who.did}/site.standard.document/${own ? OWN : RKEY}`,
	cid: 'bafyreidummy',
	did: who.did,
	collection: 'site.standard.document',
	rkey: own ? OWN : RKEY,
	time_us: 1,
	value: own ? ownDocument(who, { content: false }) : document(who, { content: false }),
	recommendsCount: 3,
	publication: {
		did: who.did,
		collection: 'site.standard.publication',
		rkey: own ? '3own' : '3pub',
		time_us: 1,
		value: own ? ownPublication(who) : publication(who)
	}
});

const post = (author, rkey, embed) => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: `at://${author.did}/app.bsky.feed.post/${rkey}`,
	cid: 'bafyreidummy',
	author: { ...author, labels: [], viewer: {} },
	record: { $type: 'app.bsky.feed.post', text: `Post ${rkey}`, createdAt: date },
	...(embed ? { embed } : {}),
	labels: [],
	indexedAt: date
});
/** A link card that names `who`'s post, as Bluesky attaches a page's records to it. */
const cardFor = (who) => ({
	$type: 'app.bsky.embed.external#view',
	external: {
		uri: `https://${who.handle.split('.')[0]}.example/a-post`,
		title: `${who.displayName} writes`,
		description: '',
		thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${poster.did}/cardthumb`,
		associatedRefs: [
			{
				$type: 'com.atproto.repo.strongRef',
				cid: 'bafy',
				uri: `at://${who.did}/site.standard.document/${RKEY}`
			},
			{ $type: 'com.atproto.repo.strongRef', cid: 'bafy', uri: publicationUri(who) }
		]
	}
});

const ADULT_ON = [
	{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
	{
		$type: 'app.bsky.actor.defs#contentLabelPref',
		label: 'porn',
		visibility: 'warn',
		labelerDid: LABELER
	},
	// For labels an author puts on their own post: the reader's general setting.
	{ $type: 'app.bsky.actor.defs#contentLabelPref', label: 'porn', visibility: 'warn' }
];
const GIF = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');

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
 * A browser with everything mocked. `state` can be changed while it runs:
 * `failProfile` (DIDs whose lookup answers 500), `failProfiles` (the batch lookup),
 * `index` ('ok', 'busy' or 'down'), `listed` (who atmo.blog's index lists).
 */
async function open({
	signedIn = false,
	mobile = false,
	prefs = [],
	posts = {},
	feed = [],
	...initial
} = {}) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		hasTouch: mobile,
		serviceWorkers: 'block'
	});
	const state = {
		failProfile: [broken.did, tilerBroken.did],
		failProfiles: false,
		index: 'ok',
		listed: [clean],
		sample: [],
		/** Requests: pictures on Bluesky's CDN, record reads from authors' servers, and the rest by host. */
		images: [],
		records: [],
		hosts: [],
		/** Accounts asked of the DID directory, of the app view one at a time, and together. */
		directory: [],
		lookups: [],
		batched: [],
		/** Mini-app cards asked of this app's own endpoint, by their author's handle. */
		cards: [],
		/** Threads asked for, by the post's key; replies written; whether a thread read fails. */
		/** The reader's subscription records, newest first; deletes; cursors of a long document list. */
		subscriptions: [],
		recommendations: [],
		deletes: [],
		cursors: [],
		failSubscribe: false,
		threads: [],
		/** Posts asked for one by one, for cards in articles. */
		posts: [],
		writes: [],
		written: [],
		failThread: true,
		holdWrites: null,
		...initial
	};
	const json = (route, value, status = 200, headers = {}) =>
		route.fulfill({
			status,
			contentType: 'application/json',
			headers: {
				'access-control-allow-origin': '*',
				'access-control-expose-headers': '*',
				...headers
			},
			body: JSON.stringify(value)
		});
	await context.route(/^https:\/\//, async (route) => {
		const url = new URL(route.request().url());
		const nsid = url.pathname.split('/').at(-1);
		state.hosts.push(url.hostname);
		if (url.hostname === 'cdn.bsky.app') {
			state.images.push(decodeURIComponent(url.pathname));
			return route.fulfill({ status: 200, contentType: 'image/gif', body: GIF });
		}
		if (url.hostname === TILE_PDS) {
			// Only the record is served. A request for the mini-app's files is noted and never
			// answered, so a mini-app that was started stays starting.
			if (nsid !== 'com.atproto.repo.getRecord') return void state.records.push('tile-file');
			const who = find(url.searchParams.get('repo'));
			state.records.push(`${who?.handle}:tile`);
			return json(route, { uri: tileUri(who), cid: 'bafy', value: tileRecord(who) });
		}
		if (url.hostname === 'atmo.blog') {
			if (state.index === 'busy')
				return json(route, { error: 'RateLimitExceeded' }, 429, { 'retry-after': '30' });
			if (state.index === 'down') return json(route, { error: 'InternalServerError' }, 500);
			const records = state.listed.flatMap((who) =>
				who === clean ? [indexed(who), indexed(who, true)] : [indexed(who)]
			);
			return json(route, {
				records,
				profiles: state.listed.map((who) => ({ did: who.did, handle: who.handle }))
			});
		}
		if (url.hostname === 'ufos-api.microcosm.blue')
			return json(
				route,
				state.sample.map((who) => ({
					did: alice.did,
					collection: 'site.standard.graph.recommend',
					rkey: '3rec',
					record: { document: `at://${who.did}/site.standard.document/${RKEY}` }
				}))
			);
		if (nsid === 'com.bad-example.identity.resolveMiniDoc') {
			const who = find(url.searchParams.get('identifier'));
			if (!who) return json(route, { error: 'NotFound' }, 404);
			return json(route, {
				did: who.did,
				handle: who.handle,
				pds: who === bridged ? 'https://atproto.brid.gy' : 'https://pds.fixture.invalid'
			});
		}
		if (nsid === 'com.atproto.repo.getRecord') {
			const who = find(url.searchParams.get('repo'));
			const collection = url.searchParams.get('collection');
			const rkey = url.searchParams.get('rkey');
			state.records.push(`${who?.handle}:${collection}`);
			const value =
				collection === 'site.standard.document'
					? rkey === OWN
						? ownDocument(who)
						: rkey === TILED
							? tiledDocument(who)
							: rkey === LINKED
								? linkedDocument(who)
								: COMMENTED[rkey]
									? commentedDocument(who, rkey)
									: document(who)
					: collection === 'site.standard.publication'
						? rkey === '3own'
							? ownPublication(who)
							: publication(who)
						: undefined;
			if (!who || !value) return json(route, { error: 'RecordNotFound' }, 400);
			return json(route, { uri: `at://${who.did}/${collection}/${rkey}`, cid: 'bafy', value });
		}
		if (nsid === 'com.atproto.repo.listRecords') {
			const who = find(url.searchParams.get('repo'));
			const collection = url.searchParams.get('collection');
			state.records.push(`${who?.handle}:list:${collection}`);
			const record = (rkey, value, cid = 'bafy') => ({
				uri: `at://${who.did}/${collection}/${rkey}`,
				cid,
				value
			});
			if (collection === RECOMMEND)
				return json(route, {
					records: state.recommendations.map(({ rkey, value, cid }) => record(rkey, value, cid))
				});
			if (collection === SUBSCRIPTION) {
				state.records.push('subscriptions');
				return json(route, {
					records: state.subscriptions.map(({ rkey, value, cid }) => record(rkey, value, cid))
				});
			}
			if (collection === 'site.standard.document' && who === buried) {
				const at = Number(url.searchParams.get('cursor') ?? 0);
				state.cursors.push(String(at));
				const entry = (name, site) =>
					record(`3k${name}`, {
						...document(who),
						site: publicationUri(who, site),
						path: `/${name}`,
						title: `Buried ${name}`
					});
				return json(
					route,
					at < 7
						? { records: [entry(`other${at}`, '3other')], cursor: String(at + 1) }
						: { records: [entry('deep', '3pub')] }
				);
			}
			if (collection === 'site.standard.document' && who === prolific) {
				// Three pages: this publication's, another's, this publication's again.
				const cursor = url.searchParams.get('cursor') ?? '';
				state.cursors.push(cursor);
				const numbered = (name, site) => ({
					...document(who),
					site: publicationUri(who, site),
					path: `/${name}`,
					title: `Prolific ${name}`
				});
				const pages = {
					'': { names: ['a1', 'a2', 'a3'], site: '3pub', cursor: 'two' },
					two: { names: ['b1', 'b2'], site: '3other', cursor: 'three' },
					three: { names: ['c1', 'c2'], site: '3pub' }
				};
				const found = pages[cursor];
				return json(route, {
					records: found.names.map((name) => record(`3k${name}`, numbered(name, found.site))),
					cursor: found.cursor
				});
			}
			if (collection === 'site.standard.publication' && who !== mirror)
				return json(route, { records: [record('3pub', publication(who))] });
			if (collection === 'site.standard.document')
				return json(route, { records: [record(RKEY, document(who))] });
			return json(route, { records: [] });
		}
		if (nsid === 'com.atproto.repo.describeRepo') {
			const who = find(url.searchParams.get('repo'));
			return json(route, {
				collections: [
					'app.bsky.feed.post',
					'site.standard.document',
					...(who === mirror ? [] : ['site.standard.publication'])
				]
			});
		}
		if (url.hostname === 'plc.directory') {
			const did = decodeURIComponent(url.pathname.slice(1));
			state.directory.push(did);
			return json(route, {
				id: did,
				service: [
					{
						id: '#atproto_pds',
						type: 'AtprotoPersonalDataServer',
						serviceEndpoint:
							did.length === 32 ? `https://${TILE_PDS}` : 'https://pds.fixture.invalid'
					}
				]
			});
		}
		if (nsid === 'app.bsky.actor.getProfile') {
			const who = find(url.searchParams.get('actor'));
			state.lookups.push(who?.handle);
			if (who === gone)
				return json(
					route,
					{ error: 'AccountTakedown', message: 'Account has been taken down' },
					400
				);
			if (who && state.failProfile.includes(who.did))
				return json(route, { error: 'InternalServerError', message: 'Internal Server Error' }, 500);
			return json(route, profileOf(who?.did) ?? poster);
		}
		if (nsid === 'app.bsky.actor.getProfiles') {
			const actors = url.searchParams.getAll('actors');
			state.batched.push(...actors.map((did) => find(did)?.handle));
			if (state.failProfiles) return json(route, { error: 'InternalServerError' }, 500);
			// As the app view does: accounts it has taken down are simply not in the answer, and
			// one it cannot read just now neither.
			const profiles = actors
				.filter((did) => did !== gone.did && did !== tilerBroken.did)
				.map(profileOf)
				.filter(Boolean);
			return json(route, { profiles });
		}
		if (nsid === 'app.bsky.feed.getPostThread') {
			const rkey = url.searchParams.get('uri').split('/').at(-1);
			state.threads.push(rkey);
			if (rkey === 'deleted')
				return json(route, { error: 'NotFound', message: 'Post not found' }, 400);
			if (rkey === 'failing' && state.failThread)
				return json(route, { error: 'InternalServerError', message: 'Down' }, 500);
			if (['embedded', 'second'].includes(rkey))
				return json(route, {
					thread: threadNode(comment(poster, rkey, `Embedded post ${rkey}`))
				});
			if (['talk', 'failing', 'long', 'moderated', 'hiddenroot', 'adultroot'].includes(rkey))
				return json(route, { thread: commentThread(rkey, state) });
			return json(route, {
				thread: { $type: 'app.bsky.feed.defs#threadViewPost', post: posts[rkey], replies: [] }
			});
		}
		if (nsid === 'app.bsky.feed.getPosts') {
			const uris = url.searchParams.getAll('uris');
			state.posts.push(...uris);
			return json(route, {
				posts: uris.flatMap((uri) => {
					const [, , did, , rkey] = uri.split('/');
					const who = find(did);
					if (!who || rkey === 'missing') return [];
					return [
						comment(who, rkey, `Embedded post ${rkey}`, {
							author: { ...who, labels: labels[who.did] ?? [], viewer: viewers[who.did] ?? {} },
							...(rkey === 'pictured' ? { embed: photo(who, 'embedded') } : {})
						})
					];
				})
			});
		}
		if (nsid === 'com.atproto.repo.deleteRecord') {
			const input = route.request().postDataJSON();
			state.deletes.push({ host: url.hostname, ...input });
			const records = input.collection === RECOMMEND ? state.recommendations : state.subscriptions;
			const index = records.findIndex((entry) => entry.rkey === input.rkey);
			if (input.repo !== alice.did || index < 0 || input.swapRecord !== records[index].cid)
				return json(route, { error: 'InvalidSwap' }, 400);
			records.splice(index, 1);
			return json(route, {});
		}
		if (nsid === 'app.bsky.feed.getFeedGenerator')
			return json(route, { error: 'InvalidRequest', message: 'could not find feed' }, 400);
		if (nsid === 'app.bsky.unspecced.getPostThreadV2') return json(route, { thread: [] });
		if (nsid === 'com.atproto.repo.createRecord') {
			const input = route.request().postDataJSON();
			if (input.collection === RECOMMEND) {
				state.writes.push({ host: url.hostname, ...input });
				const rkey = `3rec${state.writes.length}`;
				const cid = `bafy${rkey}`;
				state.recommendations.push({ rkey, value: input.record, cid });
				return json(route, { uri: `at://${alice.did}/${RECOMMEND}/${rkey}`, cid });
			}
			if (input.collection === SUBSCRIPTION) {
				state.writes.push({ host: url.hostname, ...input });
				if (state.failSubscribe)
					return json(route, { error: 'InternalServerError', message: 'Down' }, 500);
				const rkey = `3sub${state.writes.length}`;
				const cid = `bafy${rkey}`;
				state.subscriptions.unshift({ rkey, value: input.record, cid });
				return json(route, { uri: `at://${alice.did}/${SUBSCRIPTION}/${rkey}`, cid });
			}
			const uri = `at://${alice.did}/${input.collection}/${input.rkey}`;
			state.writes.push({ host: url.hostname, ...input });
			if (state.holdWrites) await state.holdWrites;
			state.written.push({ uri, text: input.record.text });
			return json(route, { uri, cid: 'bafyreiconfirmed' });
		}
		if (nsid === 'app.bsky.feed.getAuthorFeed')
			return json(route, { feed: feed.map((entry) => ({ post: entry })) });
		if (nsid === 'com.atproto.identity.resolveHandle')
			return json(route, { did: find(url.searchParams.get('handle'))?.did ?? poster.did });
		if (nsid === 'app.bsky.actor.getPreferences') return json(route, { preferences: prefs });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		return json(route, {});
	});
	// A mini-app's card, from this app's own endpoint, as the Worker reads it from the record.
	await context.route(/\/api\/tile-card\?/, (route) => {
		const uri = new URL(route.request().url()).searchParams.get('uri');
		const who = find(uri.split('/')[2]);
		state.cards.push(who?.handle);
		if (!who) return json(route, null, 404);
		const { tile } = tileRecord(who);
		return json(route, {
			title: tile.name,
			description: tile.description,
			image: `https://cdn.bsky.app/img/feed_thumbnail/plain/${who.did}/${TILE_SHOT}@jpeg`,
			author: { did: who.did }
		});
	});
	const errors = [];
	const page = await context.newPage();
	if (process.env.DEBUG)
		page.on(
			'console',
			(message) => message.type() === 'error' && console.log(message.text().slice(0, 600))
		);
	page.on('pageerror', (error) => {
		if (process.env.DEBUG) console.log(error.stack);
		errors.push(String(error));
	});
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

const reader = (who, rkey = RKEY) => `${base}/profile/${who.handle}/blog/${rkey}`;
/** Pictures of `who` asked of the CDN: cover, pictures in the text, icon. */
const picturesOf = (state, who) =>
	state.images.filter((path) => path.includes(who.did) && !path.includes('cardthumb'));
const settle = (page) => page.waitForTimeout(700);
/** Nothing of the post is on the page: no text, no title, no picture, no way to show it. */
async function nothingShown(page, state, who) {
	await settle(page);
	const text = await page.locator('main').innerText();
	assert.ok(!text.includes(body(who)), 'the text is shown');
	assert.ok(!text.includes(`Opening of ${who.displayName}`), 'the opening is shown');
	assert.equal(await page.locator('main article').count(), 0, 'the article is drawn');
	assert.deepEqual(picturesOf(state, who), [], 'pictures were asked for');
	assert.equal(
		await page.getByRole('button', { name: /^Show/ }).count(),
		0,
		'there is a Show button'
	);
}

test('the reader shows a post once its author is known, with its pictures and its own address', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(reader(clean));
		await page.getByText(body(clean)).waitFor();
		assert.equal(await page.locator('[data-blog-post]').getAttribute('data-blog-post'), 'shown');
		assert.match(await page.locator('article h1').innerText(), /Clean writes/);
		assert.ok(
			picturesOf(state, clean).some((path) => path.includes(COVER)),
			'no cover'
		);
		assert.ok(
			picturesOf(state, clean).some((path) => path.includes(INSIDE)),
			'no picture in the text'
		);
		assert.equal(
			await page.getByRole('link', { name: /Read on clean\.leaflet\.pub/ }).getAttribute('href'),
			`${site(clean)}/${RKEY}`
		);
		// One written on atmo.blog: its address is its publication's plus the document's path.
		await page.goto(reader(clean, OWN));
		await page.getByText('Markdown of Clean').waitFor();
		assert.equal(
			await page.getByRole('link', { name: /Read on atmo\.blog/ }).getAttribute('href'),
			`${ownUrl(clean)}/article/${OWN}`
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the reader has no way past !hide, or past !no-unauthenticated when signed out', async () => {
	for (const signedIn of [false, true]) {
		const { browser, page, state, errors } = await open({ signedIn });
		try {
			await page.goto(reader(hidden));
			await page.getByText('Hidden by moderators').waitFor();
			await nothingShown(page, state, hidden);
			// Their own server was never asked: the verdict came first.
			assert.deepEqual(
				state.records.filter((read) => read.startsWith('hidden.test:')),
				[]
			);
			await shot(page, 'reader-hidden');

			await page.goto(reader(noauth));
			if (signedIn) {
				// Signed in, that label asks for nothing.
				await page.getByText(body(noauth)).waitFor();
			} else {
				await page.getByText('Sign-in required').waitFor();
				await nothingShown(page, state, noauth);
			}
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('a taken-down author, or one who cannot be looked up, shows nothing', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(reader(gone));
		await page.getByText('This post is not available').waitFor();
		await nothingShown(page, state, gone);

		// The lookup fails: an error and Try again, nothing of the post.
		await page.goto(reader(broken));
		await page.getByRole('button', { name: 'Try again' }).waitFor();
		assert.equal(await page.locator('[data-blog-post]').getAttribute('data-blog-post'), 'unknown');
		await settle(page);
		assert.ok(!(await page.locator('main').innerText()).includes(body(broken)));
		assert.equal(await page.locator('main article').count(), 0);
		assert.deepEqual(picturesOf(state, broken), []);
		await shot(page, 'reader-author-unknown');

		// Once it answers, the post is shown.
		state.failProfile = [];
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByText(body(broken)).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('an adult-labelled author’s pictures are never loaded uncovered', async () => {
	// Signed out, and signed in with adult content off: those pictures have no Show.
	for (const signedIn of [false, true]) {
		const { browser, page, state, errors } = await open({ signedIn });
		try {
			await page.goto(reader(adult));
			await page.getByText('Adult content').waitFor();
			await nothingShown(page, state, adult);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
	// Adult content on: one Show, and nothing is asked for before it.
	const { browser, page, state, errors } = await open({ signedIn: true, prefs: ADULT_ON });
	try {
		await page.goto(reader(adult));
		const show = page.getByRole('button', { name: 'Show' });
		await show.waitFor();
		await page.getByText('Adult content').waitFor();
		await settle(page);
		assert.deepEqual(picturesOf(state, adult), []);
		assert.equal(await page.locator('main article').count(), 0);
		await shot(page, 'reader-show');
		await show.click();
		await page.getByText(body(adult)).waitFor();
		assert.ok(picturesOf(state, adult).some((path) => path.includes(COVER)));

		// A muted author: behind a click that names the mute.
		await page.goto(reader(muted));
		await page.getByText('Muted account').waitFor();
		await settle(page);
		assert.deepEqual(picturesOf(state, muted), []);
		await page.getByRole('button', { name: 'Show' }).click();
		await page.getByText(body(muted)).waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a post that labels itself adult has no Show while adult content is off', async () => {
	// A clean account; the label is on the document. Signed out, and signed in with adult
	// content off: the same as for that label on a Bluesky post, there is no way past it.
	for (const signedIn of [false, true]) {
		const { browser, page, state, errors } = await open({ signedIn });
		try {
			await page.goto(reader(selfLabelled));
			await page.getByText('Adult content').waitFor();
			assert.equal(await page.locator('[data-blog-post]').getAttribute('data-blog-post'), 'hidden');
			await nothingShown(page, state, selfLabelled);
			await shot(page, 'reader-self-labelled');

			// On their profile, the post is not listed either.
			await page.goto(`${base}/profile/selflabelled.test`);
			await page.getByRole('radio', { name: 'Blog' }).click();
			await page.getByRole('tab', { name: 'Publications' }).waitFor();
			await settle(page);
			assert.equal(await page.getByText('Selflabelled writes').count(), 0);
			assert.deepEqual(picturesOf(state, selfLabelled), []);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
	// Adult content on: one Show, nothing asked for before it.
	const { browser, page, state, errors } = await open({ signedIn: true, prefs: ADULT_ON });
	try {
		await page.goto(reader(selfLabelled));
		const show = page.getByRole('button', { name: 'Show' });
		await show.waitFor();
		await settle(page);
		assert.deepEqual(picturesOf(state, selfLabelled), []);
		assert.equal(await page.locator('main article').count(), 0);
		await show.click();
		await page.getByText(body(selfLabelled)).waitFor();
		assert.ok(picturesOf(state, selfLabelled).some((path) => path.includes(COVER)));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the profile section follows the account’s moderation, and needs a publication', async () => {
	const { browser, page, state, errors } = await open();
	try {
		// A clean account: its posts, with covers.
		await page.goto(`${base}/profile/clean.test`);
		await page.getByRole('radio', { name: 'Blog' }).click();
		await page.getByText('Clean writes').waitFor();
		await settle(page);
		assert.ok(picturesOf(state, clean).some((path) => path.includes(COVER)));

		// Adult-labelled, signed out: a notice, and nothing read from their server.
		await page.goto(`${base}/profile/adult.test`);
		await page.getByRole('radio', { name: 'Blog' }).click();
		await page.locator('[data-blog-gate="hidden"]').waitFor();
		await settle(page);
		assert.equal(await page.getByText('Adult writes').count(), 0);
		assert.deepEqual(picturesOf(state, adult), []);
		assert.deepEqual(
			state.records.filter((read) => read.startsWith('adult.test:')),
			[]
		);

		// Only mirrored documents, no publication: Blog is not offered.
		await page.goto(`${base}/profile/mirror.test`);
		await page.getByText('@mirror.test').first().waitFor();
		await page.waitForTimeout(1500);
		assert.equal(await page.getByRole('radio', { name: 'Blog' }).count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
	// Adult content on: the posts are listed, without their covers or the publication's icon.
	const second = await open({ signedIn: true, prefs: ADULT_ON });
	try {
		await second.page.goto(`${base}/profile/adult.test`);
		await second.page.getByRole('radio', { name: 'Blog' }).click();
		await second.page.getByText('Adult writes').waitFor();
		await second.page.getByRole('tab', { name: 'Publications' }).click();
		await second.page.getByText("Adult's notes").waitFor();
		await settle(second.page);
		await shot(second.page, 'profile-covered-publications');
		assert.deepEqual(picturesOf(second.state, adult), []);
		assert.deepEqual(second.errors, []);
	} finally {
		await second.browser.close();
	}
});

test('the Blog page lists only authors the app view answered for', async () => {
	const { browser, page, state, errors } = await open({
		listed: [clean, gone, hidden, muted, adult, bridged, selfLabelled]
	});
	const rows = page.locator('article.group\\/post');
	try {
		await page.goto(`${base}/blog`);
		await rows.first().waitFor();
		await settle(page);
		const titles = await rows.locator('a.font-semibold').allInnerTexts();
		assert.deepEqual(titles.sort(), ['Clean in Markdown', 'Clean writes']);
		// A long opening takes two lines, not the page.
		const opening = rows.filter({ hasText: 'Clean writes' }).getByText(/^Opening of Clean/);
		const height = await opening.evaluate((node) => node.getBoundingClientRect().height);
		assert.ok(height > 0 && height < 50, `the opening is ${height}px tall`);
		await shot(page, 'blog-page-listed');
		for (const who of [gone, hidden, muted, adult, bridged, selfLabelled])
			assert.deepEqual(picturesOf(state, who), [], `${who.handle}: pictures asked for`);
		// A row leads to the reader, which reads the text from the author's own server: the
		// listing carries none.
		const hrefs = await rows
			.locator('a.font-semibold')
			.evaluateAll((links) => links.map((link) => link.getAttribute('href')));
		assert.ok(hrefs.includes(`/profile/clean.test/blog/${OWN}`), hrefs.join(' '));
		await page.locator(`a[href="/profile/clean.test/blog/${OWN}"]`).click();
		await page.getByText('Markdown of Clean').waitFor();
		assert.ok(state.records.includes('clean.test:site.standard.document'));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the Blog page lists nothing when authors cannot be looked up', async () => {
	const { browser, page, state, errors } = await open({
		listed: [clean, hidden],
		failProfiles: true
	});
	try {
		await page.goto(`${base}/blog`);
		await page.getByRole('button', { name: 'Try again' }).waitFor();
		await settle(page);
		assert.equal(await page.locator('article.group\\/post').count(), 0);
		assert.deepEqual(picturesOf(state, clean), []);
		state.failProfiles = false;
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByText('Clean writes').waitFor();
		assert.equal(await page.getByText('Hidden writes').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a busy index is waited for; only a failed one is replaced by the sample', async () => {
	const busy = await open({ index: 'busy', sample: [clean] });
	try {
		await busy.page.goto(`${base}/blog`);
		await busy.page.getByText('Too many requests').waitFor();
		await busy.page.getByRole('button', { name: 'Try again' }).waitFor();
		await settle(busy.page);
		assert.ok(!busy.state.hosts.includes('ufos-api.microcosm.blue'), 'the sample was asked');
		await shot(busy.page, 'blog-index-busy');
		// Trying again before the time it named sends nothing.
		const asked = busy.state.hosts.filter((host) => host === 'atmo.blog').length;
		await busy.page.getByRole('button', { name: 'Try again' }).click();
		await settle(busy.page);
		assert.equal(busy.state.hosts.filter((host) => host === 'atmo.blog').length, asked);
		assert.deepEqual(busy.errors, []);
	} finally {
		await busy.browser.close();
	}
	// Down: the sample stands in, filtered the same way, bridged accounts refused.
	const down = await open({ index: 'down', sample: [clean, hidden, gone, bridged] });
	try {
		await down.page.goto(`${base}/blog`);
		await down.page.getByText('Clean writes').waitFor();
		await settle(down.page);
		assert.deepEqual(
			await down.page.locator('article.group\\/post a.font-semibold').allInnerTexts(),
			['Clean writes']
		);
		assert.deepEqual(
			down.state.records.filter((read) => read.startsWith('example.com.web.brid.gy:')),
			[]
		);
		assert.deepEqual(down.errors, []);
	} finally {
		await down.browser.close();
	}
});

test('a card for a post follows the post’s author, not only the account that shared it', async () => {
	const { browser, page, state, errors } = await open({
		posts: {
			clean: post(poster, 'clean', cardFor(clean)),
			hidden: post(poster, 'hidden', cardFor(hidden)),
			gone: post(poster, 'gone', cardFor(gone)),
			selflabelled: post(poster, 'selflabelled', cardFor(selfLabelled)),
			broken: post(poster, 'broken', cardFor(broken)),
			adult: post(poster, 'adult', cardFor(adult))
		},
		signedIn: true,
		prefs: ADULT_ON
	});
	const card = page.locator('[data-blog-link]');
	try {
		await page.goto(`${base}/profile/poster.test/post/clean`);
		await page.locator('[data-blog-embed="card"]').waitFor();
		assert.equal(
			await card.locator('a.font-semibold').getAttribute('href'),
			`/profile/clean.test/blog/${RKEY}`
		);
		// The publication's name leads to its page here.
		assert.equal(
			await card.getByRole('link', { name: "Clean's notes" }).getAttribute('href'),
			'/profile/clean.test/publication/3pub'
		);
		assert.ok(
			picturesOf(state, clean).some((path) => path.includes(ICON)),
			'no icon'
		);

		// Hidden, taken down, or not looked up: the ordinary link card, and nothing of theirs.
		for (const who of [hidden, gone, broken]) {
			await page.goto(`${base}/profile/poster.test/post/${who.handle.split('.')[0]}`);
			await page.locator('[data-blog-embed="link"]').waitFor();
			await settle(page);
			assert.equal(await card.locator('a[href^="/profile/"]').count(), 0, who.handle);
			assert.deepEqual(picturesOf(state, who), [], who.handle);
			// Nor was their own server asked for the post.
			assert.deepEqual(
				state.records.filter((read) => read.startsWith(`${who.handle}:`)),
				[],
				who.handle
			);
		}
		// Media covered behind a click the card does not have: the card without their pictures.
		await page.goto(`${base}/profile/poster.test/post/adult`);
		await page.locator('[data-blog-embed="plain"]').waitFor();
		await settle(page);
		assert.equal(await card.locator('img').count(), 0);
		assert.deepEqual(picturesOf(state, adult), []);
		await shot(page, 'card-without-pictures');
		// The same for a post that labels itself adult, by a clean account.
		await page.goto(`${base}/profile/poster.test/post/selflabelled`);
		await page.locator('[data-blog-embed="plain"]').waitFor();
		await settle(page);
		assert.equal(await card.locator('img').count(), 0);
		assert.deepEqual(picturesOf(state, selfLabelled), []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a card asks nothing until it is near the screen, and nothing again when seen again', async () => {
	const feed = [
		...Array.from({ length: 30 }, (_, index) => post(poster, `plain${index}`)),
		post(poster, 'linked', cardFor(clean))
	];
	const { browser, page, state, errors } = await open({ feed, posts: { linked: feed.at(-1) } });
	const reads = () => state.records.filter((read) => read.startsWith('clean.test:'));
	try {
		await page.goto(`${base}/profile/poster.test`);
		await page.getByText('Post plain0').waitFor();
		// The card is in the page, far below.
		await page.locator('[data-blog-link]').waitFor({ state: 'attached' });
		await page.waitForTimeout(1500);
		assert.deepEqual(reads(), [], 'the author’s server was asked before the card was near');
		assert.ok(!state.hosts.includes('slingshot.microcosm.blue'), 'the account was looked up early');

		await page.locator('[data-blog-link]').scrollIntoViewIfNeeded();
		// Generous: a dev server may still be preparing the card's code on a first run.
		await page.locator('[data-blog-embed="card"]').waitFor({ timeout: 60_000 });
		const first = reads().length;
		assert.ok(first > 0);

		// Seen again on another page of the app (the post's own): the post found is kept for the
		// session, so the author's server is not asked a second time.
		await page.getByText('Post linked').click();
		await page.waitForURL(/\/post\/linked$/);
		await page.locator('[data-blog-embed="card"]').waitFor();
		await page.waitForTimeout(500);
		assert.equal(reads().length, first, 'the author’s server was asked again');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a line that is a mini-app is its card, asked for only when near, and only of an author who may be shown', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	const tileReads = () => state.records.filter((read) => read.endsWith(':tile'));
	const tileAuthors = () =>
		[...state.lookups, ...state.batched].filter((handle) => handle?.startsWith('tiler'));
	try {
		await page.goto(reader(clean, TILED));
		await page.getByText('Top of the post').waitFor();
		// The lines are in the page, far below, as they were written.
		const line = (who) => page.locator(`[data-tile-line="${tileUri(who)}"]`);
		await line(tiler).waitFor({ state: 'attached' });
		assert.match(await line(tiler).innerText(), /^at:\/\//);
		await page.waitForTimeout(1200);
		assert.deepEqual(tileAuthors(), [], 'a mini-app’s author was looked up before it was near');
		assert.deepEqual(state.cards, [], 'a mini-app’s card was asked for before it was near');

		await line(tiler).scrollIntoViewIfNeeded();
		const card = line(tiler).locator('[data-tile]');
		await card.getByText('Anatomy of a Protist by Tiler').waitFor({ timeout: 60_000 });
		await card.getByText('The parts of a cell.').waitFor();
		await card.getByRole('button', { name: /^Play mini-app by @tiler\.test/ }).waitFor();
		await card.locator('img').waitFor();
		assert.ok(
			state.images.some((path) => path.includes(tiler.did) && path.includes(TILE_SHOT)),
			'no picture'
		);
		assert.ok(state.cards.includes('tiler.test'));
		// It can be installed from here, as from a post.
		await card.locator('xpath=..').getByRole('button', { name: 'Install mini-app' }).waitFor();
		await shot(page, 'reader-mini-app');

		// Blocked, a lookup that failed, adult content while that is off: the line as written,
		// with nothing of theirs asked for.
		for (const who of [tilerBlocked, tilerBroken, tilerAdult]) {
			await line(who).scrollIntoViewIfNeeded();
			for (let tries = 0; tries < 50 && !tileAuthors().includes(who.handle); tries++)
				await page.waitForTimeout(100);
			await page.waitForTimeout(500);
			assert.equal(await line(who).innerText(), tileUri(who), `${who.handle} is not a line`);
			assert.equal(await line(who).locator('[data-tile], [data-tile-install]').count(), 0);
		}

		// A label that warns: covered, with the reason and Show; nothing of it is asked for or
		// shown before that, its words included, and then it is the card.
		await line(tilerWarned).scrollIntoViewIfNeeded();
		await line(tilerWarned).getByText('Content warning').waitFor();
		await page.waitForTimeout(500);
		assert.equal(await line(tilerWarned).locator('[data-tile], img').count(), 0);
		assert.ok(!state.cards.includes('tilerwarned.test'), 'a covered card was asked for');
		await line(tilerWarned).getByRole('button', { name: 'Show' }).click();
		const warned = line(tilerWarned).locator('[data-tile]');
		await warned.getByText('Anatomy of a Protist by Warned').waitFor();
		await warned.locator('img').waitFor();
		await warned.getByRole('button', { name: /^Play mini-app by @tilerwarned\.test/ }).waitFor();
		assert.match(
			await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''),
			/^Play mini-app by @tilerwarned\.test/
		);

		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		await settle(page);
		assert.deepEqual(
			state.cards.sort(),
			['tiler.test', 'tilerwarned.test'],
			'a held-back author’s card was asked for'
		);
		// The browser asks neither the DID directory nor an author's server for a card.
		assert.deepEqual(tileReads(), []);
		assert.deepEqual(
			state.directory.filter((did) => did.length === 32),
			[]
		);
		assert.ok(!state.images.some((path) => /did:plc:(b|c|d){24}/.test(path)));
		// A handle, and an at-URI inside a sentence, stay text.
		assert.equal(await page.locator('[data-tile]').count(), 2);
		await page.getByText('at://tiler.test/ing.dasl.masl/3n3p2o7y7g22o').waitFor();
		// Nothing of a mini-app runs before Play.
		assert.ok(!state.hosts.some((host) => host.endsWith('webtil.es')), 'the loader was asked');
		assert.equal(await page.locator('iframe').count(), 0);
		assert.deepEqual(
			errors.filter((error) => !/500|Internal Server Error/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

const commented = (name) =>
	reader(
		clean,
		Object.keys(COMMENTED).find((rkey) => COMMENTED[rkey] === name)
	);

test('comments are under the post: read near its end, moderated, and answered in place', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.goto(commented('talk'));
		await page.getByText('Top of the post').waitFor();
		await page.waitForTimeout(1200);
		assert.deepEqual(state.threads, [], 'the thread was read before the end of the post was near');

		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		const section = page.locator('[data-blog-comments]');
		await section.getByText('A first comment').waitFor();
		await section.getByText('The author answers').waitFor();
		await section.getByText('A second comment').waitFor();
		// A reply by an account moderators have hidden is not there, as on the thread page.
		assert.equal(await section.locator('article').count(), 3);
		assert.equal(await section.getByText('A hidden comment').count(), 0);
		assert.equal(await section.locator('article[data-post-uri$="/c5"]').count(), 0);
		// Each reply is the app's own: it can be liked, reposted and answered.
		const first = section.locator('article', { hasText: 'A first comment' }).first();
		assert.equal(await first.getByRole('button', { name: /^Like/ }).count(), 1);
		assert.equal(await first.getByRole('button', { name: /^Repost/ }).count(), 1);
		// The whole thread is one link away, in this app.
		assert.equal(
			await section.getByRole('link', { name: 'Open thread' }).getAttribute('href'),
			`/profile/${encodeURIComponent(clean.did)}/post/talk`
		);
		assert.equal(await page.getByRole('link', { name: 'Comments', exact: true }).count(), 0);
		await shot(page, 'reader-comments');

		// A comment written here is there at once, before the write has been answered.
		let release;
		state.holdWrites = new Promise((resolve) => (release = resolve));
		await section.getByRole('button', { name: 'Write a comment' }).click();
		const field = section.locator('[data-inline-reply]');
		await field.getByRole('combobox', { name: 'Post text', exact: true }).fill('Said right here');
		await field.getByRole('button', { name: 'Reply', exact: true }).click();
		await section.getByText('Said right here').waitFor();
		assert.equal(state.written.length, 0, 'the write was answered already');
		release();
		for (let tries = 0; tries < 50 && !state.written.length; tries++)
			await page.waitForTimeout(100);
		assert.equal(state.writes.length, 1);
		assert.equal(state.writes[0].host, 'alice.pds.fixture.invalid');
		assert.equal(state.writes[0].repo, alice.did);
		assert.equal(state.writes[0].collection, 'app.bsky.feed.post');
		assert.equal(state.writes[0].record.reply.parent.uri, announcementUri(clean, 'talk'));
		assert.equal(state.writes[0].record.reply.root.uri, announcementUri(clean, 'talk'));
		// Once the thread has it, it is there once.
		await page.waitForTimeout(800);
		assert.equal(await section.getByText('Said right here').count(), 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('comments: read-only with a way to sign in, a long thread in steps, in the dialog on a phone', async () => {
	const { browser, page, errors } = await open();
	try {
		await page.goto(commented('long'));
		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		const section = page.locator('[data-blog-comments]');
		await section.getByText('Long comment 0', { exact: true }).waitFor();
		assert.equal(await section.getByRole('button', { name: 'Write a comment' }).count(), 0);
		assert.equal(await section.locator('article').count(), 20);
		await section.getByRole('button', { name: 'Show more' }).click();
		await section.getByText('Long comment 29').waitFor();
		assert.equal(await section.locator('article').count(), 30);
		assert.equal(await section.getByRole('button', { name: 'Show more' }).count(), 0);
		// Signed out: one quiet way in.
		await section.getByRole('button', { name: 'Sign in', exact: true }).click();
		await page.getByRole('dialog').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
	const phone = await open({ signedIn: true, mobile: true });
	try {
		await phone.page.goto(commented('talk'));
		await phone.page.getByText('End of the post').scrollIntoViewIfNeeded();
		const section = phone.page.locator('[data-blog-comments]');
		await section.getByText('A first comment').waitFor();
		// Nothing is wider than the phone.
		assert.ok(
			await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
			'the page scrolls sideways'
		);
		await shot(phone.page, 'reader-comments-phone');
		await section.getByRole('button', { name: 'Write a comment' }).click();
		await phone.page.getByRole('dialog', { name: 'Reply', exact: true }).waitFor();
		assert.deepEqual(phone.errors, []);
	} finally {
		await phone.browser.close();
	}
});

test('comments: none for a deleted announcement, another account’s post or no announcement; a failed read can be tried again', async () => {
	const { browser, page, state, errors } = await open();
	try {
		// Deleted: no section, no error.
		await page.goto(commented('deleted'));
		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		for (let tries = 0; tries < 50 && !state.threads.length; tries++)
			await page.waitForTimeout(100);
		assert.deepEqual(state.threads, ['deleted']);
		await page.locator('[data-blog-comments]').waitFor({ state: 'detached' });
		assert.equal(await page.getByText('Comments').count(), 0);

		// Another account's post: not asked for at all.
		state.threads.length = 0;
		await page.goto(commented('foreign'));
		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		await settle(page);
		assert.deepEqual(state.threads, []);
		assert.equal(await page.locator('[data-blog-comments]').count(), 0);

		// No announcement.
		await page.goto(reader(clean, OWN));
		await page.getByText('Markdown of Clean').waitFor();
		await settle(page);
		assert.deepEqual(state.threads, []);
		assert.equal(await page.locator('[data-blog-comments]').count(), 0);
		assert.equal(await page.getByRole('link', { name: 'Comments', exact: true }).count(), 0);

		// A read that fails: one line and a way to try again.
		await page.goto(commented('failing'));
		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		const section = page.locator('[data-blog-comments]');
		await section.getByText('Comments could not be loaded').waitFor();
		await shot(page, 'reader-comments-failed');
		state.failThread = false;
		await section.getByRole('button', { name: 'Try again' }).click();
		await section.getByText('A first comment').waitFor();
		assert.deepEqual(
			errors.filter((error) => !/500|Down|NotFound|Post not found/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

test('a post or profile linked on its own line is this app’s card and opens here, in the same tab', async () => {
	const { browser, page, state, errors } = await open();
	const context = page.context();
	try {
		await page.goto(reader(clean, LINKED));
		await page.getByText('Top of the post').waitFor();
		const card = page.locator('[data-post-embed]').first();
		await card.waitFor({ state: 'attached' });
		// Far below: still the link it was written as, and nothing asked.
		assert.equal(await card.getAttribute('data-post-embed'), 'link');
		await page.waitForTimeout(1000);
		assert.deepEqual(state.posts, [], 'a post was read before its line was near');

		await card.scrollIntoViewIfNeeded();
		await page.locator('[data-post-embed="card"]').first().waitFor({ timeout: 60_000 });
		await card.getByText('Embedded post embedded').waitFor();
		// The app's own card, as a quoted post is.
		assert.equal(await card.locator('[data-quote]').count(), 1);
		await shot(page, 'reader-post-embed');

		// By its at-URI alone on a line, too.
		const second = page.locator('[data-post-embed]').nth(1);
		await second.scrollIntoViewIfNeeded();
		await second.getByText('Embedded post second').waitFor();
		// A muted author's post is covered, as a quoted post would be.
		const quiet = page.locator('[data-post-embed]').nth(2);
		await quiet.scrollIntoViewIfNeeded();
		await quiet.getByRole('button', { name: 'Show' }).waitFor();
		assert.equal(await quiet.getByText('Embedded post quiet').count(), 0);

		// A profile: a card that leads to the profile here.
		const profile = page.locator('[data-profile-embed="card"]').first();
		await profile.scrollIntoViewIfNeeded();
		assert.equal(await profile.getByRole('link').getAttribute('href'), '/profile/poster.test');
		assert.equal(await profile.getByRole('link').getAttribute('target'), null);

		// Links in a sentence: pages this app has open here; the rest stay ordinary links out.
		const feed = page.getByRole('link', { name: 'a feed' });
		await feed.hover();
		assert.equal(await feed.getAttribute('href'), '/profile/poster.test/feed/abc');
		assert.equal(await feed.getAttribute('target'), null);
		const tag = page.getByRole('link', { name: 'a tag' });
		await tag.focus();
		assert.equal(await tag.getAttribute('href'), '/hashtag/protists');
		for (const name of ['settings', 'elsewhere']) {
			const out = page.getByRole('link', { name, exact: true });
			await out.hover();
			assert.match(await out.getAttribute('href'), /^https:\/\//);
			assert.equal(await out.getAttribute('target'), '_blank');
		}

		// A link element given another address afterwards (components reuse them) is an
		// ordinary link out again, with what was taken from it.
		await feed.evaluate((node) => node.setAttribute('href', 'https://example.com/later'));
		await feed.hover();
		assert.equal(await feed.getAttribute('href'), 'https://example.com/later');
		assert.equal(await feed.getAttribute('target'), '_blank');
		assert.match(await feed.getAttribute('rel'), /noopener/);

		// A press on the card's words opens the thread here: same tab, no new window.
		await card.scrollIntoViewIfNeeded();
		await card.getByText('Embedded post embedded').click();
		const embedded = `${base}/profile/${encodeURIComponent(poster.did)}/post/embedded`;
		await page.waitForURL(embedded);
		await page.locator('[data-thread-focus]').getByText('Embedded post embedded').waitFor();
		assert.equal(context.pages().length, 1, 'a new window opened');
		// And Back returns to the article.
		await page.goBack();
		await page.waitForURL(new RegExp(`/blog/${LINKED}$`));

		// With the modifier key, a new tab of this app.
		const opened = context.waitForEvent('page');
		await page
			.locator('[data-post-embed="card"]')
			.first()
			.getByText('Embedded post embedded')
			.click({ modifiers: ['ControlOrMeta'] });
		const tab = await opened;
		assert.equal(tab.url(), embedded);
		assert.match(page.url(), new RegExp(`/blog/${LINKED}$`));
		assert.ok(!state.hosts.includes('bsky.app'), 'bsky.app was opened');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a publication opens here: from a post’s byline to its page, its posts in pages', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(reader(clean));
		await page.getByText(body(clean)).waitFor();
		const byline = page.locator('article').getByRole('link', { name: "Clean's notes" });
		assert.equal(await byline.getAttribute('href'), '/profile/clean.test/publication/3pub');
		assert.equal(await byline.getAttribute('target'), null);
		await byline.click();
		await page.waitForURL(/\/profile\/clean\.test\/publication\/3pub$/);
		const view = page.locator('[data-blog-publication="shown"]');
		await view.getByRole('heading', { name: "Clean's notes" }).waitFor();
		// Its author, its own site, and its posts.
		assert.equal(await view.locator('a[href="/profile/clean.test"]').innerText(), 'Clean');
		const site = view.getByRole('link', { name: /clean\.leaflet\.pub/ });
		assert.equal(await site.getAttribute('href'), 'https://clean.leaflet.pub/');
		assert.equal(await site.getAttribute('target'), '_blank');
		const row = view.locator('article.group\\/post');
		await row.getByText('Clean writes').waitFor();
		assert.equal(
			await row.locator('a.font-semibold').getAttribute('href'),
			`/profile/clean.test/blog/${RKEY}`
		);
		// Signed out, Subscribe is the way in.
		await view.getByRole('button', { name: 'Subscribe', exact: true }).click();
		await page.getByRole('dialog').waitFor();
		assert.equal(state.writes.length, 0);
		await page.keyboard.press('Escape');
		await shot(page, 'publication');

		// A long account: pages of documents are read as needed, other publications' passed over.
		await page.goto(`${base}/profile/prolific.test/publication/3pub`);
		const rows = page.locator('article.group\\/post a.font-semibold');
		await page.getByText('Prolific c2').waitFor();
		assert.deepEqual(await rows.allInnerTexts(), [
			'Prolific a1',
			'Prolific a2',
			'Prolific a3',
			'Prolific c1',
			'Prolific c2'
		]);
		assert.deepEqual(state.cursors, ['', 'two', 'three']);

		// A post under a long stretch of the account's other documents: the list stops and
		// says so, never "No posts", and goes on when asked.
		state.cursors.length = 0;
		await page.goto(`${base}/profile/buried.test/publication/3pub`);
		await page.getByText('None among this account’s newest documents').waitFor();
		assert.equal(await page.getByText('No posts', { exact: true }).count(), 0);
		await settle(page);
		assert.deepEqual(state.cursors, ['0', '1', '2', '3', '4', '5'], 'it read on by itself');
		await page.getByRole('button', { name: 'Load more' }).click();
		await page.getByText('Buried deep').waitFor();
		await page.getByRole('button', { name: 'Load more' }).waitFor({ state: 'detached' });
		assert.deepEqual(state.cursors, ['0', '1', '2', '3', '4', '5', '6', '7']);

		// From a profile's list of publications, and from a row on the Blog page.
		await page.goto(`${base}/profile/clean.test`);
		await page.getByRole('radio', { name: 'Blog' }).click();
		await page.getByRole('tab', { name: 'Publications' }).click();
		assert.equal(
			await page.getByRole('link', { name: /Clean's notes/ }).getAttribute('href'),
			'/profile/clean.test/publication/3pub'
		);
		await page.goto(`${base}/blog`);
		const listed = page.locator('article.group\\/post', { hasText: 'Clean writes' });
		await listed.waitFor();
		await listed.getByRole('link', { name: "Clean's notes" }).click();
		await page.waitForURL(/\/profile\/clean\.test\/publication\/3pub$/);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a publication page shows nothing of a hidden, taken-down or unknown author', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	const shown = async () => {
		await settle(page);
		assert.equal(await page.getByRole('heading', { level: 2 }).count(), 0);
		assert.equal(await page.locator('article.group\\/post').count(), 0);
		assert.equal(await page.getByRole('button', { name: /^Subscribe/ }).count(), 0);
	};
	try {
		await page.goto(`${base}/profile/hidden.test/publication/3pub`);
		await page.getByText('Hidden by moderators').waitFor();
		await shown();
		await page.goto(`${base}/profile/gone.test/publication/3pub`);
		await page.getByText('This publication is not available').waitFor();
		await shown();
		await page.goto(`${base}/profile/broken.test/publication/3pub`);
		await page.getByRole('button', { name: 'Try again' }).waitFor();
		await shown();
		// Bridged accounts are not blogs.
		await page.goto(`${base}/profile/${bridged.handle}/publication/3pub`);
		await page.getByText('Publication not found').waitFor();
		await shown();
		// A muted author: behind one Show, and nothing read before it.
		await page.goto(`${base}/profile/muted.test/publication/3pub`);
		await page.getByRole('button', { name: 'Show' }).waitFor();
		await shown();
		for (const who of [hidden, gone, broken, muted]) {
			assert.deepEqual(
				state.records.filter((read) => read.startsWith(`${who.handle}:`)),
				[],
				who.handle
			);
			assert.deepEqual(picturesOf(state, who), [], who.handle);
		}
		await page.getByRole('button', { name: 'Show' }).click();
		await page.getByRole('heading', { name: "Muted's notes" }).waitFor();
		await settle(page);
		assert.deepEqual(picturesOf(state, muted), [], 'a muted account’s pictures were loaded');
		assert.deepEqual(
			errors.filter((error) => !/500|Internal Server Error|taken down/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

test('blog actions share recommendations and subscriptions between rows and reader', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true, mobile: true });
	try {
		await page.goto(`${base}/profile/clean.test/publication/3pub`);
		const actions = page.locator('[data-blog-actions]');
		await actions.getByRole('button', { name: 'Recommend', exact: true }).click();
		await actions.getByRole('button', { name: 'Undo recommendation', disabled: false }).waitFor();
		assert.equal(state.writes.length, 1);
		const write = state.writes[0];
		assert.equal(write.host, 'alice.pds.fixture.invalid');
		assert.equal(write.repo, alice.did);
		assert.equal(write.collection, RECOMMEND);
		assert.deepEqual(write.record, {
			$type: RECOMMEND,
			document: `at://${clean.did}/site.standard.document/${RKEY}`,
			createdAt: new Date(write.record.createdAt).toISOString()
		});
		await actions.getByRole('button', { name: 'Subscribe to publication' }).click();
		await page.getByRole('button', { name: 'Subscribed', exact: true, disabled: false }).waitFor();
		assert.ok(page.url().endsWith('/publication/3pub'));
		await page.getByText('Clean writes', { exact: true }).click();
		await page.waitForURL(reader(clean));
		await actions.getByRole('button', { name: 'Undo recommendation' }).click();
		await actions
			.getByRole('button', { name: 'Recommend', exact: true, disabled: false })
			.waitFor();
		assert.equal(state.deletes[0].rkey, '3rec1');
		assert.equal(state.deletes[0].collection, RECOMMEND);
		assert.equal(state.deletes[0].swapRecord, 'bafy3rec1');
		await actions.getByRole('button', { name: 'Unsubscribe from publication' }).click();
		await actions
			.getByRole('button', { name: 'Subscribe to publication', exact: true, disabled: false })
			.waitFor();
		assert.equal(state.deletes[1].collection, SUBSCRIPTION);
		assert.equal(state.deletes[1].swapRecord, 'bafy3sub2');
		assert.equal(state.records.filter((key) => key.endsWith(`:list:${RECOMMEND}`)).length, 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('subscribing writes one record to the reader’s account, lasts a reload, and fills the Subscribed tab', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	const subject = publicationUri(clean);
	try {
		await page.goto(reader(clean));
		await page.getByText(body(clean)).waitFor();
		await page.locator('article').getByRole('link', { name: "Clean's notes" }).click();
		const view = page.locator('[data-blog-publication="shown"]');
		const button = view.locator('[data-subscribe]');
		await view.getByRole('button', { name: 'Subscribe', exact: true, disabled: false }).waitFor();
		assert.equal(await button.getAttribute('aria-pressed'), 'false');

		// A double click writes one record.
		await button.dblclick();
		await view.getByRole('button', { name: 'Subscribed', exact: true }).waitFor();
		await settle(page);
		const created = state.writes.filter((write) => write.collection === SUBSCRIPTION);
		assert.equal(created.length, 1);
		assert.equal(created[0].host, 'alice.pds.fixture.invalid');
		assert.equal(created[0].repo, alice.did);
		assert.equal(created[0].rkey, undefined);
		assert.deepEqual(Object.keys(created[0].record).sort(), ['$type', 'createdAt', 'publication']);
		assert.equal(created[0].record.$type, SUBSCRIPTION);
		assert.equal(created[0].record.publication, subject);
		assert.equal(await button.getAttribute('aria-pressed'), 'true');
		await shot(page, 'publication-subscribed');

		// Still so after a reload: the state is the reader's own records.
		await page.reload();
		await view.getByRole('button', { name: 'Subscribed', exact: true }).waitFor();
		assert.equal(state.writes.filter((write) => write.collection === SUBSCRIPTION).length, 1);

		// The Blog page lists the newest posts of what the reader subscribes to.
		await page.goto(`${base}/blog`);
		await page.getByRole('tab', { name: 'Subscribed' }).click();
		const rows = page.locator('article.group\\/post');
		await rows.getByText('Clean writes').waitFor();
		assert.equal(await rows.count(), 1);
		await shot(page, 'blog-page-subscribed');

		// Unsubscribing removes the record; a failed subscribe is taken back.
		await page.goBack();
		await view.getByRole('button', { name: 'Subscribed', exact: true }).click();
		await view.getByRole('button', { name: 'Subscribe', exact: true }).waitFor();
		for (let tries = 0; tries < 50 && !state.deletes.length; tries++)
			await page.waitForTimeout(100);
		assert.equal(state.deletes.length, 1);
		assert.equal(state.deletes[0].collection, SUBSCRIPTION);
		assert.equal(state.deletes[0].repo, alice.did);
		assert.equal(state.deletes[0].rkey, '3sub1');
		assert.equal(state.deletes[0].swapRecord, 'bafy3sub1');
		assert.deepEqual(state.subscriptions, []);
		state.failSubscribe = true;
		await view.getByRole('button', { name: 'Subscribe', exact: true }).click();
		await page.getByText('Down').waitFor();
		await view.getByRole('button', { name: 'Subscribe', exact: true }).waitFor();
		assert.deepEqual(state.subscriptions, []);
		assert.deepEqual(
			errors.filter((error) => !/500|Down/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

test('a mini-app in a post starts only on Play, and stops when the reader leaves the page', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	// The loading server is not reached from a test: it is held, so the mini-app stays starting.
	const loader = [];
	await page.route(/webtil\.es/, (route) => void loader.push(route.request().url()));
	const line = page.locator(`[data-tile-line="${tileUri(tiler)}"]`);
	const frames = () => page.locator('[data-tile] iframe').count();
	try {
		await page.goto(reader(clean, TILED));
		await page.getByText('Top of the post').waitFor();
		await line.scrollIntoViewIfNeeded();
		const play = line.getByRole('button', { name: /^Play mini-app by @tiler\.test/ });
		await play.waitFor({ timeout: 60_000 });
		await settle(page);
		assert.deepEqual(loader, [], 'the loading server was asked before Play');
		assert.equal(await frames(), 0);
		const before = state.records.filter((read) => read === 'tiler.test:tile').length;

		await play.click();
		// Running, or starting: the bar with its stop button, and the tile's record read again
		// by the loader itself.
		await line.getByRole('button', { name: 'Stop mini-app' }).waitFor({ timeout: 30_000 });
		for (let tries = 0; tries < 50 && !loader.length; tries++) await page.waitForTimeout(100);
		assert.ok(
			state.records.filter((read) => read === 'tiler.test:tile').length > before,
			'the loader did not read the record'
		);
		assert.ok(loader.length > 0, 'the loading server was not asked after Play');
		assert.equal(await frames(), 1);

		// Leaving the page stops it: nothing of it is left on the next page, or on the way back.
		await page.evaluate(() => scrollTo(0, 0));
		await page.locator('article a[href="/profile/clean.test"]').first().click();
		await page.waitForURL(/\/profile\/clean\.test$/);
		assert.equal(await page.locator('iframe').count(), 0);
		assert.equal(await page.getByRole('button', { name: 'Stop mini-app' }).count(), 0);
		await page.goBack();
		await page.getByText('Top of the post').waitFor();
		await line.scrollIntoViewIfNeeded();
		await line.getByRole('button', { name: /^Play mini-app/ }).waitFor();
		assert.equal(await page.locator('iframe').count(), 0);
		assert.equal(await page.getByRole('button', { name: 'Stop mini-app' }).count(), 0);
		assert.deepEqual(
			errors.filter((error) => !/500|Internal Server Error|webtil|Failed to fetch/.test(error)),
			[]
		);
	} finally {
		await browser.close();
	}
});

/** Pictures of `who` asked of the CDN, of any kind. */
const asked = (state, who) => state.images.filter((path) => path.includes(who.did));

test('a profile link is a card only for an account a list would show; no picture of any other is asked for', async () => {
	for (const signedIn of [true, false]) {
		const { browser, page, state, errors } = await open({ signedIn });
		try {
			await page.goto(reader(clean, LINKED));
			await page.getByText('Top of the post').waitFor();
			await page.getByText('End of the post').scrollIntoViewIfNeeded();
			const line = (who) =>
				page
					.locator('[data-profile-embed]', { hasText: who.handle })
					.or(page.locator('[data-profile-embed]', { hasText: who.displayName }));
			// The one a list would show: its card, with its avatar; a card never needs the banner.
			const fine = page.locator('[data-profile-embed="card"]', { hasText: 'Pfine' });
			await fine.waitFor({ timeout: 60_000 });
			assert.equal(await fine.getByRole('link').getAttribute('href'), '/profile/pfine.test');
			for (let tries = 0; tries < 30 && !asked(state, pFine).length; tries++)
				await page.waitForTimeout(100);
			// UserAvatar requests the small CDN rendition, not the full-size profile image.
			assert.ok(
				asked(state, pFine).includes(`/img/avatar_thumbnail/plain/${pFine.did}/avatar@webp`),
				`missing avatar thumbnail: ${asked(state, pFine)}`
			);
			// Every lookup has been answered by now.
			for (const who of [...shut, pNoauth])
				for (let tries = 0; tries < 50 && !state.lookups.includes(who.handle); tries++)
					await page.waitForTimeout(100);
			await settle(page);
			assert.ok(!asked(state, pFine).some((path) => path.includes('/banner/')), 'a banner');
			// Blocked either way, muted, hidden by moderators, adult while that is off: the link
			// as it was written, and nothing of theirs requested.
			const refused = signedIn ? shut : [pHidden, pAdult, pNoauth];
			for (const who of refused) {
				assert.ok(state.lookups.includes(who.handle), `${who.handle} was not looked up`);
				const written = line(who);
				assert.equal(await written.getAttribute('data-profile-embed'), 'link', who.handle);
				assert.match(await written.innerText(), /^https:\/\/bsky\.app\/profile\//);
				assert.deepEqual(asked(state, who), [], `${who.handle}: pictures asked for`);
			}
			// Signed in, an account that only asks for sign-in is shown.
			if (signedIn)
				await page.locator('[data-profile-embed="card"]', { hasText: 'Pnoauth' }).waitFor();
			await shot(page, `reader-profile-links-${signedIn ? 'in' : 'out'}`);
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
});

test('an embedded post there is no way to show has no Show, opens nothing, and asks for no picture', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.goto(reader(clean, LINKED));
		await page.getByText('Top of the post').waitFor();
		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		for (const [who, reason] of [
			[pAdult, 'Adult content'],
			[pBlocked, 'Blocked account'],
			[pHidden, 'Hidden by moderators']
		]) {
			const card = page.locator(`[data-post-embed]:has([data-quote]):has-text("${reason}")`);
			await card.first().waitFor({ timeout: 60_000 });
			assert.equal(await card.count(), 1, reason);
			assert.equal(await card.getByRole('button', { name: 'Show' }).count(), 0, reason);
			assert.equal(await card.getByText('Embedded post pictured').count(), 0, reason);
			assert.equal(await card.locator('img').count(), 0, reason);
			// A press on the cover opens nothing.
			await card.locator('[data-quote]').click();
			await page.waitForTimeout(200);
			assert.match(page.url(), new RegExp(`/blog/${LINKED}$`), reason);
			assert.deepEqual(asked(state, who), [], `${who.handle}: pictures asked for`);
		}
		// A muted author's is covered, with a Show: that one can be read.
		await page
			.locator('[data-post-embed]', { hasText: 'Muted account' })
			.getByRole('button', { name: 'Show' })
			.click();
		await page.locator('[data-post-embed]').getByText('Embedded post quiet').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('replies there is no way to show are left out, muted and warned ones covered: under a blog post and on the thread page', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	const check = async (root, name) => {
		await root.getByText('An ordinary reply').waitFor();
		await settle(page);
		// Blocked either way, hidden by moderators, adult while that is off: not there, nor
		// what was written under them.
		for (const text of [
			'An adult reply',
			'Under the adult reply',
			'A blocked reply',
			'A blocking reply',
			'A hidden reply',
			'A reply labelled adult'
		])
			assert.equal(await root.getByText(text).count(), 0, `${name}: ${text}`);
		for (const rkey of ['m4', 'm4a', 'm5', 'm6', 'm7', 'm8'])
			assert.equal(await root.locator(`article[data-post-uri$="/${rkey}"]`).count(), 0, rkey);
		// Muted, and under a label that warns: there, covered, with nothing drawn or asked for.
		for (const [rkey, reason, text] of [
			['m2', 'Muted account', 'A muted reply'],
			['m3', 'Content warning', 'A warned reply']
		]) {
			const reply = root.locator(`article[data-post-uri$="/${rkey}"]`);
			await reply.getByText(reason).waitFor();
			assert.equal(await reply.getByText(text).count(), 0, `${name}: ${text} is shown`);
			assert.equal(await reply.locator('img[src*="feed_"]').count(), 0, `${name}: ${rkey} picture`);
		}
		assert.ok(
			!state.images.some((path) => /\/(reply|warned|adult)@jpeg/.test(path)),
			`${name}: a covered or left-out picture was asked for: ${state.images.join(' ')}`
		);
		assert.equal(await root.getByRole('button', { name: /hidden repl/ }).count(), 0, name);
		// What was said under a muted reply is not the muted account's.
		await root.getByText('Under the muted reply').waitFor();
		// One click shows it, with its picture.
		const quiet = root.locator('article[data-post-uri$="/m2"]');
		await quiet.getByRole('button', { name: 'Show' }).click();
		await quiet.getByText('A muted reply').waitFor();
		for (
			let tries = 0;
			tries < 30 && !state.images.some((path) => path.includes('/reply@jpeg'));
			tries++
		)
			await page.waitForTimeout(100);
		assert.ok(state.images.some((path) => path.includes(`${pMuted.did}/reply@jpeg`)));
		state.images.length = 0;
	};
	try {
		await page.goto(commented('moderated'));
		await page.getByText('End of the post').scrollIntoViewIfNeeded();
		await check(page.locator('[data-blog-comments]'), 'comments');
		await shot(page, 'reader-comments-moderated');

		await page.goto(`${base}/profile/clean.test/post/moderated`);
		await check(page.locator('[data-thread-view]'), 'thread');
		await shot(page, 'thread-moderated');

		// An announcement there is no way to show: no comments section, and no way to act on it.
		for (const name of ['hiddenroot', 'adultroot']) {
			state.threads.length = 0;
			await page.goto(commented(name));
			await page.getByText('End of the post').scrollIntoViewIfNeeded();
			for (let tries = 0; tries < 50 && !state.threads.length; tries++)
				await page.waitForTimeout(100);
			assert.deepEqual(state.threads, [name]);
			await page.locator('[data-blog-comments]').waitFor({ state: 'detached' });
			assert.equal(await page.getByText(/^Under a/).count(), 0, name);
			assert.equal(await page.locator('[data-post-actions]').count(), 0, name);
		}
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
