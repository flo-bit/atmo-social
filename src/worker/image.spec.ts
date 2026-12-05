import { describe, expect, it, vi } from 'vitest';
import worker from './index.js';
import { imageResponse, type ImageCache } from './image.js';

const thumb =
	'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:z72i7hdynmk6r22z27h6tvur/bafkreiau3zyexluy3ri4q4az2fiiagzsmn5x4drfv2pttv7z4bzxd7nopu@jpeg';
const ask = (url: string, init?: RequestInit) =>
	new Request(`https://atmo.social/api/image?url=${encodeURIComponent(url)}`, init);

function cdn(type = 'image/jpeg', status = 200) {
	const asked: string[] = [];
	const fetch = vi.fn(async (input: RequestInfo | URL) => {
		asked.push(String(input));
		return new Response('pixels', { status, headers: { 'content-type': type } });
	});
	return { fetch: fetch as unknown as typeof globalThis.fetch, asked };
}

describe('the post image pass-through', () => {
	it('passes a post image through from this origin, kept for a week', async () => {
		const { fetch, asked } = cdn();
		const response = await imageResponse(ask(thumb), { fetch });
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/jpeg');
		expect(response.headers.get('cache-control')).toBe('public, max-age=604800, immutable');
		expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
		expect(await response.text()).toBe('pixels');
		expect(asked).toEqual([thumb]);
	});

	it('takes nothing but post images on the Bluesky CDN, and asks no one for the rest', async () => {
		const { fetch, asked } = cdn();
		for (const url of [
			'https://example.com/a.jpg',
			thumb.replace('feed_thumbnail', 'avatar'),
			thumb.replace('cdn.bsky.app', 'cdn.bsky.app.example.com'),
			`${thumb}?x=1`,
			`${thumb}/../../x`,
			thumb.replace('did:plc:', 'did:plc:..%2F'),
			''
		]) {
			const response = await imageResponse(ask(url), { fetch });
			expect(response.status, url).toBe(400);
		}
		expect(asked).toEqual([]);
	});

	it('passes on nothing that is not an image, and keeps no failure', async () => {
		const { cache, entries } = memoryCache();
		const html = await imageResponse(ask(thumb), { fetch: cdn('text/html').fetch, cache });
		expect(html.status).toBe(502);
		const missing = await imageResponse(ask(thumb), {
			fetch: cdn('image/jpeg', 404).fetch,
			cache
		});
		expect(missing.status).toBe(404);
		const moved = await imageResponse(ask(thumb), { fetch: cdn('image/jpeg', 302).fetch, cache });
		expect(moved.status).toBe(502);
		expect(entries.size).toBe(0);
	});

	it('keeps one copy in the cache', async () => {
		const { fetch, asked } = cdn();
		const { cache, entries } = memoryCache();
		const waiting: Promise<unknown>[] = [];
		const options = { fetch, cache, waitUntil: (p: Promise<unknown>) => waiting.push(p) };
		await imageResponse(ask(thumb), options);
		await Promise.all(waiting);
		expect(entries.size).toBe(1);
		const again = await imageResponse(ask(thumb), options);
		expect(await again.text()).toBe('pixels');
		expect(asked).toHaveLength(1);
	});

	it('takes only GET and HEAD, and is answered by the Worker', async () => {
		const response = await imageResponse(ask(thumb, { method: 'POST' }), { fetch: cdn().fetch });
		expect(response.status).toBe(405);
		const bad = await worker.fetch(ask('https://example.com/a.jpg'), {}, { waitUntil: () => {} });
		expect(bad.status).toBe(400);
	});
});

function memoryCache() {
	const entries = new Map<string, Response>();
	const cache: ImageCache = {
		match: async (key) => entries.get(String((key as Request).url ?? key))?.clone(),
		put: async (key, response) => void entries.set(String((key as Request).url ?? key), response)
	};
	return { cache, entries };
}
