import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeStatusId } from '@atmo-dev/kit/og';
import worker, { createWorker } from './index.js';
import { profileView, feedView, type Env } from './cards.js';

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
const ip = '192.0.2.1';
const limit = vi.fn<NonNullable<Env['PREVIEW_LIMIT']>['limit']>();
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
				'CF-Connecting-IP': ip,
				'X-Forwarded-For': '198.51.100.1',
				authorization: 'private',
				cookie: 'private',
				'if-none-match': 'old'
			}
		}),
		{ ASSETS: { fetch: assets }, PREVIEW_LIMIT: { limit } },
		{ waitUntil: vi.fn() }
	);
}

beforeEach(() => {
	vi.stubGlobal('fetch', remote);
	remote.mockReset();
	limit.mockReset().mockResolvedValue({ success: true });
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
		for (const url of ['/api/tile-card', '/api/image'])
			expect((await request(url)).status).toBe(400);
		expect(limit).not.toHaveBeenCalled();
		expect(remote).not.toHaveBeenCalled();
	});

	it.each(['denied', 'exception', 'missing binding', 'missing IP'])(
		'fails closed before any lookup when admission fails: %s',
		async (reason) => {
			if (reason === 'denied') limit.mockResolvedValue({ success: false });
			if (reason === 'exception') limit.mockRejectedValue(new Error('unavailable'));
			const render = vi.fn(async () => new Response('rendered'));
			const app = createWorker(render);
			const get = (path: string, method = 'GET') =>
				app.fetch(
					new Request(`https://atmo.social${path}`, {
						method,
						headers: {
							'user-agent': 'Discordbot',
							'X-Forwarded-For': ip,
							...(reason === 'missing IP' ? {} : { 'CF-Connecting-IP': ip })
						}
					}),
					{
						ASSETS: { fetch: assets },
						PREVIEW_LIMIT: reason === 'missing binding' ? undefined : { limit }
					},
					{ waitUntil: vi.fn() }
				);
			for (const page of [`/profile/${handle}`, path, `/profile/${handle}/feed/abc`]) {
				const response = await get(page);
				expect(response.status).toBe(200);
				expect(response.headers.get('cache-control')).toBe('no-store');
				expect(await response.text()).toBe(shell);
			}
			const status = `/api/v1/statuses/${encodeStatusId({ did, rkey: 'abc' })}`;
			for (const response of [
				await get(status),
				await get(`/api/og/profile/${did}.jpg`),
				await get(`/api/og/feed/${did}/abc.jpg`, 'HEAD')
			]) {
				expect(response.status).toBe(429);
				expect(response.headers.get('retry-after')).toBe('60');
				expect(response.headers.get('cache-control')).toBe('no-store');
			}
			expect(limit).toHaveBeenCalledTimes(reason.startsWith('missing') ? 0 : 6);
			expect(remote).not.toHaveBeenCalled();
			expect(render).not.toHaveBeenCalled();
		}
	);

	it('resolves a handle and rewrites only the head using the verified DID', async () => {
		remote
			.mockResolvedValueOnce(Response.json({ did }))
			.mockResolvedValueOnce(
				Response.json({ ...author, description: 'Bio', banner: 'https://cdn.bsky.app/banner' })
			);
		const response = await request(`/profile/${handle}?session=private`, 'facebookexternalhit');
		const html = await response.text();
		expect(limit).toHaveBeenCalledExactlyOnceWith({ key: ip });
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

	it.each(['response', 'post'])(
		'rechecks the %s threadgate for HTML and previously advertised statuses',
		async (location) => {
			const gated = (hiddenReplies: unknown) => {
				const gate = { record: { hiddenReplies } };
				const other = { record: { hiddenReplies: [post.uri + 'other'] } };
				return {
					...thread({ threadgate: location === 'post' ? gate : other }),
					threadgate: location === 'response' ? gate : other
				};
			};
			remote.mockResolvedValueOnce(Response.json(gated([post.uri + 'another'])));
			const html = await (await request(path)).text();
			const id = html.match(/\/statuses\/(\d+)"/)?.[1];
			expect(id).toBeTruthy();
			const status = `/api/v1/statuses/${id}`;
			remote.mockResolvedValueOnce(Response.json(gated([])));
			expect((await request(status)).status).toBe(200);
			for (const hidden of [
				[post.uri],
				null,
				post.uri,
				[false],
				['invalid'],
				Array(301).fill(post.uri + 'other')
			]) {
				remote
					.mockResolvedValueOnce(Response.json(gated(hidden)))
					.mockResolvedValueOnce(Response.json(gated(hidden)));
				const response = await request(path);
				expect(response.status).toBe(200);
				const generic = await response.text();
				expect(generic).toBe(shell);
				expect(generic).not.toContain('application/activity+json');
				expect((await request(status)).status).toBe(404);
			}
		}
	);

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

	it('promotes only own gallery images and rechecks every item for labels', async () => {
		const items = Array.from({ length: 5 }, (_, i) => ({
			$type: 'app.bsky.embed.gallery#viewImage',
			fullsize: `https://cdn.bsky.app/gallery${i}`,
			alt: `Image ${i}`
		}));
		const embed = { $type: 'app.bsky.embed.gallery#view', items };
		remote
			.mockResolvedValueOnce(Response.json(thread({ embed })))
			.mockResolvedValueOnce(Response.json(thread({ embed })));
		const html = await (await request(path)).text();
		expect(html).toContain(items[0].fullsize);
		expect(html).toContain('summary_large_image');
		const id = html.match(/\/statuses\/(\d+)"/)?.[1];
		const status = await (await request(`/api/v1/statuses/${id}`)).json();
		expect(status.media_attachments).toHaveLength(4);
		Object.assign(items[4], { labels: [{ val: 'sensitive' }] });
		remote.mockResolvedValueOnce(Response.json(thread({ embed })));
		expect(await (await request(path)).text()).toBe(shell);
	});

	it.each([true, false])(
		'includes safe quote text unless wrapped media is labelled (%s)',
		async (hidden) => {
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
									external: { labels: hidden ? [{ val: '!hide' }] : [] }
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
			expect(json.includes('secret quote')).toBe(!hidden);
		}
	);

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

	const feed = {
		uri: `at://${did}/app.bsky.feed.generator/abc`,
		creator: author,
		displayName: 'Sketches & paintings',
		description: 'From the field',
		avatar
	};
	const generator = (changes = {}) => ({
		isOnline: true,
		isValid: true,
		view: { ...feed, ...changes }
	});
	const route = `/profile/${handle}/feed/abc`;
	it('checks feed identity and creator, uses cheap art and declines hidden or offline views', async () => {
		remote
			.mockResolvedValueOnce(Response.json({ did }))
			.mockResolvedValueOnce(Response.json(generator()));
		const html = await (await request(route)).text();
		expect(html).toContain('Sketches &amp; paintings');
		expect(html).toContain(avatar);
		expect(html).toContain(`/profile/${encodeURIComponent(did)}/feed/abc`);
		expect(html).not.toMatch(/activity\+json|\/api\/og/);
		expect(remote.mock.calls[1][0]).toBe(
			`https://public.api.bsky.app/xrpc/app.bsky.feed.getFeedGenerator?feed=${encodeURIComponent(feed.uri)}`
		);
		for (const data of [
			generator({ uri: feed.uri + 'x' }),
			generator({ creator: { ...author, handle: 'other.example' } }),
			generator({ creator: { ...author, labels: [{ val: '!no-unauthenticated' }] } }),
			generator({ labels: [{ val: 'custom' }] }),
			generator({ description: '||secret||' }),
			generator({
				descriptionFacets: [{ features: [{ $type: 'social.parfait.richtext.facet#spoiler' }] }]
			}),
			{ ...generator(), isOnline: false },
			{ ...generator(), isValid: false }
		]) {
			remote
				.mockResolvedValueOnce(Response.json({ did }))
				.mockResolvedValueOnce(Response.json(data));
			expect(await (await request(route)).text()).toBe(shell);
		}
	});

	it('normalizes suffixless and JPEG artwork, resizing only banner blobs', () => {
		const cid = `bafkrei${'a'.repeat(52)}`;
		const cdn = 'https://cdn.bsky.app/img';
		const avatar = `${cdn}/avatar/plain/${did}/${cid}`;
		const banner = `${cdn}/banner/plain/${did}/${cid}`;
		const ref = `avatar/plain/${did}/${cid}@jpeg`;
		for (const suffix of ['', '@jpeg']) {
			expect(
				profileView({ ...author, avatar: avatar + suffix, banner: banner + suffix })?.card
			).toMatchObject({
				avatar: ref,
				banner: `feed_fullsize/plain/${did}/${cid}@jpeg`
			});
			expect(feedView({ ...feed, avatar: avatar + suffix }, 'abc')?.card).toMatchObject({
				artwork: ref
			});
		}
		for (const invalid of [
			banner,
			avatar + '@png',
			avatar + '?foo',
			avatar.slice(0, -1),
			avatar + '@jpeg@jpeg'
		]) {
			expect(profileView({ ...author, avatar: invalid })?.card).toMatchObject({
				avatar: undefined
			});
		}
	});

	it('requires explicit caps and rechecks image identity before invoking the renderer', async () => {
		const render = vi.fn(async () => new Response('rendered'));
		const app = createWorker(render);
		const env: Env = {
			ASSETS: { fetch: assets },
			PREVIEW_LIMIT: { limit },
			OG_DB: { prepare: vi.fn(), batch: vi.fn() },
			OG_IMAGES: { get: vi.fn(), put: vi.fn() },
			OG_CYCLE: '10'
		};
		const get = (path: string, method = 'GET') =>
			app.fetch(
				new Request(`https://atmo.social${path}`, {
					method,
					headers: { 'user-agent': 'Twitterbot', 'if-none-match': '*', 'CF-Connecting-IP': ip }
				}),
				env,
				{ waitUntil: vi.fn() }
			);
		const image = `/api/og/profile/${encodeURIComponent(did)}.jpg`;
		for (const cap of [undefined, '0', '-1', '1.2', '1']) {
			env.OG_DAILY = cap;
			remote.mockResolvedValueOnce(Response.json(author));
			const html = await (await get(`/profile/${did}`)).text();
			expect(html.includes(image)).toBe(cap === '1');
		}
		for (const wrong of [
			'/api/og/profile/alice.example.jpg',
			image + '/extra',
			`/api/og/feed/${did}/a%2Fb.jpg`
		])
			expect((await get(wrong)).status).toBe(404);
		expect((await get(image, 'POST')).status).toBe(405);
		expect(remote).toHaveBeenCalledTimes(5);
		expect(limit).toHaveBeenCalledTimes(5);
		for (const data of [
			{ ...author, labels: [{ val: '!no-unauthenticated' }] },
			{ ...author, did: 'did:web:other.example' }
		]) {
			remote.mockResolvedValueOnce(Response.json(data));
			expect((await get(image)).status).toBe(404);
		}
		expect(render).not.toHaveBeenCalled();
		remote.mockResolvedValueOnce(
			Response.json({
				...author,
				avatar: 'https://evil.example/x',
				banner: `https://cdn.bsky.app/img/banner/plain/did:web:other.example/bafkrei${'a'.repeat(52)}@jpeg`
			})
		);
		expect(await (await get(image)).text()).toBe('rendered');
		expect(render).toHaveBeenCalledWith(
			expect.anything(),
			env,
			expect.objectContaining({ avatar: undefined, banner: undefined })
		);
	});
});
