import { describe, expect, it, vi } from 'vitest';
import type { TilePointer } from '@atmo-dev/kit/tiles-data';
import {
	ownSavedTab,
	savedSearch,
	savedSearchIn,
	setSavedSearch,
	withSavedSearch
} from '#lib/state/saved.svelte.js';
import { profileTabs } from '#lib/state/view-tabs.svelte.js';
import {
	RETRY_AFTER,
	RETRY_AT_MOST,
	TileInstalls,
	type InstallsBackend
} from './installs.svelte.js';
import {
	installRecord,
	installedTiles,
	listInstalls,
	MAX_INSTALLS,
	parseTileInstall,
	type TileInstall
} from './installs.js';
import { tileHref, tileIconUrl, tileInfo, tileScreenshotUrl } from './record.js';

const me = 'did:plc:me';
const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const cid = 'bafyreiethszxf7fkrwuozaw24qdek3t27qr7l4up2q43n3lehyqkypk4za';
const newer = 'bafyreicm2beeameqw6kxk23k2ycbcnxl5nquiomhldr6b6l4sn4n5tmwsi';
const tileUri = (rkey: string, repo = did) => `at://${repo}/ing.dasl.masl/${rkey}`;
const pointer = (rkey: string): TilePointer => ({ uri: tileUri(rkey), did, rkey });
const record = (rkey: string, tile: string, createdAt = '2026-12-01T10:00:00.000Z') => ({
	uri: `at://${me}/ing.dasl.install/${rkey}`,
	value: { $type: 'ing.dasl.install', subject: { uri: tile, cid }, createdAt }
});
const deferred = <T>() => {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)));
	return { promise, resolve, reject };
};

describe('parseTileInstall', () => {
	it('reads an install record as mu writes it', () => {
		// A record from a real repository, written by mu.
		const install = parseTileInstall('at://did:plc:me/ing.dasl.install/3n3otduwela2m', {
			$type: 'ing.dasl.install',
			subject: {
				cid: 'bafyreie6xjxrzsiyl2sdhpd6u4eobjrnxzf3jrplgdli3lca4pz5mnzn2e',
				uri: 'at://did:plc:257wekqxg4hyapkq6k47igmp/ing.dasl.masl/3n3nbvmmxj22k'
			},
			createdAt: '2026-12-02T13:07:36.502Z'
		});
		expect(install).toEqual({
			rkey: '3n3otduwela2m',
			tile: {
				uri: 'at://did:plc:257wekqxg4hyapkq6k47igmp/ing.dasl.masl/3n3nbvmmxj22k',
				cid: 'bafyreie6xjxrzsiyl2sdhpd6u4eobjrnxzf3jrplgdli3lca4pz5mnzn2e'
			},
			createdAt: '2026-12-02T13:07:36.502Z'
		});
	});

	it('ignores whatever does not point at a tile by DID', () => {
		const at = `at://${me}/ing.dasl.install/3aaa`;
		const subject = (uri: unknown) => ({ subject: { uri, cid }, createdAt: 'x' });
		for (const value of [
			null,
			'text',
			{},
			{ subject: 'at://x' },
			// A handle can change hands.
			subject('at://robin.berjon.com/ing.dasl.masl/pong'),
			subject(`at://${did}/app.bsky.feed.post/pong`),
			subject(`at://${did}/ing.dasl.masl/pong?x=1`),
			subject(`https://example.com/${did}/ing.dasl.masl/pong`),
			subject(42)
		])
			expect(parseTileInstall(at, value), JSON.stringify(value)).toBeUndefined();
		// And a record that has no key of its own.
		expect(parseTileInstall('not a uri', subject(tileUri('pong')))).toBeUndefined();
	});

	it('keeps an install without a CID or a date, which others may have written', () => {
		expect(
			parseTileInstall(`at://${me}/ing.dasl.install/3aaa`, { subject: { uri: tileUri('pong') } })
		).toEqual({ rkey: '3aaa', tile: { uri: tileUri('pong') }, createdAt: '' });
	});
});

describe('installedTiles', () => {
	const install = (rkey: string, tile: string, createdAt: string): TileInstall => ({
		rkey,
		tile: { uri: tileUri(tile) },
		createdAt
	});
	it('lists each tile once, the latest installed first', () => {
		const list = [
			install('a', 'pong', '2026-12-01T10:00:00.000Z'),
			install('b', 'chess', '2026-12-03T10:00:00.000Z'),
			// A second device installed the same tile later.
			install('c', 'pong', '2026-12-02T10:00:00.000Z'),
			install('d', 'notes', '')
		];
		expect(installedTiles(list).map((each) => each.rkey)).toEqual(['b', 'c', 'd']);
		// The list given is left as it was.
		expect(list.map((each) => each.rkey)).toEqual(['a', 'b', 'c', 'd']);
	});
});

describe('listInstalls', () => {
	it('reads page after page, and leaves out what is not an install', async () => {
		const asked: (string | undefined)[] = [];
		const installs = await listInstalls(async (cursor) => {
			asked.push(cursor);
			return cursor
				? { records: [record('b', tileUri('chess'))] }
				: {
						records: [record('a', tileUri('pong')), { uri: 'at://x/y/z', value: {} }],
						cursor: 'next'
					};
		});
		expect(asked).toEqual([undefined, 'next']);
		expect(installs.map((each) => each.rkey)).toEqual(['a', 'b']);
	});

	it('stops at an empty page and at the most it reads', async () => {
		let pages = 0;
		await listInstalls(async () => (pages++, { records: [], cursor: 'again' }));
		expect(pages).toBe(1);
		pages = 0;
		const many = await listInstalls(async () => ({
			records: Array.from({ length: 100 }, (_, index) =>
				record(`r${pages}x${index}`, tileUri(`t${pages}x${index}`))
			),
			cursor: String(pages++)
		}));
		expect(pages).toBe(MAX_INSTALLS / 100);
		expect(many).toHaveLength(MAX_INSTALLS);
	});
});

/** A pretend account server, and what was asked of it. */
function world(start: ReturnType<typeof record>[] = []) {
	const state = {
		account: me as string | null,
		records: [...start],
		created: [] as { repo: string; record: Record<string, unknown>; rkey?: string }[],
		removed: [] as { repo: string; rkey: string }[],
		notices: [] as { text: string; action?: { label: string; run: () => void } }[],
		listings: 0,
		current: newer as string | null,
		failList: false,
		gate: undefined as Promise<void> | undefined,
		fail: false
	};
	const backend: InstallsBackend = {
		account: () => state.account,
		list: async () => {
			state.listings++;
			if (state.failList) throw new Error('down');
			return { records: state.records };
		},
		create: async (repo, record, rkey) => {
			state.created.push({ repo, record, rkey });
			await state.gate;
			if (state.fail) throw new Error('refused');
			const uri = `at://${repo}/ing.dasl.install/${rkey ?? `3new${state.created.length}`}`;
			state.records.unshift({ uri, value: record as never });
			return { uri };
		},
		remove: async (repo, rkey) => {
			state.removed.push({ repo, rkey });
			await state.gate;
			if (state.fail) throw new Error('refused');
			state.records = state.records.filter((each) => !each.uri.endsWith(`/${rkey}`));
		},
		current: async () => state.current,
		notify: (text, action) => state.notices.push({ text, action })
	};
	return { state, installs: new TileInstalls(backend) };
}

describe('TileInstalls', () => {
	it('is read once, when first asked, for every button and the library', async () => {
		const { state, installs } = world([record('3aaa', tileUri('pong'))]);
		expect(state.listings).toBe(0);
		expect(installs.installed(tileUri('pong'))).toBeUndefined();
		await Promise.all([installs.load(), installs.load(), installs.load()]);
		await installs.load();
		expect(state.listings).toBe(1);
		expect(installs.installed(tileUri('pong'))).toBe(true);
		expect(installs.installed(tileUri('chess'))).toBe(false);
	});

	it('writes exactly the record mu writes, with the tile’s CID as it stands now', async () => {
		const { state, installs } = world();
		vi.useFakeTimers({ now: new Date('2026-12-03T09:30:00.000Z') });
		try {
			// The post pointed at an older version of the record; what is installed is today's.
			expect(await installs.install({ ...pointer('pong'), cid })).toBe(true);
		} finally {
			vi.useRealTimers();
		}
		expect(state.created).toEqual([
			{
				repo: me,
				rkey: undefined,
				record: {
					$type: 'ing.dasl.install',
					subject: { uri: tileUri('pong'), cid: newer },
					createdAt: '2026-12-03T09:30:00.000Z'
				}
			}
		]);
		expect(installs.tiles).toEqual([
			{
				rkey: '3new1',
				tile: { uri: tileUri('pong'), cid: newer },
				createdAt: '2026-12-03T09:30:00.000Z'
			}
		]);
		expect(state.notices.map((each) => each.text)).toEqual(['Installed']);
	});

	it('shows the install at once, and one record for a double press', async () => {
		const { state, installs } = world();
		await installs.load();
		const gate = deferred<void>();
		state.gate = gate.promise;
		const first = installs.install(pointer('pong'));
		const second = installs.install(pointer('pong'));
		await vi.waitFor(() => expect(installs.installed(tileUri('pong'))).toBe(true));
		// Pressed again while it is being written: neither a second record nor an uninstall.
		expect(await second).toBe(false);
		expect(await installs.uninstall(tileUri('pong'))).toBe(false);
		gate.resolve();
		expect(await first).toBe(true);
		expect(state.created).toHaveLength(1);
		expect(state.removed).toEqual([]);
		// Already installed: nothing more is written.
		expect(await installs.install(pointer('pong'))).toBe(true);
		expect(state.created).toHaveLength(1);
	});

	it('takes a refused install back, and says so', async () => {
		const { state, installs } = world();
		await installs.load();
		const gate = deferred<void>();
		state.gate = gate.promise;
		state.fail = true;
		const installing = installs.install(pointer('pong'));
		await vi.waitFor(() => expect(installs.installed(tileUri('pong'))).toBe(true));
		gate.resolve();
		expect(await installing).toBe(false);
		expect(installs.installed(tileUri('pong'))).toBe(false);
		expect(state.notices.map((each) => each.text)).toEqual(['Could not install. Try again.']);
	});

	it('installs nothing that is not a tile any more', async () => {
		const { state, installs } = world();
		state.current = null;
		expect(await installs.install(pointer('gone'))).toBe(false);
		expect(state.created).toEqual([]);
		expect(installs.tiles).toEqual([]);
		expect(state.notices.map((each) => each.text)).toEqual(['This mini-app no longer exists.']);
	});

	it('installs nothing while the list cannot be read', async () => {
		const { state, installs } = world();
		state.failList = true;
		expect(await installs.install(pointer('pong'))).toBe(false);
		expect(installs.failed).toBe(true);
		expect(state.created).toEqual([]);
		// A press asks again at once.
		state.failList = false;
		expect(await installs.install(pointer('pong'))).toBe(true);
		expect(installs.failed).toBe(false);
	});

	it('leaves a list that could not be read alone for a while, however many buttons ask', async () => {
		vi.useFakeTimers({ now: 0 });
		try {
			const { state, installs } = world([record('3aaa', tileUri('pong'))]);
			state.failList = true;
			await installs.load();
			expect(installs.failed).toBe(true);
			// Every card that comes on screen asks; one reading failed, and no more are made.
			for (let button = 0; button < 30; button++) await installs.load();
			expect(state.listings).toBe(1);
			// After the pause, one reading shared by all of them; then twice the pause.
			vi.setSystemTime(RETRY_AFTER);
			await Promise.all([installs.load(), installs.load(), installs.load()]);
			expect(state.listings).toBe(2);
			vi.setSystemTime(RETRY_AFTER * 2.9);
			await installs.load();
			expect(state.listings).toBe(2);
			vi.setSystemTime(RETRY_AFTER * 3);
			await installs.load();
			expect(state.listings).toBe(3);
			// The pause grows no longer than its most.
			for (let failure = 0; failure < 12; failure++) await installs.reload();
			const failed = state.listings;
			vi.setSystemTime(Date.now() + RETRY_AT_MOST - 1);
			await installs.load();
			expect(state.listings).toBe(failed);
			vi.setSystemTime(Date.now() + 1);
			await installs.load();
			expect(state.listings).toBe(failed + 1);
			// The reader asking (the library, Try again, a pull down) does not wait.
			state.failList = false;
			await installs.reload();
			expect(installs.failed).toBe(false);
			expect(installs.installed(tileUri('pong'))).toBe(true);
			// And a failure for one account does not hold back the next.
			state.failList = true;
			await installs.reload();
			state.account = 'did:plc:other';
			state.failList = false;
			await installs.load();
			expect(installs.tiles).toHaveLength(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('undoes an uninstall only for the account it was made in', async () => {
		const { state, installs } = world([record('3aaa', tileUri('pong'))]);
		expect(await installs.uninstall(tileUri('pong'))).toBe(true);
		const undo = state.notices[0].action!.run;
		// Another account is signed in before Undo is pressed: nothing is written anywhere.
		state.account = 'did:plc:bob';
		state.records = [];
		await installs.load();
		undo();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(state.created).toEqual([]);
		expect(installs.tiles).toEqual([]);
		// Signed out: the same.
		state.account = null;
		undo();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(state.created).toEqual([]);
		// Back as the account it belongs to, it goes into that account's repository.
		state.account = me;
		undo();
		await vi.waitFor(() => expect(state.created).toHaveLength(1));
		expect(state.created[0]).toMatchObject({ repo: me, rkey: '3aaa' });
		// Called with another owner outright, it refuses.
		expect(await installs.restore(installs.tiles![0], 'did:plc:bob')).toBe(false);
	});

	it('uninstalls by deleting every record of the tile, and can put it back as it was', async () => {
		const { state, installs } = world([
			record('3aaa', tileUri('pong'), '2026-12-01T10:00:00.000Z'),
			record('3aab', tileUri('chess'), '2026-12-02T10:00:00.000Z'),
			// Written by a second device.
			record('3aac', tileUri('pong'), '2026-12-02T12:00:00.000Z')
		]);
		expect(await installs.uninstall(tileUri('pong'))).toBe(true);
		expect(state.removed).toEqual([
			{ repo: me, rkey: '3aaa' },
			{ repo: me, rkey: '3aac' }
		]);
		expect(installs.tiles?.map((each) => each.tile.uri)).toEqual([tileUri('chess')]);
		const [notice] = state.notices;
		expect(notice.text).toBe('Uninstalled');
		expect(notice.action?.label).toBe('Undo');

		// Undone: the latest of its records again, under its own key and date.
		notice.action!.run();
		await vi.waitFor(() => expect(state.created).toHaveLength(1));
		expect(state.created[0]).toEqual({
			repo: me,
			rkey: '3aac',
			record: {
				$type: 'ing.dasl.install',
				subject: { uri: tileUri('pong'), cid },
				createdAt: '2026-12-02T12:00:00.000Z'
			}
		});
		await vi.waitFor(() =>
			expect(installs.tiles?.map((each) => each.rkey)).toEqual(['3aac', '3aab'])
		);
	});

	it('keeps what a refused uninstall left on the server', async () => {
		const { state, installs } = world([record('3aaa', tileUri('pong'))]);
		await installs.load();
		state.fail = true;
		expect(await installs.uninstall(tileUri('pong'))).toBe(false);
		expect(installs.installed(tileUri('pong'))).toBe(true);
		expect(state.notices.map((each) => each.text)).toEqual(['Could not uninstall. Try again.']);
	});

	it('is another account’s list after a switch, and drops a late answer for the first', async () => {
		const { state, installs } = world([record('3aaa', tileUri('pong'))]);
		await installs.load();
		const gate = deferred<void>();
		state.gate = gate.promise;
		const installing = installs.install(pointer('chess'));
		await vi.waitFor(() => expect(installs.installed(tileUri('chess'))).toBe(true));
		state.account = 'did:plc:other';
		state.records = [];
		expect(installs.tiles).toBeUndefined();
		expect(installs.installed(tileUri('pong'))).toBeUndefined();
		await installs.load();
		gate.resolve();
		await installing;
		expect(installs.tiles).toEqual([]);
		expect(state.listings).toBe(2);
		// Signed out there is no list, and nothing is asked.
		state.account = null;
		await installs.load();
		expect(installs.tiles).toBeUndefined();
		expect(await installs.install(pointer('pong'))).toBe(false);
		expect(state.listings).toBe(2);
	});
});

describe('installRecord', () => {
	it('has the lexicon’s fields and no others', () => {
		expect(installRecord(pointer('pong'), cid, '2026-12-03T09:30:00.000Z')).toEqual({
			$type: 'ing.dasl.install',
			subject: { uri: tileUri('pong'), cid },
			createdAt: '2026-12-03T09:30:00.000Z'
		});
	});
});

describe('tileInfo', () => {
	const blob = (index: number, mimeType: string) => ({
		src: { ref: { $link: `bafkrei${'abcdefgh'[index]}${'a'.repeat(51)}` }, mimeType }
	});
	const link = (index: number) => `bafkrei${'abcdefgh'[index]}${'a'.repeat(51)}`;
	const value = (tile: Record<string, unknown>) => ({
		cid,
		value: { $type: 'ing.dasl.masl', tile: { resources: { '/': blob(0, 'text/html') }, ...tile } }
	});

	it('takes the short name for under an icon, and the biggest icon that is not a mask', () => {
		const info = tileInfo(
			value({
				name: ' Mini-apps arrive\n on mu! ',
				short_name: 'Mini-apps on mu',
				description: 'We’re taking the social internet to the next level.',
				icons: [
					{ src: '/mask.png', sizes: '1024x1024', purpose: 'monochrome' },
					{ src: '/small.png', sizes: '64x64' },
					{ src: '/icon.svg', sizes: 'any' },
					{ src: 'big.png', sizes: '192x192 512x512' }
				],
				screenshots: [{ src: '/missing.png' }, { src: './banner.png', sizes: '1600x900' }],
				resources: {
					'/': blob(0, 'text/html'),
					'/mask.png': blob(1, 'image/png'),
					'/small.png': blob(2, 'image/png'),
					'/icon.svg': blob(3, 'image/svg+xml'),
					'/big.png': blob(4, 'image/png'),
					'/banner.png': blob(5, 'image/jpeg')
				}
			})
		);
		expect(info).toEqual({
			cid,
			name: 'Mini-apps arrive on mu!',
			short: 'Mini-apps on mu',
			description: 'We’re taking the social internet to the next level.',
			icon: link(4),
			screenshot: link(5)
		});
		// Shown through the image CDN, never from the author's server.
		expect(tileIconUrl(did, info!.icon!)).toBe(
			`https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/${link(4)}@png`
		);
		expect(tileScreenshotUrl(did, info!.screenshot!)).toBe(
			`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${link(5)}@jpeg`
		);
	});

	it('falls back to a mask, and to no picture at all', () => {
		const masked = tileInfo(
			value({
				icons: [{ src: '/mask.png', purpose: 'monochrome' }],
				resources: { '/': blob(0, 'text/html'), '/mask.png': blob(1, 'image/png') }
			})
		);
		expect(masked).toMatchObject({ name: 'Mini-app', icon: link(1) });
		expect(masked?.screenshot).toBeUndefined();
		const bare = tileInfo(value({ name: 'Bare', icons: 'no', screenshots: [null, 3] }));
		expect(bare).toEqual({ cid, name: 'Bare' });
	});

	it('is nothing for what Play would refuse', () => {
		const fine = value({ name: 'Fine' });
		expect(tileInfo(fine)?.name).toBe('Fine');
		expect(tileInfo({ ...fine, cid: undefined })).toBeNull();
		expect(tileInfo({ cid, value: { ...fine.value, $type: 'app.bsky.feed.post' } })).toBeNull();
		expect(tileInfo({ cid, value: { $type: 'ing.dasl.masl' } })).toBeNull();
		expect(
			tileInfo({ cid, value: { $type: 'ing.dasl.masl', tile: { name: 'x', resources: {} } } })
		).toBeNull();
	});
});

describe('tileHref', () => {
	it('is the author’s profile path, by handle when there is a good one', () => {
		expect(tileHref(pointer('pong'), 'tiles.test')).toBe('/profile/tiles.test/app/pong');
		expect(tileHref(pointer('pong'), 'handle.invalid')).toBe(
			`/profile/${encodeURIComponent(did)}/app/pong`
		);
		expect(tileHref(pointer('pong'))).toBe(`/profile/${encodeURIComponent(did)}/app/pong`);
	});
});

describe('the Saved tab of the reader’s own profile', () => {
	it('is what an old /saved link opens, with its search', () => {
		expect(savedSearch(me)).toEqual({ q: '', source: 'bookmarks' });
		ownSavedTab(me, { q: 'tomatoes', source: 'likes' });
		// The Bluesky section of the profile, and Saved in it.
		expect(profileTabs.get(`${me}:${me}:app`)).toBe('posts');
		expect(profileTabs.get(`${me}:${me}`)).toBe('saved');
		expect(savedSearch(me)).toEqual({ q: 'tomatoes', source: 'likes' });
		// A plain /saved leaves the search as it was; an unknown collection is not taken.
		ownSavedTab(me, { source: null });
		setSavedSearch(me, { source: 'everything' });
		expect(savedSearch(me)).toEqual({ q: 'tomatoes', source: 'likes' });
		// Each account has its own.
		expect(savedSearch('did:plc:other')).toEqual({ q: '', source: 'bookmarks' });
	});

	it('keeps its search in the address, as the old Saved page did', () => {
		const at = (search: string) => new URL(`https://atmo.social/profile/me.test${search}`);
		expect(savedSearchIn(at('').searchParams)).toBeNull();
		expect(savedSearchIn(at('?other=1').searchParams)).toBeNull();
		expect(savedSearchIn(at('?q=tomatoes').searchParams)).toEqual({
			q: 'tomatoes',
			source: 'bookmarks'
		});
		// Either alone is the whole search: a collection without words, or an unknown one.
		expect(savedSearchIn(at('?in=likes').searchParams)).toEqual({ q: '', source: 'likes' });
		expect(savedSearchIn(at('?in=everything&q=a').searchParams)).toEqual({
			q: 'a',
			source: 'bookmarks'
		});
		expect(withSavedSearch(at('?x=1'), { q: 'red tomatoes', source: 'likes' }).search).toBe(
			'?x=1&q=red+tomatoes&in=likes'
		);
		// The plain list of saved posts has none; words that are only spaces are none.
		expect(withSavedSearch(at('?q=a&in=posts'), { q: ' ', source: 'bookmarks' }).href).toBe(
			'https://atmo.social/profile/me.test'
		);
	});
});
