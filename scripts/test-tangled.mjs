// Tangled in a real browser against pnpm dev. Every request is mocked: Tangled's API, the knot,
// accounts' servers and the app view. No real account or repository is read; the fixture
// login's stars go to a fixture server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const date = '2026-11-18T12:00:00.000Z';
const BADGES = 'did:plc:badgesbadgesbadgesbadges';
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const AVATAR = 'bafkreieibvt35irfxdrgmu7pl5vcnptjxunn6cli332qh3jwuz67jzio4q';
const BLOB = 'bafkreihephpglym5uhcflu7aglcbntuv4yl2bzevp3gs5kky4swn7pzgde';
// Servers Tangled and Bluesky run, which cards may read without a click.
const KNOT = 'knot1.tangled.sh';
const PDS = 'https://fixture.us-east.host.bsky.network';
/** A server someone runs themselves: read only after a click. */
const OWN_PDS = 'https://pds.selfhosted-example.org';
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

// DIDs of the real shape: Kit reads a PDS only for those.
const person = (name) => ({
	did: `did:plc:${name.padEnd(24, 'x')}`,
	handle: `${name}.test`,
	displayName: name[0].toUpperCase() + name.slice(1)
});
/** The fixture login. */
const alice = person('alice');
const poster = person('poster');
/** Owns repositories and snippets. */
const owner = person('owner');
/** Opens issues and pull requests on them. */
const writer = person('writer');
const hushed = person('hushed');
const blocked = person('blocked');
const muted = person('muted');
const hidden = person('hidden');
/** Has a repository record, and nothing on Tangled. */
const empty = person('empty');
/** Tangled fails for them. */
const broken = person('broken');
/** Has only a Tangled profile. */
const profileonly = person('profileonly');
/** Keeps their records on a server of their own. */
const selfhosted = person('selfhosted');
/** An informational label, not a warning. */
const labelled = person('labelled');
/** Labelled with a warning. */
const warned = person('warned');
/** Has snippets and no repository. */
const snippetonly = person('snippetonly');
const people = [
	alice,
	poster,
	owner,
	writer,
	hushed,
	blocked,
	muted,
	hidden,
	empty,
	broken,
	profileonly,
	selfhosted,
	labelled,
	warned,
	snippetonly
];
const label = (who, val) => ({ src: LABELER, uri: who.did, val, cts: date });
const labels = {
	[hidden.did]: [label(hidden, '!hide')],
	[labelled.did]: [{ ...label(labelled, 'developer'), src: BADGES }],
	[writer.did]: [{ ...label(writer, 'developer'), src: BADGES }],
	[alice.did]: [
		{
			...label(alice, 'developer'),
			src: BADGES,
			uri: `at://${alice.did}/app.bsky.actor.profile/self`
		}
	],
	[warned.did]: [label(warned, '!warn')]
};
const viewers = {
	[owner.did]: {
		knownFollowers: {
			count: 2,
			followers: [
				{ ...hidden, labels: labels[hidden.did] },
				{ ...labelled, labels: labels[labelled.did] }
			]
		}
	},
	[blocked.did]: { blocking: `at://${alice.did}/app.bsky.graph.block/b` },
	[muted.did]: { muted: true },
	[hushed.did]: { muted: true }
};
const find = (id) => people.find((who) => who.did === id || who.handle === id);
const profileOf = (id, signedIn, badges) => {
	const who = find(id);
	return (
		who && {
			...who,
			labels: (labels[who.did] ?? []).filter((label) => badges || label.src !== BADGES),
			// Blocks and mutes are the reader's: none signed out.
			viewer: signedIn ? (viewers[who.did] ?? {}) : {}
		}
	);
};
const collections = (who) => {
	if (who === profileonly)
		return ['app.bsky.feed.post', 'org.tangled.actor.profile', 'community.lexicon.calendar.event'];
	if (who === snippetonly) return ['app.bsky.feed.post', 'org.tangled.snippet.string'];
	if ([owner, empty, broken, hidden, labelled, alice, warned, muted].includes(who))
		return ['app.bsky.feed.post', 'org.tangled.repo.declaration', 'sh.tangled.repo'];
	return ['app.bsky.feed.post'];
};

// Tangled.
const repoDid = (who, name) => `${who.did}${name.replace(/\W/g, '')}`;
const repoUri = (who, name) => `at://${repoDid(who, name)}/org.tangled.repo.manifest/self`;
/** Forks, by name, and the repository each came from. */
const forks = { fork: () => [blocked, 'core'], forked: () => [writer, 'jacquard'] };
const repoItem = (who, name) => ({
	uri: repoUri(who, name),
	value: {
		$type: 'org.tangled.repo.manifest',
		declaration: { name, owner: who.did },
		description: `${name}, by ${who.displayName}`,
		createdAt: date,
		...(forks[name] ? { source: { did: repoDid(...forks[name]()) } } : {})
	},
	knot: KNOT,
	defaultBranch: 'main'
});
const repoView = (who, name) => ({
	did: repoDid(who, name),
	slug: name,
	owner: { did: who.did, handle: who.handle, avatarCid: AVATAR },
	starCount: 7,
	forkCount: 1,
	openIssueCount: 2,
	openPullCount: 1,
	primaryLanguage: 'Rust'
});
const view = (who, name) => ({
	'org.tangled.repo.manifest:.': { 'org.tangled.repo.defs#repoViewBasic': repoView(who, name) }
});
/** What Tangled adds to repositories: their own view, and the view of what a fork came from. */
const enriched = (pairs) =>
	Object.fromEntries(
		pairs.flatMap(([who, name]) => [
			[repoUri(who, name), view(who, name)],
			...(forks[name] ? [[repoDid(...forks[name]()), view(...forks[name]())]] : [])
		])
	);
/** Every account's repositories, by name. */
const repos = {
	[owner.did]: [
		'core',
		'starred',
		'fork',
		'forked',
		...Array.from({ length: 23 }, (_, i) => `repo${i + 1}`)
	],
	[labelled.did]: ['core'],
	[alice.did]: ['core'],
	[warned.did]: ['core'],
	[blocked.did]: ['core'],
	[muted.did]: ['core'],
	[hidden.did]: ['core'],
	[broken.did]: ['core']
};
const SHA = 'c974f84d0e5a3b2c1f9e8d7c6b5a4f3e2d1c0b9a';
const tickets = {
	1: { author: writer, title: 'Crash on start', state: 'open' },
	2: { author: writer, title: 'Fix the crash on start', state: 'merged', targetBranch: 'main' },
	3: { author: hushed, title: 'An issue by a muted account', state: 'open' }
};
const FILE = 'line one\nline two\nline three\nline four\n';
const SNIPPET = "console.log('hello from a snippet');\n";
const snippets = {
	[owner.did]: ['3kowna'],
	[alice.did]: ['3kalice'],
	[labelled.did]: ['3klabel'],
	[snippetonly.did]: ['3konly'],
	[muted.did]: ['3kmuta'],
	[selfhosted.did]: ['3kselfa']
};
const snippetValue = {
	$type: 'org.tangled.snippet.string',
	snippet: {
		$type: 'org.tangled.snippet.string#textFile',
		name: 'hello.ts',
		content: { $type: 'blob', ref: { $link: BLOB }, mimeType: 'text/plain', size: SNIPPET.length }
	},
	description: 'Says hello',
	createdAt: date
};
const activity = {
	months: [
		{
			start: '2026-11-01T00:00:00Z',
			commits: 12,
			commitRepoCount: 1,
			commitRepos: [
				{
					repo: {
						name: 'core',
						ownerDid: owner.did,
						ownerHandle: owner.handle,
						did: repoDid(owner, 'core')
					},
					commits: 12,
					recent: [{ sha: SHA, subject: 'Speed up the build' }]
				}
			],
			repos: [
				{
					repo: { name: 'repo1', ownerDid: owner.did, ownerHandle: owner.handle },
					kind: 'created'
				},
				{
					repo: { name: 'badge-repo', ownerDid: writer.did, ownerHandle: writer.handle },
					kind: 'forked'
				},
				{
					repo: { name: 'quiet-repo', ownerDid: muted.did, ownerHandle: muted.handle },
					kind: 'forked'
				}
			],
			issues: [],
			pulls: []
		}
	],
	truncated: false
};

// Posts linking to Tangled.
const link = (path) => `https://tangled.org/${path}`;
const threads = {
	kinds: [
		link('owner.test/core'),
		link('owner.test/core/issues/1'),
		link('owner.test/core/pulls/2'),
		link(`owner.test/core/commit/${SHA.slice(0, 7)}`),
		link('owner.test/core/blob/main/src/main.rs#L2-3'),
		link('strings/owner.test/3kowna')
	],
	star: [link('owner.test/core'), link('owner.test/starred')],
	moderated: [
		link('blocked.test/core'),
		link('muted.test/core'),
		link('strings/muted.test/3kmuta'),
		link('hidden.test/core'),
		link('warned.test/core'),
		link('owner.test/core/issues/3'),
		link('owner.test/core')
	],
	failing: [
		link('broken.test/core'),
		link('owner.test/missing'),
		link('strings/owner.test/3kgone'),
		link('owner.test/core')
	],
	covered: [link('owner.test/core')],
	forks: [link('owner.test/fork'), link('owner.test/forked')],
	elsewhere: [link('strings/selfhosted.test/3kselfa')]
};
const postView = (rkey, index, uri, root, labelled = []) => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: `at://${poster.did}/app.bsky.feed.post/${rkey}${index || ''}`,
	cid: 'bafyreidummy',
	author: { ...poster, labels: [], viewer: {} },
	record: {
		$type: 'app.bsky.feed.post',
		text: `Link ${index + 1}`,
		createdAt: date,
		...(index ? { reply: { root, parent: root } } : {})
	},
	embed: {
		$type: 'app.bsky.embed.external#view',
		external: {
			uri,
			title: uri.replace('https://', ''),
			description: '',
			thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${poster.did}/bafkreithumb@jpeg`
		}
	},
	likeCount: 0,
	replyCount: index ? 0 : threads[rkey].length - 1,
	repostCount: 0,
	quoteCount: 0,
	labels: labelled.map((val) => ({
		src: poster.did,
		uri: `at://${poster.did}/app.bsky.feed.post/${rkey}`,
		val,
		cts: date
	})),
	viewer: {},
	indexedAt: date
});
function thread(rkey) {
	const links = threads[rkey];
	const root = { uri: `at://${poster.did}/app.bsky.feed.post/${rkey}`, cid: 'bafyreidummy' };
	const node = (post, replies = []) => ({
		$type: 'app.bsky.feed.defs#threadViewPost',
		post,
		replies
	});
	return node(
		postView(rkey, 0, links[0], root, rkey === 'covered' ? ['porn'] : []),
		links.slice(1).map((uri, index) => node(postView(rkey, index + 1, uri, root)))
	);
}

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
				aud: 'https://alice.pds.fixture.example.org',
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
 * A browser with everything mocked. `state.tangled` is every request to Tangled, a knot or an
 * account's server, as `METHOD url body`; `state.written` and `state.deleted` what the fixture
 * login wrote. `hold` keeps Tangled's activity answer back until `state.release()`.
 */
async function open({
	signedIn = false,
	hold = false,
	mobile = false,
	holdPrefs = false,
	hideBadges = false
} = {}) {
	const browser = await chromium.launch();
	const context = await browser.newContext({
		viewport: mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 },
		hasTouch: mobile,
		isMobile: mobile,
		serviceWorkers: 'block'
	});
	let release;
	const held = new Promise((resolve) => (release = resolve));
	const state = {
		tangled: [],
		written: [],
		deleted: [],
		release,
		subscribed: true,
		badgeBatches: 0
	};
	const json = (route, body, status = 200) =>
		route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
	const text = (route, body) => route.fulfill({ status: 200, contentType: 'text/plain', body });
	const missing = (route) => json(route, { error: 'NotFound', message: 'Not found' }, 404);
	const failing = (route) => json(route, { error: 'InternalServerError', message: 'Down' }, 500);

	async function tangled(route, url, nsid) {
		const params = url.searchParams;
		const input = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
		if (nsid === 'org.tangled.query.enrichResponse') {
			const { xrpc, params: inner } = input;
			if (inner.owner === broken.did || inner.subject === broken.did) return failing(route);
			if (xrpc === 'org.tangled.repo.getRepoByName') {
				const who = find(inner.owner);
				if (!who || !repos[who.did]?.includes(inner.name)) return missing(route);
				return json(route, {
					output: repoItem(who, inner.name),
					data: enriched([[who, inner.name]])
				});
			}
			if (xrpc === 'org.tangled.repo.listRepos') {
				const who = find(inner.subject);
				const names = repos[who?.did] ?? [];
				const from = Number(inner.cursor ?? 0);
				const page = names.slice(from, from + inner.limit);
				const next = from + inner.limit < names.length ? String(from + inner.limit) : undefined;
				return json(route, {
					output: {
						items: page.map((name) => repoItem(who, name)),
						...(next ? { cursor: next } : {})
					},
					data: enriched(page.map((name) => [who, name]))
				});
			}
			return missing(route);
		}
		if (nsid === 'org.tangled.track.getTicketView') {
			const [, , did, , number] = params.get('uri').split('/');
			const ticket = did === repoDid(owner, 'core') && tickets[number];
			if (!ticket) return missing(route);
			return json(route, {
				title: { text: ticket.title },
				body: { text: 'Steps to reproduce.' },
				author: { did: ticket.author.did, handle: ticket.author.handle },
				state: ticket.state,
				createdAt: date,
				...(ticket.targetBranch ? { targetBranch: ticket.targetBranch } : {})
			});
		}
		if (nsid === 'org.tangled.feed.countComments') return json(route, { count: 2 });
		if (nsid === 'org.tangled.feed.getStar') {
			if (params.get('actor') === alice.did && params.get('subject') === repoDid(owner, 'starred'))
				return json(route, { uri: `at://${alice.did}/org.tangled.feed.star/3kold` });
			return json(route, { error: 'RecordNotFound', message: 'No star' }, 404);
		}
		if (nsid === 'org.tangled.string.getString') {
			const [, , did, , rkey] = params.get('uri').split('/');
			if (!snippets[did]?.includes(rkey)) return missing(route);
			return json(route, { uri: params.get('uri'), cid: 'bafyreidummy', value: snippetValue });
		}
		if (nsid === 'org.tangled.string.listStrings') {
			const did = params.get('subject');
			if (did === broken.did) return failing(route);
			return json(route, {
				items: (snippets[did] ?? []).map((rkey) => ({
					uri: `at://${did}/org.tangled.snippet.string/${rkey}`,
					cid: 'bafyreidummy',
					value: snippetValue
				})),
				total: snippets[did]?.length ?? 0
			});
		}
		if (nsid === 'org.tangled.actor.getProfileActivity') {
			const did = params.get('actor');
			if (did === broken.did) return failing(route);
			if (hold && did === owner.did) await held;
			return json(
				route,
				[owner.did, alice.did, labelled.did].includes(did)
					? activity
					: { months: [], truncated: false }
			);
		}
		// The knot, or Tangled's API in front of it.
		if (nsid.endsWith('git.listCommits'))
			return json(route, {
				commits: [
					{
						hash: SHA,
						message: 'Speed up the build\n\nBy caching.',
						author: { name: 'Owner', email: 'owner@example.com', when: date }
					}
				]
			});
		if (nsid.endsWith('git.getBlob')) return text(route, FILE);
		return missing(route);
	}

	await context.route(/^https:\/\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.startsWith('/xrpc/') ? url.pathname.slice(6) : '';
		const server = url.origin === PDS || url.origin === OWN_PDS;
		// Exclude unrelated profile reads (collections and the RPG sprite).
		if (
			url.hostname === 'api.tangled.org' ||
			url.hostname === KNOT ||
			(server &&
				(nsid === 'com.atproto.sync.getBlob' ||
					url.searchParams.get('collection')?.includes('tangled.')))
		)
			state.tangled.push(`${request.method()} ${url.href} ${request.postData() ?? ''}`);
		if (url.hostname === 'api.tangled.org' || url.hostname === KNOT)
			return tangled(route, url, nsid);
		if (
			(server || url.hostname === 'alice.pds.fixture.example.org') &&
			nsid === 'com.atproto.sync.getBlob'
		)
			return url.searchParams.get('cid') === BLOB
				? route.fulfill({ status: 200, contentType: 'text/plain', body: SNIPPET })
				: missing(route);
		if (url.hostname === 'cdn.bsky.app')
			return route.fulfill({ status: 200, contentType: 'image/gif', body: PIXEL });
		if (url.hostname === 'plc.directory') {
			const did = decodeURIComponent(url.pathname.slice(1));
			return json(route, {
				id: did,
				service: [
					{
						id: '#atproto_pds',
						type: 'AtprotoPersonalDataServer',
						serviceEndpoint:
							did === alice.did
								? 'https://alice.pds.fixture.example.org'
								: did === selfhosted.did
									? OWN_PDS
									: PDS
					}
				]
			});
		}
		const params = url.searchParams;
		if (nsid === 'com.atproto.repo.createRecord') {
			const body = request.postDataJSON();
			state.written.push({ host: url.hostname, ...body });
			return json(route, {
				uri: `at://${body.repo}/${body.collection}/3kstar${state.written.length}`,
				cid: 'bafyreidummy'
			});
		}
		if (
			nsid === 'com.atproto.repo.getRecord' &&
			params.get('collection') === 'org.tangled.feed.star'
		) {
			const written = state.written[0];
			if (params.get('repo') !== alice.did || params.get('rkey') !== '3kstar1' || !written)
				return missing(route);
			return json(route, {
				uri: `at://${alice.did}/org.tangled.feed.star/3kstar1`,
				value: written.record,
				cid: 'fresh-star-revision'
			});
		}
		if (nsid === 'com.atproto.repo.deleteRecord') {
			state.deleted.push({ host: url.hostname, ...request.postDataJSON() });
			return json(route, {});
		}
		if (nsid === 'com.atproto.repo.describeRepo') {
			const who = find(params.get('repo'));
			return json(route, { collections: who ? collections(who) : [] });
		}
		if (nsid === 'com.atproto.identity.resolveHandle') {
			const who = find(params.get('handle'));
			return who ? json(route, { did: who.did }) : json(route, { error: 'InvalidRequest' }, 400);
		}
		const badges = request.headers()['atproto-accept-labelers']?.includes(BADGES);
		if (nsid === 'app.bsky.actor.getProfile') {
			const profile = profileOf(params.get('actor'), signedIn, badges);
			return profile
				? json(route, profile)
				: json(route, { error: 'InvalidRequest', message: 'Profile not found' }, 400);
		}
		if (nsid === 'app.bsky.actor.getProfiles') {
			if (badges) state.badgeBatches++;
			return json(route, {
				profiles: params
					.getAll('actors')
					.map((actor) => profileOf(actor, signedIn, badges))
					.filter(Boolean)
			});
		}
		if (nsid === 'app.bsky.feed.getPostThread') {
			const rkey = params.get('uri').split('/').at(-1);
			return threads[rkey] ? json(route, { thread: thread(rkey) }) : missing(route);
		}
		if (nsid === 'app.bsky.unspecced.getPostThreadV2') return json(route, { thread: [] });
		if (nsid === 'app.bsky.feed.getAuthorFeed') return json(route, { feed: [] });
		if (nsid === 'app.bsky.actor.getPreferences') {
			if (holdPrefs) await held;
			if (!state.subscribed) return json(route, { preferences: [] });
			return json(route, {
				preferences: [
					{ $type: 'app.bsky.actor.defs#labelersPref', labelers: [{ did: BADGES }] },
					...(hideBadges
						? [
								{
									$type: 'app.bsky.actor.defs#contentLabelPref',
									label: 'developer',
									labelerDid: BADGES,
									visibility: 'hide'
								}
							]
						: [])
				]
			});
		}
		if (nsid === 'app.bsky.labeler.getServices' && !params.getAll('dids').includes(BADGES))
			return json(route, { views: [] });
		if (nsid === 'app.bsky.labeler.getServices')
			return json(route, {
				views: [
					{
						creator: { did: BADGES },
						policies: {
							labelValues: ['developer'],
							labelValueDefinitions: [
								{
									identifier: 'developer',
									severity: 'inform',
									blurs: 'none',
									defaultSetting: 'warn',
									locales: []
								}
							]
						}
					}
				]
			});
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		if (nsid === 'chat.bsky.convo.listConvos') return json(route, { convos: [] });
		if (nsid === 'chat.bsky.convo.getLog') return json(route, { logs: [], cursor: '1' });
		return json(route, {});
	});
	const errors = [];
	const page = await context.newPage();
	page.on('pageerror', (error) => errors.push(String(error)));
	await page.goto(`${base}/favicon.svg`);
	const stored = signedIn ? await login() : null;
	await page.evaluate((stored) => {
		if (!stored) return;
		localStorage.setItem('atcute-oauth:version', '2');
		localStorage.setItem(`atcute-oauth:sessions:${stored.value.info.sub}`, JSON.stringify(stored));
		localStorage.setItem('atproto-current-login', stored.value.info.sub);
	}, stored);
	return { browser, page, state, errors };
}

/** How each Tangled link on the page shows, once none is waiting. */
async function settled(page, count) {
	await page.waitForFunction(
		(count) => {
			const frames = [...document.querySelectorAll('[data-tangled-embed]')];
			const waiting = frames.find((frame) => frame.dataset.tangledEmbed === 'pending');
			// Cards are read as they come near the screen.
			waiting?.scrollIntoView({ block: 'center' });
			return frames.length >= count && !waiting;
		},
		count,
		{ timeout: 20_000 }
	);
	return page.evaluate(() =>
		[...document.querySelectorAll('[data-tangled-embed]')].map(
			(frame) => frame.dataset.tangledEmbed
		)
	);
}
const frame = (page, index) => page.locator('[data-tangled-embed]').nth(index);
/** Requests to Tangled, its knot and accounts' servers that name any of these accounts. */
const about = (state, ...who) =>
	state.tangled.filter((request) =>
		who.some(
			(person) =>
				request.includes(person.did) ||
				request.includes(encodeURIComponent(person.did)) ||
				request.includes(person.handle)
		)
	);

test('each kind of Tangled link is its card, signed out with no Star button', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/profile/poster.test/post/kinds`);
		assert.deepEqual(await settled(page, 6), ['card', 'card', 'card', 'card', 'card', 'card']);
		await frame(page, 0).getByText('core, by Owner').waitFor();
		assert.equal(await frame(page, 0).locator('img').count(), 1, 'the owner’s picture');
		await frame(page, 1).getByText('Crash on start').waitFor();
		await frame(page, 2).getByText('Fix the crash on start').waitFor();
		await frame(page, 2).getByText('Merged').waitFor();
		await frame(page, 3).getByText('Speed up the build').waitFor();
		await frame(page, 4).getByText('line two').waitFor();
		assert.equal(await frame(page, 4).getByText('line four').count(), 0);
		await frame(page, 5).getByText("console.log('hello from a snippet');").waitFor();
		await frame(page, 5).getByText('Says hello').waitFor();
		assert.equal(await page.getByRole('button', { name: /^Star/ }).count(), 0);
		assert.ok(state.tangled.length > 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('same-DID reauthorization replaces the mounted star writer and repeats lookups', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
		await page.goto(`${base}/profile/poster.test/post/star`);
		await settled(page, 2);
		await frame(page, 1).getByRole('button', { name: 'Star', pressed: true }).waitFor();
		const key = await page.evaluate(async (did) => {
			const loaded = (path) =>
				performance
					.getEntriesByType('resource')
					.find((entry) => new URL(entry.name).pathname === path).name;
			const { auth } = await import(loaded('/src/lib/atproto.ts'));
			const { writerFor } = await import(loaded('/src/lib/apps/tangled/write.ts'));
			const old = writerFor(did);
			window.writerReplaced = () => writerFor(did) !== old;
			return `svelte-atproto:session:${auth.metadata.client_id}:${did}`;
		}, alice.did);
		const lookups = () =>
			state.tangled.filter((request) => request.includes('org.tangled.feed.getStar')).length;
		const before = lookups();
		assert.ok(before > 0);
		const tab = await page.context().newPage();
		await tab.goto(`${base}/favicon.svg`);
		const fixture = await login();
		fixture.revision++;
		fixture.value.token.access = 'TEST-ONLY-second-alice';
		await tab.evaluate(
			({ key, fixture }) => {
				localStorage.setItem(key, 'second-login');
				localStorage.setItem(
					`atcute-oauth:sessions:${fixture.value.info.sub}`,
					JSON.stringify(fixture)
				);
			},
			{ key, fixture }
		);
		await page.waitForFunction(() => window.writerReplaced(), null, { timeout: 10000 });
		await frame(page, 1).getByRole('button', { name: 'Star', pressed: true }).waitFor();
		assert.ok(lookups() > before);
		assert.deepEqual(state.written, []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('signed in, Star writes a star to the account’s repository and takes it back', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.goto(`${base}/profile/poster.test/post/star`);
		assert.deepEqual(await settled(page, 2), ['card', 'card']);
		// A star given before is known.
		await frame(page, 1).getByRole('button', { name: 'Star', pressed: true }).waitFor();
		const star = frame(page, 0).getByRole('button', { name: 'Star', pressed: false });
		await star.waitFor();
		await star.click();
		await frame(page, 0).getByRole('button', { name: 'Star', pressed: true }).waitFor();
		for (let tries = 0; tries < 50 && !state.written.length; tries++)
			await page.waitForTimeout(100);
		assert.equal(state.written.length, 1);
		const [written] = state.written;
		assert.equal(written.host, 'alice.pds.fixture.example.org');
		assert.equal(written.repo, alice.did);
		assert.equal(written.collection, 'org.tangled.feed.star');
		assert.equal(written.record.$type, 'org.tangled.feed.star');
		assert.deepEqual(written.record.subject, {
			$type: 'org.tangled.feed.star#repo',
			identity: repoDid(owner, 'core')
		});

		await frame(page, 0).getByRole('button', { name: 'Star', pressed: true }).click();
		await frame(page, 0).getByRole('button', { name: 'Star', pressed: false }).waitFor();
		for (let tries = 0; tries < 50 && !state.deleted.length; tries++)
			await page.waitForTimeout(100);
		assert.deepEqual(state.deleted, [
			{
				host: 'alice.pds.fixture.example.org',
				repo: alice.did,
				collection: 'org.tangled.feed.star',
				rkey: '3kstar1',
				swapRecord: 'fresh-star-revision'
			}
		]);
		assert.equal(state.written.length, 1, 'nothing else written');
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('blocked, muted, hidden and warned accounts’ links stay links, and Tangled is asked nothing of them', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.goto(`${base}/profile/poster.test/post/moderated`);
		assert.deepEqual(await settled(page, 7), [
			'link',
			'link',
			'link',
			'link',
			'link',
			'link',
			'card'
		]);
		assert.deepEqual(about(state, blocked, muted, hidden, warned), []);
		// The issue was read, as its repository's owner may be shown; its muted author keeps it a link.
		assert.equal(await page.getByText('An issue by a muted account').count(), 0);
		// The ordinary link card stays.
		await page.getByText('tangled.org/blocked.test/core').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a card in a post whose media is covered has no pictures', async () => {
	const { browser, page, errors } = await open();
	try {
		await page.goto(`${base}/profile/poster.test/post/covered`);
		assert.deepEqual(await settled(page, 1), ['plain']);
		await frame(page, 0).getByText('core, by Owner').waitFor();
		assert.equal(await frame(page, 0).locator('img').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a snippet on a server its author runs is read only after Load', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/profile/poster.test/post/elsewhere`);
		assert.deepEqual(await settled(page, 1), ['load']);
		const own = () => state.tangled.filter((request) => request.includes(OWN_PDS));
		assert.deepEqual(own(), []);
		await page.getByRole('button', { name: 'Load code snippet' }).click();
		await frame(page, 0).getByText("console.log('hello from a snippet');").waitFor();
		assert.equal(await frame(page, 0).getAttribute('data-tangled-embed'), 'card');
		assert.equal(own().length, 1);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a link Tangled cannot read, or that names nothing, stays a link', async () => {
	const { browser, page, errors } = await open();
	try {
		await page.goto(`${base}/profile/poster.test/post/failing`);
		assert.deepEqual(await settled(page, 4), ['link', 'link', 'link', 'card']);
		await page.getByText('tangled.org/broken.test/core').waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a fork names the account it came from only when the reader may see it', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		// In posts: the card stays, without the name of a blocked account's repository.
		await page.goto(`${base}/profile/poster.test/post/forks`);
		assert.deepEqual(await settled(page, 2), ['card', 'card']);
		await frame(page, 0).getByText('Forked from another repository').waitFor();
		await frame(page, 1).getByText('Forked from writer.test/jacquard').waitFor();
		assert.equal(await page.getByText('blocked.test/core').count(), 0);

		// On the owner's profile the same.
		await page.goto(`${base}/profile/owner.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByText('Forked from writer.test/jacquard').waitFor();
		await page.getByText('Forked from another repository').waitFor();
		assert.equal(await page.getByText('Forked from blocked.test/core').count(), 0);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a profile’s Tangled section: repositories page by page, activity and snippets', async () => {
	const { browser, page, state, errors } = await open({ hold: true });
	try {
		await page.goto(`${base}/profile/owner.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByRole('tab', { name: 'Repos', selected: true }).waitFor();
		await page.getByText('core, by Owner').waitFor();
		// The second page comes as the list nears its end.
		await page.getByText('repo23, by Owner').scrollIntoViewIfNeeded();
		await page.getByText('repo23, by Owner').waitFor();
		assert.equal(await page.locator('main li article').count(), 27);
		// On one account's own list, its picture is not repeated, and signed out there is no star.
		assert.equal(await page.locator('main li article img').count(), 0);
		assert.equal(await page.getByRole('button', { name: /^Star/ }).count(), 0);

		await page.getByRole('tab', { name: 'Activity' }).click();
		await page.getByRole('status', { name: 'Loading' }).first().waitFor();
		state.release();
		await page.getByText('12 commits').first().waitFor();
		await page.getByRole('link', { name: 'repo1' }).waitFor();

		await page.getByRole('tab', { name: 'Snippets' }).click();
		await page.getByText("console.log('hello from a snippet');").waitFor();
		await page.getByRole('link', { name: /Says hello/ }).waitFor();
		assert.equal(
			await page.getByRole('link', { name: /Says hello/ }).getAttribute('href'),
			'https://tangled.org/strings/owner.test/3kowna'
		);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('informational account and profile labels allow all three tabs, including my own', async () => {
	const { browser, page, errors } = await open({ signedIn: true });
	try {
		for (const who of [alice, labelled]) {
			await page.goto(`${base}/profile/${who.handle}`);
			await page.getByRole('radio', { name: 'Tangled' }).click();
			await page.getByText(`core, by ${who.displayName}`).waitFor({ timeout: 5000 });
			await page.getByRole('tab', { name: 'Activity' }).click();
			await page.getByText('12 commits').first().waitFor();
			await page.getByRole('link', { name: 'repo1' }).waitFor();
			assert.equal(await page.getByText('quiet-repo').count(), 0);
			await page.getByRole('tab', { name: 'Snippets' }).click();
			await page.getByText("console.log('hello from a snippet');").waitFor();
		}
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('a clean owner with labelled known followers rechecks each tab before any new reads', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.goto(`${base}/profile/owner.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByText('core, by Owner').waitFor();
		const snippets = () => state.tangled.filter((entry) => entry.includes('listStrings'));
		const profile = '**/xrpc/app.bsky.actor.getProfile?*';
		const held = Promise.withResolvers();
		await page.route(profile, async (route) => {
			if (new URL(route.request().url()).searchParams.get('actor') !== owner.did)
				return route.fallback();
			await held.promise;
			await route.fulfill({ status: 500, json: { error: 'InternalServerError' } });
		});
		await page.getByRole('tab', { name: 'Snippets' }).click();
		await page.getByRole('status', { name: 'Loading' }).first().waitFor({ timeout: 5000 });
		assert.deepEqual(snippets(), []);
		held.resolve();
		await page.locator('[data-tangled-gate="unknown"]').waitFor({ timeout: 5000 });
		assert.deepEqual(snippets(), []);
		await page.unroute(profile);
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByText("console.log('hello from a snippet');").waitFor();
		await page.route(profile, (route) =>
			route.fulfill({ json: { ...owner, labels: [], viewer: { muted: true } } })
		);
		await page.getByRole('tab', { name: 'Activity' }).click();
		await page.locator('[data-tangled-gate="warning"]').waitFor({ timeout: 5000 });
		assert.ok(!state.tangled.some((entry) => entry.includes('getProfileActivity')));
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('changing subscriptions checks fork and activity owners again and invalidates warm approvals', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true, hideBadges: true });
	try {
		state.subscribed = false;
		await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
		await page.goto(`${base}/profile/owner.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByText('Forked from writer.test/jacquard').waitFor();
		await page.getByRole('tab', { name: 'Activity' }).click();
		await page.getByText('badge-repo').first().waitFor({ timeout: 5000 });
		state.subscribed = true;
		await page.evaluate(async () => {
			const url = performance
				.getEntriesByType('resource')
				.find((entry) => new URL(entry.name).pathname === '/src/lib/state/session.svelte.ts').name;
			const { session } = await import(url);
			await session.loadPrefs();
		});
		await page.getByRole('link', { name: 'repo1' }).waitFor();
		assert.ok(state.badgeBatches > 0);
		assert.equal(await page.getByText('badge-repo').count(), 0);
		await page.getByRole('tab', { name: 'Repos' }).click();
		await page.getByText('Forked from another repository').first().waitFor();
		assert.equal(await page.getByText('Forked from writer.test/jacquard').count(), 0);
		// Reload with a previously successful policy in IndexedDB but failed current preferences.
		await page.route('**/xrpc/app.bsky.actor.getPreferences*', (route) =>
			route.fulfill({ status: 500, json: { error: 'InternalServerError' } })
		);
		await page.reload();
		state.tangled.length = 0;
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.locator('[data-tangled-gate="unknown"]').waitFor({ timeout: 5000 });
		assert.deepEqual(about(state, owner), []);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('switching accounts discards a pending activity lookup and checks the new viewer', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true, hold: true });
	try {
		const second = await login();
		second.value.info.sub = poster.did;
		second.value.info.aud = 'https://poster.pds.fixture.example.org';
		second.value.token.access = 'TEST-ONLY-access-poster';
		await page.evaluate(
			(fixture) =>
				localStorage.setItem(
					`atcute-oauth:sessions:${fixture.value.info.sub}`,
					JSON.stringify(fixture)
				),
			second
		);
		await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
		await page.goto(`${base}/profile/owner.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByText('core, by Owner').waitFor();
		const activityUrl = '**/xrpc/org.tangled.actor.getProfileActivity?*';
		const pending = page.waitForRequest(activityUrl);
		// Let the original viewer's parallel actor check finish before switching.
		const approved = page.waitForResponse((response) => {
			const url = new URL(response.url());
			return (
				url.pathname.endsWith('/app.bsky.actor.getProfiles') &&
				url.searchParams.getAll('actors').join() === owner.did
			);
		});
		await page.getByRole('tab', { name: 'Activity' }).click();
		await pending;
		await (await approved).finished();
		let leakedBatches = 0;
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (
				url.hostname === 'poster.pds.fixture.example.org' &&
				url.pathname.endsWith('/app.bsky.actor.getProfiles') &&
				url.searchParams.getAll('actors').some((did) => did === writer.did || did === muted.did)
			)
				leakedBatches++;
		});
		await page.route(
			'https://poster.pds.fixture.example.org/xrpc/app.bsky.actor.getProfile?*',
			(route) => {
				const who = find(new URL(route.request().url()).searchParams.get('actor'));
				return who === owner
					? route.fulfill({ json: { ...owner, labels: [], viewer: { muted: true } } })
					: route.fallback();
			}
		);
		await page.evaluate(async (did) => {
			const url = performance
				.getEntriesByType('resource')
				.find((entry) => new URL(entry.name).pathname === '/src/lib/state/session.svelte.ts').name;
			const { session } = await import(url);
			window.fixtureSession = session;
			window.oldContext = session.moderationContext;
			await session.switchTo(did);
		}, poster.did);
		await page.waitForFunction(
			(did) =>
				window.fixtureSession.did === did &&
				window.fixtureSession.moderationContext &&
				window.oldContext !== window.fixtureSession.moderationContext,
			poster.did,
			{ timeout: 5000 }
		);
		const released = page.waitForResponse(activityUrl);
		state.release();
		await (await released).finished();
		// Let the old read process its body before navigation can cancel any request.
		await page.evaluate(
			() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
		);
		assert.equal(leakedBatches, 0);
		state.tangled.length = 0;
		await page.goto(`${base}/profile/owner.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByRole('tab', { name: 'Activity' }).click();
		await page.locator('[data-tangled-gate="warning"]').waitFor({ timeout: 5000 });
		assert.deepEqual(about(state, owner), []);
		assert.deepEqual(errors, []);
	} finally {
		state.release();
		await browser.close();
	}
});

test('waits for preferences and never requests hidden, muted or warned tabs', async () => {
	const { browser, page, state, errors } = await open({
		signedIn: true,
		holdPrefs: true,
		hideBadges: true
	});
	try {
		for (const who of [labelled, alice, muted, warned]) {
			await page.goto(`${base}/profile/${who.handle}`);
			await page.getByRole('radio', { name: 'Tangled' }).click();
			if (who === labelled) {
				await page.getByRole('tab', { name: 'Snippets' }).click();
				await page.getByRole('tab', { name: 'Activity' }).click();
				assert.deepEqual(about(state, who), []);
				state.release();
			}
			for (const name of ['Repos', 'Activity', 'Snippets']) {
				await page.getByRole('tab', { name }).click();
				await page
					.locator('[data-tangled-gate="hidden"], [data-tangled-gate="warning"]')
					.waitFor({ timeout: 5000 });
			}
			assert.deepEqual(about(state, who), []);
		}
		assert.deepEqual(errors, []);
	} finally {
		state.release();
		await browser.close();
	}
});

test('failed preferences refresh default definitions without approving Tangled', async () => {
	const { browser, page, state, errors } = await open({ signedIn: true });
	try {
		await page.addInitScript(() => performance.setResourceTimingBufferSize(2000));
		await page.route('**/xrpc/app.bsky.labeler.getServices?*', (route) => {
			const dids = new URL(route.request().url()).searchParams.getAll('dids');
			if (dids.includes(BADGES)) return route.fallback();
			assert.deepEqual(dids, [LABELER]);
			return route.fulfill({
				json: {
					views: [
						{
							creator: { did: LABELER },
							policies: {
								labelValues: ['safety'],
								labelValueDefinitions: [
									{
										identifier: 'safety',
										blurs: 'content',
										severity: 'alert',
										defaultSetting: 'hide',
										locales: []
									}
								]
							}
						}
					]
				}
			});
		});
		await page.route('**/xrpc/app.bsky.actor.getPreferences*', (route) =>
			route.fulfill({ status: 500, json: { error: 'InternalServerError' } })
		);
		await page.goto(`${base}/profile/labelled.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.locator('[data-tangled-gate="unknown"]').waitFor({ timeout: 5000 });
		await page.evaluate(async () => {
			const url = performance
				.getEntriesByType('resource')
				.find((entry) => new URL(entry.name).pathname === '/src/lib/state/session.svelte.ts').name;
			window.fixtureSession = (await import(url)).session;
		});
		await page.waitForFunction(
			(did) => window.fixtureSession.labelDefs[did]?.safety?.identifier === 'safety',
			LABELER,
			{ timeout: 5000 }
		);
		assert.equal(await page.evaluate(() => window.fixtureSession.moderationContext), null);
		assert.deepEqual(about(state, labelled), []);
		await page.unroute('**/xrpc/app.bsky.actor.getPreferences*');
		await page.getByRole('button', { name: 'Try again' }).click();
		await page.getByText('core, by Labelled').waitFor({ timeout: 5000 });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});

test('the section is only for accounts with repositories or snippets; empty and failing tabs', async () => {
	const { browser, page, state, errors } = await open();
	try {
		await page.goto(`${base}/profile/profileonly.test`);
		await page.getByRole('radio', { name: 'Events' }).waitFor();
		assert.equal(await page.getByRole('radio', { name: 'Tangled' }).count(), 0);

		await page.goto(`${base}/profile/empty.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByText('No repositories').waitFor();
		await page.getByRole('tab', { name: 'Activity' }).click();
		await page.getByText('No activity in the last six months').waitFor();
		await page.getByRole('tab', { name: 'Snippets' }).click();
		await page.getByText('No snippets').waitFor();

		await page.goto(`${base}/profile/broken.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByRole('button', { name: 'Try again' }).waitFor();
		await page.getByRole('tab', { name: 'Activity' }).click();
		await page.getByRole('button', { name: 'Try again' }).waitFor();

		// Hidden by moderators: a notice, and nothing asked of Tangled.
		await page.goto(`${base}/profile/hidden.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.locator('[data-tangled-gate="hidden"]').waitFor();
		assert.deepEqual(about(state, hidden), []);

		// Snippets and no repository: the section opens on Snippets.
		await page.goto(`${base}/profile/snippetonly.test`);
		await page.getByRole('radio', { name: 'Tangled' }).click();
		await page.getByRole('tab', { name: 'Snippets', selected: true }).waitFor();
		await page.getByText("console.log('hello from a snippet');").waitFor();
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
});
