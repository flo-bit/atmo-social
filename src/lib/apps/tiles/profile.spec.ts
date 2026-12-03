import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadTiles, profileTiles, tileList } from './profile.js';

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const cid = 'bafkreie26bf2vap4qobozjlcx4josj4bvpurhmgfwe3ukgkn2lladcri2i';
const icon = 'bafkreifvsnwvqdmzxmy3jpsi4rpty7zxpinggnkrkxjpb7kwn2qyez7bk4';
const blob = (link: string, mimeType: string) => ({ src: { ref: { $link: link }, mimeType } });
const page = blob('bafkreigbgxauu4pddfsucncfaiy7lpcplvfjc5y4hd23avaqs56mezovky', 'text/html');
const other = blob('bafkreiepkcd7lc5sf5omduagi4war4yi5hg4k4jazghfewjt3mzf62arx4', 'text/html');
const record = (rkey: string, tile: unknown, more: Record<string, unknown> = {}, repo = did) => ({
	uri: `at://${repo}/ing.dasl.masl/${rkey}`,
	value: { $type: 'ing.dasl.masl', tile, ...more } as never
});

describe('profileTiles', () => {
	it('makes a card of the record’s own words', () => {
		const tiles = profileTiles(did, [
			record('new', { name: ' New\n one ', description: 'A game.', resources: { '/': page } }),
			record('old', { name: 'Old', resources: { '/': other } })
		]);
		expect(tiles).toEqual([
			{
				pointer: { uri: `at://${did}/ing.dasl.masl/new`, did, rkey: 'new' },
				title: 'New one',
				description: 'A game.',
				image: undefined
			},
			{
				pointer: { uri: `at://${did}/ing.dasl.masl/old`, did, rkey: 'old' },
				title: 'Old',
				description: undefined,
				image: undefined
			}
		]);
	});

	it('keeps the server’s order, whatever date a record claims', () => {
		const tiles = profileTiles(did, [
			record('newest', { name: 'A', resources: { '/': page } }, { createdAt: '2026-01-01' }),
			record('older', { name: 'B', resources: { '/': page } }, { createdAt: '2999-01-01' }),
			record('oldest', { name: 'C', resources: { '/': page } })
		]);
		expect(tiles.map((tile) => tile.pointer.rkey)).toEqual(['newest', 'older', 'oldest']);
	});

	it('keeps the newest of several records of the same mini-app', () => {
		const tiles = profileTiles(did, [
			record('3', { name: 'Minesweeper', resources: { '/': page } }),
			record('2', { name: 'Minesweeper', resources: { '/': page } }),
			// The same name with another start page is another version: kept.
			record('1', { name: 'Minesweeper', resources: { '/': other } }),
			// The same start page under another name is not guessed to be the same.
			record('0', { name: 'Sweeper', resources: { '/': page } }),
			// Nothing to compare: kept.
			record('x', { name: 'Minesweeper', resources: { '/': {} } }),
			record('y', { name: 'Minesweeper', resources: { '/': {} } })
		]);
		expect(tiles.map((tile) => tile.pointer.rkey)).toEqual(['3', '1', '0', 'x', 'y']);
	});

	it('keeps mini-apps that have no picture', () => {
		const [tile] = profileTiles(did, [
			record('plain', { name: 'Plain', resources: { '/': page } })
		]);
		expect(tile).toMatchObject({ title: 'Plain', image: undefined });
	});

	it('takes the picture from the image CDN: a screenshot before an icon', () => {
		const resources = {
			'/': page,
			'/shot.png': blob(cid, 'image/png'),
			'/icon.png': blob(icon, 'image/png')
		};
		const [both, only] = profileTiles(did, [
			record('b', {
				resources,
				screenshots: [{ src: './shot.png' }],
				icons: [{ src: '/icon.png' }]
			}),
			record('a', { name: 'Other', resources, icons: [{ src: 'icon.png' }] })
		]);
		expect(both.image).toBe(`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg`);
		expect(only.image).toBe(`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${icon}@jpeg`);
		expect(both.title).toBe('Mini-app');
	});

	it('never points a picture anywhere but at one of the tile’s own bitmaps', () => {
		const tiles = profileTiles(did, [
			record('a', {
				resources: {
					'/': page,
					'/icon.svg': blob(cid, 'image/svg+xml'),
					'/odd.png': blob('https://evil.example/x.png', 'image/png'),
					'/page.png': blob(cid, 'text/html')
				},
				screenshots: [
					{ src: 'https://evil.example/shot.png' },
					{ src: '/missing.png' },
					{ src: '/icon.svg' },
					{ src: '/odd.png' },
					{ src: '/page.png' },
					{ src: '__proto__' }
				]
			})
		]);
		expect(tiles[0].image).toBeUndefined();
	});

	it('leaves out what is not a tile, and records of another account', () => {
		const tile = { name: 'Fine', resources: { '/': page } };
		const tiles = profileTiles(did, [
			record('no-manifest', undefined),
			record('no-start-page', {
				name: 'Icon',
				resources: { '/icon.png': blob(icon, 'image/png') }
			}),
			record('other', tile, {}, 'did:plc:someoneelse00000000000000'),
			{ uri: `at://${did}/app.bsky.feed.post/fine`, value: { tile } as never },
			// Play refuses a record of another type, so no card offers it.
			record('untyped', { ...tile, name: 'Untyped' }, { $type: undefined }),
			record('mistyped', { ...tile, name: 'Mistyped' }, { $type: 'app.bsky.feed.post' }),
			record('fine', tile)
		]);
		expect(tiles.map((entry) => entry.pointer.rkey)).toEqual(['fine']);
	});

	it('cuts long words down to a card’s size', () => {
		const [tile] = profileTiles(did, [
			record('a', {
				name: 'n'.repeat(500),
				description: 'd'.repeat(500),
				resources: { '/': page }
			})
		]);
		expect(tile.title).toHaveLength(120);
		expect(tile.description).toHaveLength(300);
	});
});

describe('loadTiles', () => {
	afterEach(() => vi.unstubAllGlobals());
	const UNREAD = 'These mini-apps could not be loaded';
	const directory = () =>
		Response.json({
			service: [{ id: '#atproto_pds', serviceEndpoint: 'https://pds.example' }]
		});
	/** A network whose account server answers with `listing`. */
	function network(listing: (url: URL, init?: RequestInit) => Promise<Response> | Response) {
		const asked: string[] = [];
		vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
			const url = new URL(String(input));
			asked.push(url.href);
			return url.hostname === 'plc.directory' ? directory() : listing(url, init);
		});
		return asked;
	}
	const tile = { name: 'Pong', resources: { '/': page } };

	it('reads the one collection from the account’s server, page after page', async () => {
		const asked = network((url) =>
			Response.json(
				url.searchParams.has('cursor')
					? { records: [record('b', { ...tile, name: 'B' })] }
					: { records: [record('a', tile)], cursor: 'next' }
			)
		);
		const tiles = await loadTiles(did);
		expect(tiles.map((entry) => entry.pointer.rkey)).toEqual(['a', 'b']);
		expect(asked.slice(1)).toEqual([
			`https://pds.example/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=ing.dasl.masl&limit=100`,
			`https://pds.example/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=ing.dasl.masl&limit=100&cursor=next`
		]);
	});

	it('gives up on a server that does not answer in time', async () => {
		network(
			(_url, init) =>
				new Promise((_resolve, reject) =>
					init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
				)
		);
		await expect(loadTiles(did, 20)).rejects.toThrow(UNREAD);
	});

	it('gives up on a directory that does not answer in time', async () => {
		vi.stubGlobal('fetch', () => new Promise(() => {}));
		await expect(loadTiles('did:plc:aaaaaaaaaaaaaaaaaaaaaaaa', 20)).rejects.toThrow(UNREAD);
	});

	it('says the same plain thing for an error, and for an answer that is not a listing', async () => {
		network(() => new Response('no', { status: 502 }));
		await expect(loadTiles(did)).rejects.toThrow(UNREAD);
		network(() => new Response('<html>', { status: 200 }));
		await expect(loadTiles(did)).rejects.toThrow(UNREAD);
		network(() => Response.json({ records: 'many' }));
		await expect(loadTiles(did)).rejects.toThrow(UNREAD);
	});

	it('reads the listing again on a refresh, and again after a failure', async () => {
		let records = [record('a', tile)];
		let down = false;
		network(() => (down ? new Response('no', { status: 502 }) : Response.json({ records })));
		const list = tileList('did:plc:refreshrefreshrefreshref');
		await list.more();
		expect(list.items.map((entry) => entry.pointer.rkey)).toEqual([]);
		// (Records of another account than the one asked for are not its tiles.)
		const own = tileList(did);
		await own.more();
		expect(own.items.map((entry) => entry.pointer.rkey)).toEqual(['a']);
		records = [record('b', { ...tile, name: 'New' }), record('a', tile)];
		await own.refresh();
		expect(own.items.map((entry) => entry.pointer.rkey)).toEqual(['b', 'a']);
		down = true;
		await own.refresh();
		expect(own.error).toBe(UNREAD);
		down = false;
		await own.refresh();
		expect(own.error).toBeNull();
		expect(own.items.map((entry) => entry.pointer.rkey)).toEqual(['b', 'a']);
	});

	it('stops at 500 records', async () => {
		let pages = 0;
		network(() => {
			pages++;
			return Response.json({
				records: Array.from({ length: 100 }, (_, index) =>
					record(`${pages}-${index}`, { name: `${pages}-${index}`, resources: { '/': page } })
				),
				cursor: 'more'
			});
		});
		expect(await loadTiles(did)).toHaveLength(500);
		expect(pages).toBe(5);
	});
});
