// Exercise a Wrangler dry-run bundle with local D1/R2 and no real outbound requests.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import sharp from 'sharp';
import { ogSchema } from '@atmo-dev/kit/og-render';

// Match the workerd version shipped with this project's Wrangler.
const require = createRequire(import.meta.url);
const { Miniflare } = createRequire(require.resolve('wrangler'))('miniflare');
const [dir, fixtures, output] = process.argv.slice(2);
assert(dir, 'Pass the Wrangler cards dry-run directory');
const modules = {};
for (const name of readdirSync(dir)) {
	const type = name.endsWith('.ttf')
		? 'data'
		: name.endsWith('.wasm')
			? 'wasm'
			: name === 'with-cards.js'
				? 'esm'
				: null;
	if (type) modules[name] = { type, contents: readFileSync(resolve(dir, name)) };
}
const origin = 'https://atmo.social';
const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const handle = 'maya.example';
const cdn = 'https://cdn.bsky.app';
const blob = (preset, key) => `${cdn}/img/${preset}/plain/${did}/bafkrei${key.repeat(52)}@jpeg`;
const profile = {
	did,
	handle,
	displayName: 'Maya Chen',
	description:
		'Illustrator and printmaker in Vancouver. Currently drawing the coast, one trail at a time.',
	avatar: blob('avatar', 'a'),
	banner: blob('banner', 'b'),
	labels: []
};
const feed = {
	uri: `at://${did}/app.bsky.feed.generator/sketches`,
	creator: profile,
	displayName: 'Field Sketches',
	description: 'Drawings, paintings and little observations from artists working outdoors.',
	avatar: blob('avatar', 'c'),
	labels: []
};
const art = new Map([
	[profile.avatar, 'avatar'],
	[profile.banner, 'banner'],
	[feed.avatar, 'artwork']
]);
const jpeg = await sharp('build/og.png').resize(400).jpeg().toBuffer();
const calls = [];
async function outbound(request) {
	const url = new URL(request.url);
	calls.push(url.href);
	assert(!request.headers.has('cookie') && !request.headers.has('authorization'));
	if (art.has(url.href)) {
		const bytes = fixtures ? readFileSync(resolve(fixtures, `${art.get(url.href)}.jpg`)) : jpeg;
		return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
	}
	assert.equal(url.origin, 'https://public.api.bsky.app');
	if (url.pathname === '/xrpc/com.atproto.identity.resolveHandle') return Response.json({ did });
	if (url.pathname === '/xrpc/app.bsky.actor.getProfile') return Response.json(profile);
	if (url.pathname === '/xrpc/app.bsky.feed.getFeedGenerator')
		return Response.json({ isValid: true, isOnline: true, view: feed });
	throw new Error('Unexpected outbound request');
}

function local(enabled) {
	const env = {
		ASSETS: { type: 'assets' },
		OG_DAILY: { type: 'text', value: '2' },
		OG_CYCLE: { type: 'text', value: '10' }
	};
	if (enabled)
		Object.assign(env, {
			OG_DB: { type: 'd1', name: 'test-budget' },
			OG_IMAGES: { type: 'r2', name: 'test-cards' }
		});
	return new Miniflare({
		cf: false,
		workers: [
			{
				config: {
					name: 'social',
					compatibilityDate: '2026-11-01',
					compatibilityFlags: ['fetch_redirect_error'],
					manifest: { mainModule: 'with-cards.js', modules },
					env,
					assets: {
						directory: resolve('build'),
						runWorkerFirst: ['/api/*', '/profile/*'],
						hasUserWorker: true,
						notFoundHandling: 'single-page-application'
					}
				},
				dev: { outboundService: { type: 'fetcher', handler: outbound } }
			}
		]
	});
}

for (const enabled of [false, true]) {
	const mf = local(enabled);
	const get = (path, method = 'GET', headers = {}) =>
		mf.dispatchFetch(origin + path, {
			method,
			headers: {
				'user-agent': 'Discordbot',
				cookie: 'private',
				authorization: 'private',
				'sec-fetch-mode': 'navigate',
				...headers
			}
		});
	try {
		const db = enabled && (await mf.getD1Database('OG_DB'));
		if (db) for (const sql of ogSchema) await db.prepare(sql).run();
		const attempts = async () =>
			(await db.prepare('SELECT daily_attempts FROM kit_og_budget').first())?.daily_attempts ?? 0;
		for (const kind of ['profile', 'feed']) {
			const data = kind === 'profile' ? profile : feed;
			const route = `/profile/${handle}${kind === 'feed' ? '/feed/sketches' : ''}`;
			const image = `/api/og/${kind}/${encodeURIComponent(did)}${kind === 'feed' ? '/sketches' : ''}.jpg`;
			const before = calls.length;
			assert.match(
				await (await get(route, 'GET', { 'user-agent': 'Mozilla/5.0' })).text(),
				/og.png/
			);
			assert.equal(calls.length, before);
			const html = await (await get(route)).text();
			assert(html.includes(data.displayName));
			if (!enabled) {
				assert(!html.includes('/api/og/'));
				assert.equal((await get(image)).headers.get('x-og-fallback'), '1');
				continue;
			}
			assert(html.includes(origin + image));
			const count = await attempts();
			const coldHead = await get(image, 'HEAD');
			assert.equal(coldHead.headers.get('x-og-fallback'), '1');
			assert.equal(await coldHead.text(), '');
			assert.equal(await attempts(), count);
			const start = performance.now();
			const rendered = await get(image);
			const bytes = Buffer.from(await rendered.arrayBuffer());
			const elapsed = performance.now() - start;
			assert.equal(rendered.headers.get('content-type'), 'image/jpeg', JSON.stringify(calls));
			assert.equal(rendered.headers.get('cache-control'), 'no-store');
			const { format, width, height } = await sharp(bytes).metadata();
			assert.deepEqual([format, width, height], ['jpeg', 1200, 630]);
			if (output) {
				mkdirSync(output, { recursive: true });
				writeFileSync(resolve(output, `${kind}.jpg`), bytes);
			}
			assert.equal(await attempts(), count + 1);
			const warmStart = performance.now();
			assert.deepEqual(Buffer.from(await (await get(image)).arrayBuffer()), bytes);
			console.log(
				`${kind}: ${bytes.length} bytes, cold ${elapsed.toFixed(1)} ms, warm ${(performance.now() - warmStart).toFixed(1)} ms wall`
			);
			assert.equal(await attempts(), count + 1);
			const warmHead = await get(image, 'HEAD');
			assert.equal(warmHead.headers.get('content-type'), 'image/jpeg');
			assert.equal(await warmHead.text(), '');
			const conditional = { 'if-none-match': rendered.headers.get('etag') };
			assert.equal((await get(image, 'GET', conditional)).status, 304);
			data.labels = [{ val: '!no-unauthenticated' }];
			assert.equal((await get(image, 'GET', conditional)).status, 404);
			assert.equal((await get(image, 'HEAD')).status, 404);
			assert.match(await (await get(route)).text(), /og.png/);
			data.labels = [];
		}
		if (enabled) {
			assert.equal((await (await mf.getR2Bucket('OG_IMAGES')).list()).objects.length, 2);
			profile.description = 'New version over budget';
			const denied = await get(`/api/og/profile/${encodeURIComponent(did)}.jpg`);
			assert.equal(denied.headers.get('x-og-fallback'), '1');
			assert.equal(denied.headers.get('content-type'), 'image/png');
			assert.deepEqual(Buffer.from(await denied.arrayBuffer()), readFileSync('build/og.png'));
			assert.equal(await attempts(), 2);
			assert.equal(calls.filter((url) => art.has(url)).length, 3);
		}
	} finally {
		await mf.dispose();
	}
}
console.log('Local workerd cards passed');
