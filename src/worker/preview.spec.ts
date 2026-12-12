import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index.js';
import { previewResponse } from './preview.js';

// Also exercise the actual adapter-static output when running after the production build.
const shell = readFileSync(
	existsSync('build/index.html') ? 'build/index.html' : 'src/app.html',
	'utf8'
);
const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const handle = 'alice.example';
const avatar = 'https://cdn.bsky.app/avatar';
const author = { did, handle, displayName: 'Alice & Bob', avatar, labels: [] };
const record = {
	$type: 'app.bsky.feed.post',
	text: 'Hello <friends>',
	createdAt: '2026-01-01T00:00:00Z'
};
const post = { author, record, uri: `at://${did}/app.bsky.feed.post/abc`, labels: [] };
const thread = (changes = {}) => ({
	thread: { $type: 'app.bsky.feed.defs#threadViewPost', post: { ...post, ...changes } }
});
const path = `/profile/${encodeURIComponent(did)}/post/abc`;
const canonical = `https://atmo.social${path}`;
const remote = vi.fn<typeof fetch>();
const assets = vi.fn(
	async (request: Request) =>
		new Response(new URL(request.url).pathname === '/' ? shell : 'static', {
			headers: {
				'content-type': 'text/html',
				'content-security-policy': "default-src 'self'",
				etag: 'old',
				'content-encoding': 'br',
				'content-length': '1',
				digest: 'stale'
			}
		})
);
function request(url: string, agent = 'Discordbot/2.0', method = 'GET') {
	return worker.fetch(
		new Request(`https://untrusted.example${url}`, {
			method,
			headers: {
				'user-agent': agent,
				authorization: 'private',
				cookie: 'private',
				'if-none-match': 'old'
			}
		}),
		{ ASSETS: { fetch: assets } },
		{ waitUntil: vi.fn() }
	);
}

beforeEach(() => {
	vi.stubGlobal('fetch', remote);
	remote.mockReset();
	assets.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('public unfurls', () => {
	it('passes ordinary requests, malformed segments and other screens through untouched', async () => {
		for (const url of [
			'/profile/foo',
			'/profile/%zz',
			'/profile/alice.example/',
			'/profile/alice.example/live',
			'/profile/alice.example/post/a%2Fb',
			'/profile/alice.example/post/a%252Fb',
			`${path}/thread`,
			'/other'
		]) {
			expect(await (await request(url)).text()).toBe('static');
		}
		expect(await (await request(path, 'Mozilla/5.0')).text()).toBe('static');
		expect(await (await request(path, 'Slackbot', 'POST')).text()).toBe('static');
		for (const url of [
			'/api/unknown',
			'/api/v1/statuses/1/',
			'/api/v1/statuses/x',
			'/api/v1/statuses/01',
			'/api/v1/statuses/1'
		])
			expect((await request(url)).status).toBe(404);
		expect(remote).not.toHaveBeenCalled();
	});

	it('resolves a handle and rewrites only the head using the verified DID', async () => {
		remote
			.mockResolvedValueOnce(Response.json({ did }))
			.mockResolvedValueOnce(
				Response.json({ ...author, description: 'Bio', banner: 'https://cdn.bsky.app/banner' })
			);
		const response = await request(`/profile/${handle}?session=private`, 'facebookexternalhit');
		const html = await response.text();
		expect(html).toContain('<title>Alice &amp; Bob (@alice.example)</title>');
		expect(html).toContain(`href="https://atmo.social/profile/${encodeURIComponent(did)}"`);
		expect(html).toContain('https://cdn.bsky.app/banner');
		expect(html).toContain('summary_large_image');
		expect(html).not.toMatch(/og\.png|og:image:width|activity\+json|untrusted|private/);
		expect(html.split('</head>')[1]).toBe(shell.split('</head>')[1]);
		expect(response.headers.get('content-security-policy')).toBe("default-src 'self'");
		expect(response.headers.get('cache-control')).toBe('no-store');
		for (const name of ['etag', 'content-length', 'content-encoding', 'digest'])
			expect(response.headers.has(name)).toBe(false);
		const asset = assets.mock.calls[0][0];
		expect(asset.url).toBe('https://atmo.social/');
		expect([...asset.headers]).toEqual([]);
		expect(remote.mock.calls.map(([url]) => String(url))).toEqual([
			`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${handle}`,
			`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(did)}`
		]);
		for (const [, init] of remote.mock.calls) {
			expect(init?.redirect).toBe('manual');
			expect(init?.signal).toBeInstanceOf(AbortSignal);
			expect([...new Headers(init?.headers).keys()]).toEqual(['atproto-accept-labelers']);
		}
	});

	it('advertises only a matching status, with a fresh visibility check on each read', async () => {
		remote
			.mockResolvedValueOnce(Response.json({ did }))
			.mockResolvedValueOnce(Response.json(thread()));
		const html = await (await request(`/profile/${handle}/post/abc`)).text();
		expect(html).toContain(`href="${canonical}"`);
		expect(html).toContain('Hello &lt;friends&gt;');
		expect(html).toContain(avatar);
		expect(html).toContain('content="summary"');
		const url = new URL(String(remote.mock.calls[1][0]));
		expect(url.pathname).toBe('/xrpc/app.bsky.feed.getPostThread');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			uri: post.uri,
			depth: '0',
			parentHeight: '0'
		});
		const id = html.match(/\/users\/alice\.example\/statuses\/(\d+)"/)?.[1];
		expect(id).toBeTruthy();
		const status = `/api/v1/statuses/${id}`;
		remote.mockResolvedValueOnce(Response.json(thread()));
		const result = await request(status, 'Mozilla');
		expect(result.headers.get('cache-control')).toBe('no-store');
		expect(await result.json()).toMatchObject({ id, url: canonical, media_attachments: [] });
		for (const changes of [
			{ labels: [{ val: 'sensitive' }] },
			{ uri: `${post.uri}x` },
			{ author: { ...author, labels: [{ val: '!no-unauthenticated' }] } }
		]) {
			remote.mockResolvedValueOnce(Response.json(thread(changes)));
			expect((await request(status)).status).toBe(404);
		}
		expect((await request(status, 'Discordbot', 'POST')).status).toBe(404);
		expect(remote).toHaveBeenCalledTimes(6);
	});

	it('uses own media, never quote media, and omits the alternate without a timestamp', async () => {
		const images = (name: string) => ({
			$type: 'app.bsky.embed.images#view',
			images: [{ fullsize: `https://cdn.bsky.app/${name}` }]
		});
		const quote = {
			$type: 'app.bsky.embed.record#view',
			record: {
				$type: 'app.bsky.embed.record#viewRecord',
				author,
				uri: post.uri,
				value: record,
				embeds: [images('quote')]
			}
		};
		for (const media of [undefined, images('own')]) {
			const embed = media
				? { $type: 'app.bsky.embed.recordWithMedia#view', record: quote, media }
				: quote;
			remote.mockResolvedValueOnce(
				Response.json(thread({ embed, record: { ...record, createdAt: undefined } }))
			);
			const html = await (await request(path)).text();
			expect(html).not.toMatch(/cdn.bsky.app\/quote|activity\+json/);
			expect(html).toContain(media ? 'https://cdn.bsky.app/own' : avatar);
			expect(html).toContain(`content="${media ? 'summary_large_image' : 'summary'}"`);
		}
	});

	it('keeps a visible status but omits quote text with nested labelled media', async () => {
		const data = thread({
			embed: {
				$type: 'app.bsky.embed.record#view',
				record: {
					$type: 'app.bsky.embed.record#viewRecord',
					author,
					uri: post.uri + 'quote',
					value: { ...record, text: 'secret quote' },
					embeds: [
						{
							$type: 'app.bsky.embed.recordWithMedia#view',
							media: {
								$type: 'app.bsky.embed.external#view',
								external: { labels: [{ val: '!hide' }] }
							}
						}
					]
				}
			}
		});
		remote.mockResolvedValueOnce(Response.json(data)).mockResolvedValueOnce(Response.json(data));
		const html = await (await request(path)).text();
		const id = html.match(/\/statuses\/(\d+)"/)?.[1];
		const response = await request(`/api/v1/statuses/${id}`);
		expect(response.status).toBe(200);
		const json = await response.text();
		expect(json).toContain('Hello');
		expect(json).not.toContain('secret quote');
	});

	it('fails closed on restricted, mismatched and unavailable data', async () => {
		const unsafe = [
			thread({ labels: [{ val: 'custom' }] }),
			thread({ author: { ...author, labels: [{ val: '!no-unauthenticated' }] } }),
			thread({ record: { ...record, text: '||secret||' } }),
			thread({
				record: {
					...record,
					facets: [{ features: [{ $type: 'social.parfait.richtext.facet#spoiler' }] }]
				}
			}),
			thread({ record: { ...record, labels: { values: [{ val: 'porn' }] } } }),
			thread({ uri: post.uri + 'x' }),
			thread({ author: { ...author, did: 'did:web:elsewhere.example' } }),
			{ thread: { $type: 'app.bsky.feed.defs#blockedPost', post } },
			thread({ extra: 'x'.repeat(262144) })
		];
		for (const upstream of [
			...unsafe.map((data) => Response.json(data)),
			Response.redirect('https://elsewhere.example'),
			new Error('timeout')
		]) {
			if (upstream instanceof Error) remote.mockRejectedValueOnce(upstream);
			else remote.mockResolvedValueOnce(upstream);
			const response = await request(path);
			expect(response.status).toBe(200);
			expect(await response.text()).toBe(shell);
		}
		remote
			.mockResolvedValueOnce(Response.json({ did }))
			.mockResolvedValueOnce(Response.json(author));
		expect(await (await request('/profile/wrong.example')).text()).toBe(shell);
	});

	it('coalesces overlapping reads without retaining completed views', async () => {
		remote
			.mockResolvedValueOnce(Response.json(thread()))
			.mockResolvedValueOnce(Response.json(thread({ sensitive: true })));
		const results = await Promise.all([request(path), request(path)]);
		for (const result of results) expect(await result.text()).toContain(canonical);
		expect(remote).toHaveBeenCalledTimes(1);
		expect(await (await request(path)).text()).toBe(shell);
		expect(remote).toHaveBeenCalledTimes(2);
	});

	it('does not enrich a failed or non-HTML asset response', async () => {
		assets.mockResolvedValueOnce(Response.json({ secret: 'private' }));
		const response = await request(path);
		expect(response.status).toBe(200);
		expect(await response.text()).toContain('<title>atmo.social</title>');
		expect(remote).not.toHaveBeenCalled();
	});

	it('only enables generated cards after successful profile moderation', async () => {
		const card = vi.fn(() => ({ url: 'https://atmo.social/card.png' }));
		const url = `/profile/${did}`;
		const req = new Request(`https://atmo.social${url}`, {
			headers: { 'user-agent': 'Twitterbot' }
		});
		remote
			.mockResolvedValueOnce(Response.json({ ...author, labels: [{ val: '!no-unauthenticated' }] }))
			.mockResolvedValueOnce(Response.json(author));
		const get = () => previewResponse(req, url, { fetch: assets }, card)!;
		expect(await (await get()).text()).toBe(shell);
		expect(card).not.toHaveBeenCalled();
		expect(await (await get()).text()).toContain('https://atmo.social/card.png');
		expect(card).toHaveBeenCalledWith(did);
	});
});
