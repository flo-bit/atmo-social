import { describe, expect, it, vi } from 'vitest';
import worker from './index.js';
import { tileCardResponse, type CardCache } from './tile-card.js';

const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const uri = `at://${did}/ing.dasl.masl/3n3p2o7y7g22o`;
const shot = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const page = 'bafkreibme22gw2h7y2h7tg2fhqotaqjucnbc24deqo72b6mkl2egezxhvy';
const PDS = 'https://pds.fixture-host.org';

/** The DID directory and the author's server, as `loadTileCard` reads them. */
function network(record: object | null = { name: 'Protist', description: 'Cells.' }) {
	const asked: string[] = [];
	const fetch = vi.fn(async (input: RequestInfo | URL) => {
		const url = new URL(String(input));
		asked.push(url.host + url.pathname);
		if (url.host === 'plc.directory')
			return Response.json({
				id: did,
				service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: PDS }]
			});
		if (url.pathname === '/xrpc/com.atproto.repo.getRecord') {
			if (!record) return Response.json({ error: 'RecordNotFound' }, { status: 400 });
			return Response.json({
				uri,
				cid: 'bafyreidummy',
				value: {
					$type: 'ing.dasl.masl',
					tile: {
						...record,
						screenshots: [{ src: '/shot.png' }],
						resources: {
							'/': { src: { ref: { $link: page } }, 'content-type': 'text/html' },
							'/shot.png': { src: { ref: { $link: shot } }, 'content-type': 'image/png' }
						}
					}
				}
			});
		}
		return new Response('', { status: 500 });
	});
	return { fetch: fetch as unknown as typeof globalThis.fetch, asked };
}

/** A cache in memory, keyed as Cloudflare's is, by the request's URL. */
function memoryCache() {
	const entries = new Map<string, Response>();
	const cache: CardCache = {
		match: async (key) => entries.get(String((key as Request).url ?? key))?.clone(),
		put: async (key, response) => void entries.set(String((key as Request).url ?? key), response)
	};
	return { cache, entries };
}

const ask = (query: string) => new Request(`https://atmo.social/api/tile-card?${query}`);

describe('the mini-app card endpoint', () => {
	it('reads the card from the tile’s own record, with nothing of the author’s but the DID', async () => {
		const { fetch, asked } = network();
		const response = await tileCardResponse(ask(`uri=${encodeURIComponent(uri)}`), { fetch });
		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('public, max-age=600, s-maxage=3600');
		expect(await response.json()).toEqual({
			title: 'Protist',
			description: 'Cells.',
			image: `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${shot}@jpeg`,
			author: { did }
		});
		// The handle is not looked up here: the reader's browser does that, with their moderation.
		expect(asked).toEqual([
			`plc.directory/${did}`,
			'pds.fixture-host.org/xrpc/com.atproto.repo.getRecord'
		]);
	});

	it('answers 404 with null for a mini-app that is not there, and keeps that for a while', async () => {
		const { fetch } = network(null);
		const response = await tileCardResponse(ask(`uri=${encodeURIComponent(uri)}`), { fetch });
		expect(response.status).toBe(404);
		expect(response.headers.get('cache-control')).toBe('public, max-age=300');
		expect(await response.json()).toBeNull();
	});

	it('answers 400 for anything that does not name a mini-app by DID, and asks no one', async () => {
		const { fetch, asked } = network();
		for (const query of [
			'',
			'uri=',
			`uri=${encodeURIComponent('at://alice.test/ing.dasl.masl/3n3p2o7y7g22o')}`,
			`uri=${encodeURIComponent(`at://${did}/app.bsky.feed.post/3n3p2o7y7g22o`)}`,
			`uri=${encodeURIComponent('https://example.com/')}`
		]) {
			const response = await tileCardResponse(ask(query), { fetch });
			expect(response.status, query).toBe(400);
			expect(await response.json()).toBeNull();
		}
		expect(asked).toEqual([]);
	});

	it('answers 502, kept nowhere, when the author’s server cannot be read', async () => {
		const fetch = vi.fn(async () => new Response('', { status: 503 }));
		const { cache, entries } = memoryCache();
		const response = await tileCardResponse(ask(`uri=${encodeURIComponent(uri)}`), {
			fetch: fetch as unknown as typeof globalThis.fetch,
			cache
		});
		expect(response.status).toBe(502);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(entries.size).toBe(0);
	});

	it('keeps one card a mini-app in the cache, whatever else the address carries', async () => {
		const { fetch, asked } = network();
		const { cache, entries } = memoryCache();
		const waiting: Promise<unknown>[] = [];
		const options = {
			fetch,
			cache,
			waitUntil: (promise: Promise<unknown>) => waiting.push(promise)
		};
		const first = await tileCardResponse(ask(`uri=${encodeURIComponent(uri)}`), options);
		await Promise.all(waiting);
		expect([...entries.keys()]).toEqual([
			`https://atmo.social/api/tile-card?uri=${encodeURIComponent(uri)}`
		]);
		const second = await tileCardResponse(ask(`x=1&uri=${encodeURIComponent(uri)}`), options);
		expect(await second.json()).toEqual(await first.json());
		expect(asked).toHaveLength(2);
	});

	it('takes only GET and HEAD', async () => {
		const { fetch, asked } = network();
		const response = await tileCardResponse(
			new Request(`https://atmo.social/api/tile-card?uri=${encodeURIComponent(uri)}`, {
				method: 'POST'
			}),
			{ fetch }
		);
		expect(response.status).toBe(405);
		expect(asked).toEqual([]);
	});
});

describe('the Worker', () => {
	const context = { waitUntil: () => {} };

	it('answers the card endpoint, other /api paths with 404, and leaves the rest to the files', async () => {
		const assets = { fetch: vi.fn(async () => new Response('the app')) };
		const bad = await worker.fetch(ask('uri=nothing'), { ASSETS: assets }, context);
		expect(bad.status).toBe(400);
		const other = await worker.fetch(
			new Request('https://atmo.social/api/other'),
			{ ASSETS: assets },
			context
		);
		expect(other.status).toBe(404);
		const file = await worker.fetch(
			new Request('https://atmo.social/profile/alice.test'),
			{ ASSETS: assets },
			context
		);
		expect(await file.text()).toBe('the app');
		expect(assets.fetch).toHaveBeenCalledTimes(1);
	});
});
