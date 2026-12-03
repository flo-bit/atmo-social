import { loadTileCard, parseTilePointer, type TileCard } from '@atmo-dev/kit/tiles-data';

/**
 * `GET /api/tile-card?uri=at://<did>/ing.dasl.masl/<rkey>`: a mini-app's card (name,
 * description, a picture through the image CDN), read from the tile's own record here, on the
 * Worker, and never in a reader's browser. In a live chat every viewer asks for a card the moment
 * a message with a mini-app arrives: read from the browser, the author's DID host and server
 * would learn the address of everyone watching.
 *
 * The answer is a card, `null` with 404 when there is no such mini-app, `null` with 400 for an
 * address that does not name one by DID, and 502 when it could not be found out. Cards and
 * their absence are cached; failures are not. Moderation is the reader's, in the browser.
 */

/** How long a card is kept: on the Worker, and in the reader's browser. */
export const CARD_TTL = { edge: 3600, browser: 600 };
/** How long "no such mini-app" is kept, everywhere. */
export const MISSING_TTL = 300;
/** How long the author's servers get, together. */
const TIMEOUT = 5000;

export type CardCache = Pick<Cache, 'match' | 'put'>;

export type TileCardOptions = {
	/** For the requests to the DID directory and the author's server. */
	fetch?: typeof globalThis.fetch;
	/** The Worker's cache (`caches.default`); none in development. */
	cache?: CardCache;
	/** Keeps the Worker alive while the card is put into the cache. */
	waitUntil?: (promise: Promise<unknown>) => void;
};

const json = (body: unknown, status: number, cache: string) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache }
	});

/** Only what a card is: the words, a picture address and the author's DID. */
function plain(card: TileCard, did: string): TileCard {
	return {
		...(card.title ? { title: card.title } : {}),
		...(card.description ? { description: card.description } : {}),
		...(card.image ? { image: card.image } : {}),
		author: { did }
	};
}

export async function tileCardResponse(
	request: Request,
	{ fetch = globalThis.fetch, cache, waitUntil = () => {} }: TileCardOptions = {}
): Promise<Response> {
	if (request.method !== 'GET' && request.method !== 'HEAD')
		return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
	const url = new URL(request.url);
	const pointer = parseTilePointer(url.searchParams.get('uri'));
	if (!pointer) return json(null, 400, 'public, max-age=86400');

	// One entry a mini-app, whatever else the address carries.
	const key = new Request(`${url.origin}${url.pathname}?uri=${encodeURIComponent(pointer.uri)}`);
	const hit = await cache?.match(key).catch(() => undefined);
	if (hit) return hit;

	let card: TileCard | null;
	try {
		// The author's handle is the reader's to look up, with their moderation.
		card = await loadTileCard(pointer, { fetch, handle: false, timeout: TIMEOUT });
	} catch {
		return json(null, 502, 'no-store');
	}
	const response = card
		? json(
				plain(card, pointer.did),
				200,
				`public, max-age=${CARD_TTL.browser}, s-maxage=${CARD_TTL.edge}`
			)
		: json(null, 404, `public, max-age=${MISSING_TTL}`);
	if (cache) waitUntil(cache.put(key, response.clone()).catch(() => {}));
	return response;
}
