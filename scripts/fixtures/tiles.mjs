// A signed-in fixture account, a post that carries a mini-app, the accounts that published
// mini-apps and their server, against pnpm dev. Auth state is injected through Vite modules
// and every request is mocked: no real account is used and nothing leaves the machine.
import { chromium } from 'playwright';

export const base = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
export const date = '2026-11-18T12:00:00.000Z';
export const MODERATION = 'did:plc:ar7c4by46qjdydhdevvrndac';
export const me = { did: 'did:plc:me', handle: 'me.test', displayName: 'Me' };
export const author = { did: 'did:plc:author', handle: 'author.test', displayName: 'Author' };
/** Publishes mini-apps. */
export const maker = {
	did: 'did:plc:izttpdp3l6vss5crelt5kcux',
	handle: 'tiles.test',
	displayName: 'Tiles'
};
/** Publishes one too; the tests label or block it. */
export const other = {
	did: 'did:plc:kwgllf365cwmxbnxitx4pjdj',
	handle: 'other.test',
	displayName: 'Other',
	avatar:
		'https://cdn.bsky.app/img/avatar/plain/did:plc:kwgllf365cwmxbnxitx4pjdj/bafkreiavatar@jpeg'
};

// A blob address is base32: letters, and the digits 2 to 7.
export const blobCid = (index) =>
	`bafkrei${[...String(index).padStart(4, '0')].map((digit) => 'abcdefghij'[digit]).join('')}${'a'.repeat(48)}`;
export const recordCid = (index) =>
	`bafyrei${[...String(index).padStart(4, '0')].map((digit) => 'abcdefghij'[digit]).join('')}${'a'.repeat(48)}`;

/** A mini-app's record, as its author's server returns it. */
export const tileRecord = (did, rkey, index, { name, short, description = 'A mini-app' } = {}) => ({
	uri: `at://${did}/ing.dasl.masl/${rkey}`,
	cid: recordCid(index),
	value: {
		$type: 'ing.dasl.masl',
		tile: {
			name: name ?? `Tile ${index}`,
			...(short ? { short_name: short } : {}),
			description,
			icons: [
				{ src: '/mask.png', sizes: '512x512', purpose: 'monochrome' },
				{ src: '/icon.png', sizes: '192x192' }
			],
			screenshots: [{ src: '/shot.png' }],
			resources: {
				'/': {
					src: { ref: { $link: blobCid(index + 5000) }, mimeType: 'text/html' },
					'content-type': 'text/html'
				},
				'/icon.png': { src: { ref: { $link: blobCid(index + 1000) }, mimeType: 'image/png' } },
				'/mask.png': { src: { ref: { $link: blobCid(index + 2000) }, mimeType: 'image/png' } },
				'/shot.png': { src: { ref: { $link: blobCid(index) }, mimeType: 'image/png' } }
			}
		}
	}
});

export const pong = tileRecord(maker.did, 'pong', 1, {
	name: 'Pong Deluxe Edition',
	short: 'Pong',
	description: 'The old game, for two thumbs.'
});
export const chess = tileRecord(maker.did, 'chess', 2, { name: 'Chess', description: 'A board.' });
export const notes = tileRecord(maker.did, 'notes', 3, { name: 'Notes' });
export const theirs = tileRecord(other.did, 'synth', 4, { name: 'Synth' });

/** An install record, as mu writes it. */
export const install = (rkey, record, createdAt = date) => ({
	uri: `at://${me.did}/ing.dasl.install/${rkey}`,
	cid: recordCid(9000),
	value: {
		$type: 'ing.dasl.install',
		subject: { uri: record.uri, cid: record.cid },
		createdAt
	}
});

const post = (id, text, by = author) => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: `at://${by.did}/app.bsky.feed.post/${id}`,
	cid: 'bafyreidummy',
	author: by,
	record: { $type: 'app.bsky.feed.post', text, createdAt: date },
	indexedAt: date,
	likeCount: 2,
	replyCount: 1,
	repostCount: 0
});
/** A post whose link card points at a mini-app, as mu writes it: posted before it was republished. */
export const tilePost = {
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
				tile: { uri: pong.uri, cid: recordCid(7777) }
			}
		}
	},
	embed: {
		$type: 'app.bsky.embed.external#view',
		external: {
			uri: 'https://mu.social/profile/a/post/b',
			title: 'Pong',
			description: 'A game',
			thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${author.did}/${blobCid(42)}@jpeg`
		}
	}
};
const posts = [
	tilePost,
	...[
		'Spent the weekend rebuilding the raised beds. The tomatoes get the sunny corner this year.',
		'Version 2 is out. Notes and a short changelog are on the blog.',
		'Three days on the coast path, mostly in fog. Worth it.',
		'Does anyone have a good recipe for sourdough that works in a small oven?'
	].map((text, index) => post(`post-${index}`, text))
];
export const savedPost = post('saved', 'A post worth keeping for later.');

const picture = (hue) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="382" height="200"><rect width="382" height="200" fill="hsl(${hue} 45% 55%)"/><circle cx="290" cy="60" r="34" fill="hsl(${hue} 60% 80%)"/><rect x="40" y="120" width="160" height="26" rx="13" fill="hsl(${hue} 45% 30%)"/></svg>`;

/** A mini-app as apps.atmo.tools lists it. */
export const storeItem = (record, by, installs, extra = {}) => ({
	uri: record.uri,
	cid: record.cid,
	name: record.value.tile.name,
	description: record.value.tile.description,
	categories: ['games'],
	icon: `https://cdn.bsky.app/img/avatar_thumbnail/plain/${by.did}/${blobCid(1000 + installs)}@webp`,
	screenshot: `https://cdn.bsky.app/img/feed_thumbnail/plain/${by.did}/${blobCid(installs)}@webp`,
	author: { did: by.did, handle: by.handle, displayName: `${by.displayName} (store)` },
	installs,
	createdAt: date,
	url: `https://apps.atmo.tools/app/${by.did}/${record.uri.split('/').at(-1)}`,
	...extra
});
/** One the store covers by a label: nothing of its own. */
export const storeStub = (record, by, installs, labels) => ({
	uri: record.uri,
	cid: record.cid,
	author: { did: by.did, handle: by.handle },
	installs,
	createdAt: date,
	url: `https://apps.atmo.tools/app/${by.did}/${record.uri.split('/').at(-1)}`,
	labels,
	covered: true
});
export const hidden = tileRecord(maker.did, 'hidden', 5, { name: 'Hidden Gem' });
export const warned = tileRecord(maker.did, 'warned', 6, { name: 'Warned Thing' });
export const defaultStore = () => ({
	listTrending: {
		'': {
			apps: [storeItem(chess, maker, 9), storeStub(warned, maker, 20, ['!warn'])],
			cursor: '2'
		},
		2: { apps: [storeItem(notes, maker, 0)] }
	},
	listPopular: {
		'': {
			apps: [
				storeItem(pong, maker, 1200),
				storeItem(theirs, other, 40),
				storeStub(hidden, maker, 30, ['porn']),
				storeStub(warned, maker, 20, ['!warn'])
			],
			cursor: 'two'
		},
		two: { apps: [storeItem(chess, maker, 9)] }
	},
	listNew: { '': { apps: [storeItem(notes, maker, 0), storeItem(pong, maker, 1200)] } }
});

export async function open({
	mobile = false,
	scheme = 'dark',
	signedIn = true,
	viewport,
	/** The account's install records. */
	installs = [],
	/** Mini-app records on the makers' server. */
	records = [pong, chess, notes, theirs],
	/** Changes to the accounts, by DID: labels, viewer state. */
	profiles = {},
	/** Whether the feed has the post that carries a mini-app. */
	tilePosts = true,
	/** apps.atmo.tools' lists, by method name's end (`listTrending`, `listPopular`, `listNew`): `{ apps, cursor }` by cursor. */
	store = defaultStore()
} = {}) {
	const browser = await chromium.launch();
	const page = await browser.newPage({
		viewport: viewport ?? (mobile ? { width: 390, height: 844 } : { width: 1200, height: 900 }),
		hasTouch: mobile,
		colorScheme: scheme,
		serviceWorkers: 'block'
	});
	const errors = [];
	page.on('pageerror', (error) => errors.push(String(error)));
	const state = {
		installs: [...installs],
		records: [...records],
		profiles,
		/** Records created and deleted, as the account's server was asked. */
		writes: [],
		deletes: [],
		/** How often the installs were listed. */
		listings: 0,
		failWrite: false,
		failDelete: false,
		writeGate: null,
		/** Accounts whose profile cannot be read, and a gate their answers wait at. */
		failProfiles: [],
		profileGate: null,
		/** The accounts asked for, one entry a request: by `getProfile`, and by `getProfiles`. */
		profileReads: [],
		profileBatches: [],
		/** Requests to the image CDN, the makers' server and the loading server. */
		pictures: [],
		pds: [],
		loader: [],
		/** What apps.atmo.tools was asked, and whether it answers. */
		store: { ...store },
		storeAsked: [],
		storeDown: false
	};
	const json = (route, body, status = 200) =>
		route.fulfill({
			status,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*' },
			body: JSON.stringify(body)
		});
	const people = () =>
		[me, author, maker, other].map((person) => ({
			...person,
			...state.profiles[person.did]
		}));
	const find = (actor) => people().find((p) => p.did === actor || p.handle === actor);
	// Nothing else is reached. (Registered first: later routes are asked first.)
	await page.route(/^https:\/\//, (route) => route.fulfill({ status: 404, body: '' }));
	await page.route(/^https:\/\/plc\.directory\//, (route) => {
		const did = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
		return json(route, {
			id: did,
			service: [
				{
					id: '#atproto_pds',
					type: 'AtprotoPersonalDataServer',
					serviceEndpoint: 'https://tiles.pds.example'
				}
			]
		});
	});
	await page.route(/^https:\/\/tiles\.pds\.example\//, (route) => {
		const url = new URL(route.request().url());
		state.pds.push(url.pathname.split('/').at(-1) + url.search);
		const repo = url.searchParams.get('repo');
		const mine = state.records.filter((record) => record.uri.startsWith(`at://${repo}/`));
		if (url.pathname.endsWith('describeRepo'))
			return json(route, { did: repo, collections: mine.length ? ['ing.dasl.masl'] : [] });
		if (url.pathname.endsWith('listRecords')) return json(route, { records: mine });
		if (url.pathname.endsWith('getRecord')) {
			const found = mine.find((record) => record.uri.endsWith(`/${url.searchParams.get('rkey')}`));
			return found ? json(route, found) : json(route, { error: 'RecordNotFound' }, 400);
		}
		return json(route, {}, 404);
	});
	await page.route(/^https:\/\/cdn\.bsky\.app\/img\//, (route) => {
		const url = route.request().url();
		state.pictures.push(url);
		return route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: picture((url.length * 37) % 360)
		});
	});
	await page.route(/^https:\/\/apps\.atmo\.tools\//, (route) => {
		const url = new URL(route.request().url());
		state.storeAsked.push({
			path: url.pathname + url.search,
			cookie: route.request().headers().cookie ?? null,
			method: route.request().method()
		});
		if (state.storeDown) return json(route, { error: 'RateLimitExceeded' }, 429);
		const list = state.store[url.pathname.split('.').at(-1)];
		const page = list?.[url.searchParams.get('cursor') ?? ''];
		return page ? json(route, page) : json(route, { error: 'InvalidRequest' }, 400);
	});
	await page.route(/webtil\.es/, (route) => {
		state.loader.push(route.request().url());
		return route.abort();
	});
	await page.route(/https:\/\/(public\.api\.bsky\.app|fixture\.invalid)\/xrpc\//, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const nsid = url.pathname.split('/').at(-1);
		if (
			[
				'app.bsky.feed.getFeed',
				'app.bsky.feed.getTimeline',
				'app.bsky.feed.getAuthorFeed'
			].includes(nsid)
		)
			return json(route, {
				feed: posts.filter((post) => tilePosts || post !== tilePost).map((post) => ({ post }))
			});
		if (nsid === 'app.bsky.actor.getProfile') {
			state.profileReads.push(url.searchParams.get('actor'));
			const found = find(url.searchParams.get('actor'));
			if (found && found.did !== me.did && state.profileGate) await state.profileGate.promise;
			if (found && state.failProfiles.includes(found.did))
				return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
			return found ? json(route, found) : json(route, { error: 'InvalidRequest' }, 400);
		}
		if (nsid === 'app.bsky.actor.getProfiles') {
			const actors = url.searchParams.getAll('actors');
			state.profileBatches.push(actors);
			if (state.profileGate && actors.some((actor) => actor !== me.did))
				await state.profileGate.promise;
			// One that cannot be read is left out, as the app view leaves out what it cannot show.
			return json(route, {
				profiles: actors.flatMap((actor) => {
					const found = find(actor);
					return found && !state.failProfiles.includes(found.did) ? [found] : [];
				})
			});
		}
		if (nsid === 'com.atproto.identity.resolveHandle') {
			const found = find(url.searchParams.get('handle'));
			return found ? json(route, { did: found.did }) : json(route, { error: 'NotFound' }, 400);
		}
		if (nsid === 'app.bsky.actor.getPreferences') return json(route, { preferences: [] });
		if (nsid === 'app.bsky.labeler.getServices') return json(route, { views: [] });
		if (nsid === 'app.bsky.feed.getFeedGenerators') return json(route, { feeds: [] });
		if (nsid === 'app.bsky.feed.getActorLikes') return json(route, { feed: [] });
		if (nsid === 'app.bsky.feed.getPosts')
			return json(route, {
				posts: [savedPost].filter((p) => url.searchParams.getAll('uris').includes(p.uri))
			});
		if (nsid === 'app.bsky.bookmark.getBookmarks')
			return json(route, {
				bookmarks: [
					{
						subject: { uri: savedPost.uri, cid: savedPost.cid },
						createdAt: date,
						item: savedPost
					}
				]
			});
		if (nsid === 'app.bsky.notification.listNotifications')
			return json(route, { notifications: [] });
		if (nsid === 'app.bsky.notification.getUnreadCount') return json(route, { count: 0 });
		if (nsid === 'chat.bsky.convo.getUnreadCounts') return json(route, { unreadAcceptedConvos: 0 });
		if (nsid === 'chat.bsky.convo.listConvos') return json(route, { convos: [] });
		if (nsid === 'chat.bsky.convo.getLog') return json(route, { logs: [], cursor: '1' });
		if (nsid === 'com.atproto.repo.listRecords') {
			if (url.searchParams.get('collection') !== 'ing.dasl.install')
				return json(route, { records: [] });
			state.listings++;
			return json(route, { records: state.installs });
		}
		if (nsid === 'com.atproto.repo.createRecord') {
			const input = request.postDataJSON();
			state.writes.push(input);
			if (state.writeGate) await state.writeGate.promise;
			if (state.failWrite)
				return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
			const uri = `at://${me.did}/${input.collection}/${input.rkey ?? `3new${state.writes.length}`}`;
			if (input.collection === 'ing.dasl.install')
				state.installs.unshift({ uri, cid: recordCid(9001), value: input.record });
			return json(route, { uri, cid: recordCid(9001) });
		}
		if (nsid === 'com.atproto.repo.deleteRecord') {
			const input = request.postDataJSON();
			state.deletes.push(input);
			if (state.failDelete)
				return json(route, { error: 'InternalServerError', message: 'Temporary failure' }, 500);
			state.installs = state.installs.filter(
				(record) => record.uri !== `at://${input.repo}/${input.collection}/${input.rkey}`
			);
			return json(route, {});
		}
		return json(route, { error: 'NotImplemented', message: nsid }, 400);
	});
	try {
		await page.goto(`${base}${signedIn ? '/settings' : '/'}`);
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
			if (mobile) {
				await page.getByRole('button', { name: 'Menu' }).first().tap();
				await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Home' }).tap();
			} else await page.getByRole('link', { name: 'Home', exact: true }).click();
		}
		await page.locator('[data-home-view] article').first().waitFor();
		return { browser, page, state, errors };
	} catch (error) {
		console.log('Fixture setup failed:', await page.locator('body').innerText(), errors);
		await browser.close();
		throw error;
	}
}

/** Follows an in-app link the page does not show, as an old link or a bookmark would. */
export async function visit(page, path) {
	await page.evaluate((path) => {
		const link = document.createElement('a');
		link.href = path;
		link.textContent = 'go';
		link.style.cssText = 'position:fixed;top:0;left:0;z-index:999';
		document.body.append(link);
		link.click();
		link.remove();
	}, path);
}
