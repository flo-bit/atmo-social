/**
 * `GET /api/image?url=https://cdn.bsky.app/img/feed_thumbnail/plain/<did>/<cid>@jpeg`: a post
 * image from the Bluesky CDN, passed through unchanged from this origin. The CDN sends no CORS
 * headers, so a page cannot read its pixels; the 3D view (`src/lib/parallax/`) has to, to
 * estimate depth. Only post images (feed thumbnails and full sizes) are passed through, so this
 * is no open proxy. Readers' addresses stay with this Worker, as they do with the CDN.
 */

/** A week, as the CDN keeps them; an image under one address never changes. */
const TTL = 604800;
const ALLOWED =
	/^https:\/\/cdn\.bsky\.app\/img\/(feed_thumbnail|feed_fullsize)\/plain\/did:[a-z0-9]+:[a-zA-Z0-9._:-]+\/[a-z0-9]+(@(jpeg|png|webp))?$/;

/** The CDN address an `/api/image` request names, if it is a post image. */
export function postImageUrl(request: Request): string | undefined {
	const value = new URL(request.url).searchParams.get('url');
	return value && ALLOWED.test(value) ? value : undefined;
}

export type ImageCache = Pick<Cache, 'match' | 'put'>;

export async function imageResponse(
	request: Request,
	{
		fetch = globalThis.fetch,
		cache,
		waitUntil = () => {}
	}: {
		fetch?: typeof globalThis.fetch;
		cache?: ImageCache;
		waitUntil?: (promise: Promise<unknown>) => void;
	} = {}
): Promise<Response> {
	if (request.method !== 'GET' && request.method !== 'HEAD')
		return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
	const source = postImageUrl(request);
	if (!source) return new Response(null, { status: 400 });
	const url = new URL(request.url);
	const key = new Request(`${url.origin}${url.pathname}?url=${encodeURIComponent(source)}`);
	const hit = await cache?.match(key).catch(() => undefined);
	if (hit) return hit;

	let upstream: Response;
	try {
		// Workers have no `redirect: 'error'`; a redirect is not `ok`, so it is refused below.
		upstream = await fetch(source, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
	} catch {
		return new Response(null, { status: 502, headers: { 'cache-control': 'no-store' } });
	}
	const type = upstream.headers.get('content-type') ?? '';
	if (!upstream.ok || !/^image\/(jpeg|png|webp|gif|avif)$/.test(type))
		return new Response(null, {
			status: upstream.status === 404 ? 404 : 502,
			headers: { 'cache-control': 'no-store' }
		});
	const response = new Response(upstream.body, {
		headers: {
			'content-type': type,
			'cache-control': `public, max-age=${TTL}, immutable`,
			'x-content-type-options': 'nosniff',
			// For this app only, not a free mirror of the CDN for other sites.
			'cross-origin-resource-policy': 'same-origin',
			'content-security-policy': "default-src 'none'; sandbox"
		}
	});
	if (cache) waitUntil(cache.put(key, response.clone()).catch(() => {}));
	return response;
}
