import { describe, expect, it } from 'vitest';
import { profileTiles } from './profile.js';

const did = 'did:plc:izttpdp3l6vss5crelt5kcux';
const cid = 'bafkreie26bf2vap4qobozjlcx4josj4bvpurhmgfwe3ukgkn2lladcri2i';
const icon = 'bafkreifvsnwvqdmzxmy3jpsi4rpty7zxpinggnkrkxjpb7kwn2qyez7bk4';
const blob = (link: string, mimeType: string) => ({ src: { ref: { $link: link }, mimeType } });
const page = blob('bafkreigbgxauu4pddfsucncfaiy7lpcplvfjc5y4hd23avaqs56mezovky', 'text/html');
const record = (rkey: string, tile: unknown, createdAt = '2026-12-01T00:00:00Z', repo = did) => ({
	uri: `at://${repo}/ing.dasl.masl/${rkey}`,
	value: { tile, createdAt } as never
});

describe('profileTiles', () => {
	it('makes a card of the record’s own words, newest first', () => {
		const tiles = profileTiles(did, [
			record('old', { name: 'Old', resources: { '/': page } }, '2026-01-01T00:00:00Z'),
			record('new', { name: ' New\n one ', description: 'A game.', resources: { '/': page } })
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
			record('a', { resources, icons: [{ src: 'icon.png' }] }, '2026-01-01T00:00:00Z')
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
			record('other', tile, undefined, 'did:plc:someoneelse00000000000000'),
			{ uri: `at://${did}/app.bsky.feed.post/fine`, value: { tile } as never },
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
