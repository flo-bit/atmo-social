import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';
import { storeEntry } from './entry.js';
import {
	STORE_DOWN,
	STORE_PAGE,
	forgetStore,
	storeApp,
	storePage,
	type StoreApp
} from './store.js';
import { Pager } from '#lib/state/pager.svelte.js';

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const other = 'did:plc:kwgllf365cwmxbnxitx4pjdj';
const cid = 'bafyreiethszxf7fkrwuozaw24qdek3t27qr7l4up2q43n3lehyqkypk4za';
const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const cdn = (path: string) => `https://cdn.bsky.app/img/${path}`;

const item = (rkey: string, extra: Record<string, unknown> = {}) => ({
	uri: `at://${did}/ing.dasl.masl/${rkey}`,
	cid,
	name: `App ${rkey}`,
	description: 'A mini-app',
	categories: ['games'],
	icon: cdn(`avatar_thumbnail/plain/${did}/icon@webp`),
	screenshot: cdn(`feed_thumbnail/plain/${did}/shot@webp`),
	author: { did, handle: 'tiles.test', displayName: 'Store Name', avatar: cdn('avatar/x') },
	installs: 16,
	createdAt: '2026-12-01T23:21:01.640Z',
	url: `https://apps.atmo.tools/app/${did}/${rkey}`,
	...extra
});
const stub = (rkey: string, labels = ['porn']) => ({
	uri: `at://${did}/ing.dasl.masl/${rkey}`,
	cid,
	author: { did, handle: 'tiles.test' },
	installs: 3,
	createdAt: '2026-12-01T23:21:01.640Z',
	url: `https://apps.atmo.tools/app/${did}/${rkey}`,
	labels,
	covered: true
});

const answer = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});

afterEach(() => forgetStore());

describe('storeApp', () => {
	it('reads a listed mini-app', () => {
		const app = storeApp(item('pong'));
		expect(app).toEqual({
			pointer: { uri: `at://${did}/ing.dasl.masl/pong`, did, rkey: 'pong', cid },
			installs: 16,
			createdAt: '2026-12-01T23:21:01.640Z',
			covered: false,
			name: 'App pong',
			description: 'A mini-app',
			icon: cdn(`avatar_thumbnail/plain/${did}/icon@webp`),
			screenshot: cdn(`feed_thumbnail/plain/${did}/shot@webp`)
		});
	});

	it('leaves out what does not name its mini-app by its author’s DID', () => {
		expect(storeApp(item('x', { uri: 'at://tiles.test/ing.dasl.masl/x' }))).toBeNull();
		expect(storeApp(item('x', { uri: `at://${did}/app.bsky.feed.post/x` }))).toBeNull();
		expect(storeApp(item('x', { author: { did: other, handle: 'other.test' } }))).toBeNull();
		expect(storeApp(item('x', { author: undefined }))).toBeNull();
		expect(storeApp(null)).toBeNull();
		expect(storeApp('at://x')).toBeNull();
	});

	it('keeps pictures from the image CDN only', () => {
		const app = storeApp(
			item('x', { icon: 'https://evil.example/icon.png', screenshot: 'javascript:alert(1)' })
		);
		expect(app).toMatchObject({ covered: false, icon: undefined, screenshot: undefined });
	});

	it('covers a stub, and anything with labels, with nothing of its own', () => {
		const covered = storeApp(stub('a'));
		expect(covered).toEqual({
			pointer: expect.objectContaining({ rkey: 'a' }),
			installs: 3,
			createdAt: '2026-12-01T23:21:01.640Z',
			covered: true,
			labels: ['porn']
		});
		// Labels on a full item, as `getApp` sends: still covered, and its name is dropped.
		const labelled = storeApp(item('b', { labels: ['!warn'] }));
		expect(labelled).toMatchObject({ covered: true, labels: ['!warn'] });
		expect(labelled).not.toHaveProperty('name');
		expect(labelled).not.toHaveProperty('icon');
	});

	it('keeps at most 20 labels, each a short string, and stays covered when none is left', () => {
		const many = storeApp(
			stub('m', [...Array.from({ length: 30 }, (_, index) => `l${index}`)])
		) as StoreApp & { covered: true };
		expect(many.labels).toHaveLength(20);
		const odd = storeApp({ ...stub('o'), covered: undefined, labels: [7, '', 'x'.repeat(129)] });
		expect(odd).toMatchObject({ covered: true, labels: [] });
		expect(odd).not.toHaveProperty('name');
	});

	it('refuses pictures with credentials in their address', () => {
		expect(storeApp(item('x', { icon: 'https://user:pass@cdn.bsky.app/img/x' }))).toMatchObject({
			icon: undefined
		});
	});

	it('takes a count only when it is one', () => {
		expect(storeApp(item('x', { installs: -4 }))?.installs).toBe(0);
		expect(storeApp(item('x', { installs: '9' }))?.installs).toBe(0);
		expect(storeApp(item('x', { installs: 1.5 }))?.installs).toBe(0);
	});
});

describe('storePage', () => {
	it('asks the store from the browser, without cookies, and keeps the answer', async () => {
		const fetcher = vi.fn(async () => answer({ apps: [item('a'), stub('b')], cursor: 'c2' }));
		const page = await storePage('popular', undefined, fetcher);
		expect(page.items.map((app) => app.pointer.rkey)).toEqual(['a', 'b']);
		expect(page.cursor).toBe('c2');
		const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe(
			`https://apps.atmo.tools/xrpc/tools.atmo.apps.listPopular?limit=${STORE_PAGE}`
		);
		expect(init.credentials).toBe('omit');
		// Kept for the session.
		await storePage('popular', undefined, fetcher);
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('asks for the next page with the cursor, and for New by its own method', async () => {
		const fetcher = vi.fn(async () => answer({ apps: [item('a')] }));
		const page = await storePage('new', 'abc=', fetcher);
		expect((fetcher.mock.calls[0] as unknown[])[0]).toBe(
			`https://apps.atmo.tools/xrpc/tools.atmo.apps.listNew?limit=${STORE_PAGE}&cursor=abc%3D`
		);
		expect(page.cursor).toBeUndefined();
	});

	it('asks Trending by its own method, with its rank cursor, and takes an empty answer', async () => {
		const fetcher = vi.fn(async (url: string) =>
			url.includes('cursor')
				? answer({ apps: [] })
				: answer({ apps: [item('t'), stub('u')], cursor: '24' })
		);
		const first = await storePage('trending', undefined, fetcher as typeof fetch);
		expect(first.items.map((app) => app.pointer.rkey)).toEqual(['t', 'u']);
		expect(first.items[1].covered).toBe(true);
		expect(first.cursor).toBe('24');
		const next = await storePage('trending', first.cursor, fetcher as typeof fetch);
		expect(fetcher.mock.calls.map((call) => call[0])).toEqual([
			`https://apps.atmo.tools/xrpc/tools.atmo.apps.listTrending?limit=${STORE_PAGE}`,
			`https://apps.atmo.tools/xrpc/tools.atmo.apps.listTrending?limit=${STORE_PAGE}&cursor=24`
		]);
		expect(next).toEqual({ items: [], cursor: undefined });
	});

	it('ends a list that gives nothing, whatever cursor it sends', async () => {
		const fetcher = vi.fn(async () => answer({ apps: [], cursor: 'again' }));
		expect((await storePage('new', 'x', fetcher)).cursor).toBeUndefined();
	});

	it('takes no more than a page, and a cursor only if it is one', async () => {
		const apps = Array.from({ length: 500 }, (_, index) => item(`r${index}`));
		const big = await storePage('popular', undefined, async () => answer({ apps, cursor: 'n' }));
		expect(big.items).toHaveLength(STORE_PAGE);
		expect(big.cursor).toBe('n');
		const long = await storePage('new', undefined, async () =>
			answer({ apps: [item('a')], cursor: 'c'.repeat(513) })
		);
		expect(long.cursor).toBeUndefined();
		// A cursor that leads back to the same page ends the list.
		const same = await storePage('new', 'again', async () =>
			answer({ apps: [item('a')], cursor: 'again' })
		);
		expect(same.cursor).toBeUndefined();
	});

	it('ends a list at a page with nothing that can be listed, so nothing asks on and on', async () => {
		const fetcher = vi.fn(async () =>
			answer({ apps: [item('x', { uri: 'at://tiles.test/ing.dasl.masl/x' })], cursor: 'next' })
		);
		const list = new Pager<StoreApp>((cursor) =>
			storePage('popular', cursor, fetcher as typeof fetch)
		);
		await list.more();
		expect(list.items).toEqual([]);
		expect(list.done).toBe(true);
		await list.more();
		expect(fetcher).toHaveBeenCalledTimes(1);
	});

	it('says the store is not answering, and asks again next time', async () => {
		for (const failing of [
			async () => answer({ error: 'RateLimitExceeded' }, 429),
			async () => answer({ error: 'InternalServerError' }, 500),
			async () => answer({ nope: true }),
			async () => {
				throw new TypeError('Failed to fetch');
			}
		]) {
			const fetcher = vi.fn(failing);
			await expect(storePage('popular', undefined, fetcher)).rejects.toThrow(STORE_DOWN);
			await expect(storePage('popular', undefined, fetcher)).rejects.toThrow(STORE_DOWN);
			expect(fetcher).toHaveBeenCalledTimes(2);
		}
	});

	it('pages through a list, one page a press, without repeating an item', async () => {
		const pages: Record<string, unknown> = {
			first: { apps: [item('a'), item('b')], cursor: 'two' },
			two: { apps: [item('b'), item('c')], cursor: 'three' },
			three: { apps: [item('d')] }
		};
		const fetcher = vi.fn(async (url: string) =>
			answer(pages[new URL(url).searchParams.get('cursor') ?? 'first'])
		);
		const list = new Pager<StoreApp>(
			(cursor) => storePage('popular', cursor, fetcher as typeof fetch),
			(app) => app.pointer.uri
		);
		await list.more();
		await list.more();
		expect(list.done).toBe(false);
		await list.more();
		expect(list.items.map((app) => app.pointer.rkey)).toEqual(['a', 'b', 'c', 'd']);
		expect(list.done).toBe(true);
		expect(fetcher).toHaveBeenCalledTimes(3);
	});
});

describe('storeEntry', () => {
	const viewer = 'did:plc:viewerviewerviewerviewer';
	const options = (raw: unknown[] = [], viewerDid: string | null = viewer) => ({
		viewerDid: (viewerDid ?? undefined) as any,
		prefs: parsePrefs(raw as any).moderation
	});
	const signedIn = options();
	const signedOut = options([], null);
	const adult = { $type: 'app.bsky.actor.defs#adultContentPref', enabled: true };
	const author = (extra: Record<string, unknown> = {}) =>
		({
			$type: 'app.bsky.actor.defs#profileViewDetailed',
			did,
			handle: 'tiles.test',
			displayName: 'Tiles',
			labels: [],
			...extra
		}) as any;
	const label = (val: string) => ({ src: LABELER, uri: did, val, cts: '2026-01-01T00:00:00Z' });
	const app = storeApp(item('pong'))!;
	const covered = storeApp(stub('nsfw'))!;

	it('shows nothing before the author and the reader’s label settings are in', () => {
		expect(storeEntry(app, { ready: true, options: signedIn })).toEqual({ kind: 'pending' });
		expect(storeEntry(app, { author: author(), ready: false, options: signedIn })).toEqual({
			kind: 'pending'
		});
		// Another account's answer is not this one's.
		expect(
			storeEntry(app, { author: author({ did: other }), ready: true, options: signedIn })
		).toEqual({ kind: 'pending' });
	});

	it('shows a mini-app whose author nothing stands against, named as the app view names them', () => {
		for (const who of [signedIn, signedOut])
			expect(storeEntry(app, { author: author(), ready: true, options: who })).toEqual({
				kind: 'shown',
				name: 'App pong',
				icon: app.covered ? undefined : app.icon,
				screenshot: app.covered ? undefined : app.screenshot,
				author: 'Tiles',
				handle: 'tiles.test'
			});
	});

	it('keeps it covered when the author could not be looked up', () => {
		expect(storeEntry(app, { failed: true, ready: true, options: signedIn })).toEqual({
			kind: 'covered',
			reason: 'The author’s account is unavailable.'
		});
	});

	it('leaves out a blocked, blocking, muted or hidden author’s mini-app', () => {
		for (const viewerState of [
			{ blocking: 'at://x/app.bsky.graph.block/1' },
			{ blockedBy: true },
			{ muted: true }
		])
			expect(
				storeEntry(app, {
					author: author({ viewer: viewerState }),
					ready: true,
					options: signedIn
				})
			).toEqual({ kind: 'hidden' });
		expect(
			storeEntry(app, {
				author: author({ labels: [label('!hide')] }),
				ready: true,
				options: signedOut
			})
		).toEqual({ kind: 'hidden' });
	});

	it('covers the mini-app of an author under a warning', () => {
		expect(
			storeEntry(app, {
				author: author({ labels: [label('!warn')] }),
				ready: true,
				options: signedIn
			})
		).toEqual({ kind: 'covered', reason: 'Content warning' });
	});

	it('names an author without a handle by their DID', () => {
		const entry = storeEntry(app, {
			author: author({ handle: 'handle.invalid', displayName: '' }),
			ready: true,
			options: signedIn
		});
		expect(entry).toMatchObject({ kind: 'shown', author: `@${did}`, handle: did });
	});

	it('keeps a stub covered, and leaves it out where the reader hides its labels', () => {
		// Adult content off (and signed out): left out before the author is even known.
		expect(storeEntry(covered, { ready: true, options: signedIn })).toEqual({ kind: 'hidden' });
		expect(storeEntry(covered, { ready: true, options: signedOut })).toEqual({ kind: 'hidden' });
		// Explicit adult content stays out even with adult content on, as the app's default.
		const on = options([adult]);
		expect(storeEntry(covered, { author: author(), ready: true, options: on })).toEqual({
			kind: 'hidden'
		});
		// A label that warns: covered, and never uncovered, whatever the author's account says.
		const suggestive = storeApp(stub('suggestive', ['sexual']))!;
		expect(storeEntry(suggestive, { author: author(), ready: true, options: on })).toEqual({
			kind: 'covered',
			reason: 'Sexually suggestive'
		});
		const warned = storeApp(stub('warned', ['!warn']))!;
		expect(storeEntry(warned, { author: author(), ready: true, options: signedIn })).toEqual({
			kind: 'covered',
			reason: 'Content warning'
		});
		// A failed lookup keeps it covered, with nothing more of it.
		expect(storeEntry(warned, { failed: true, ready: true, options: signedIn })).toEqual({
			kind: 'covered',
			reason: 'The author’s account is unavailable.'
		});
		// Still waits for the author, and a hidden author leaves it out all the same.
		expect(storeEntry(warned, { ready: true, options: signedIn })).toEqual({ kind: 'pending' });
		expect(
			storeEntry(warned, {
				author: author({ viewer: { muted: true } }),
				ready: true,
				options: signedIn
			})
		).toEqual({ kind: 'hidden' });
		// A label the reader set to show still does not uncover it: the store sent nothing.
		const shown = options([
			{
				$type: 'app.bsky.actor.defs#contentLabelPref',
				label: 'graphic-media',
				visibility: 'ignore',
				labelerDid: LABELER
			},
			adult
		]);
		const gore = storeApp(stub('gore', ['graphic-media']))!;
		expect(storeEntry(gore, { author: author(), ready: true, options: shown })).toEqual({
			kind: 'covered',
			reason: 'Content warning'
		});
	});
});
