import { parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { Pager, pager, type Page } from '#lib/state/pager.svelte.js';

/**
 * Florian's mini-app store, apps.atmo.tools: its public lists of mini-apps,
 * Trending, Top (`listPopular`, by installs of all time) and New.
 * Asked from the reader's browser (the limit is per address), GET only, without cookies, and
 * kept in memory for the session. Nothing it sends is shown before the author's moderation
 * for this reader is known (`entry.ts`).
 */
export const STORE = 'https://apps.atmo.tools';
export type StoreList = 'trending' | 'popular' | 'new';
const METHODS: Record<StoreList, string> = {
	trending: 'tools.atmo.apps.listTrending',
	popular: 'tools.atmo.apps.listPopular',
	new: 'tools.atmo.apps.listNew'
};
/** Items a page. */
export const STORE_PAGE = 24;
const TIMEOUT = 8000;
/** As the lexicon has them. */
const MAX_CURSOR = 512;
const MAX_LABELS = 20;
export const STORE_DOWN = 'apps.atmo.tools is not answering right now';

/** A mini-app as the store lists it, after checking. A covered one has nothing of its own. */
export type StoreApp = {
	pointer: TilePointer;
	installs: number;
	createdAt?: string;
} & (
	| { covered: true; labels: string[] }
	| {
			covered: false;
			name: string;
			description?: string;
			/** Only pictures from Bluesky's image CDN are kept. */
			icon?: string;
			screenshot?: string;
	  }
);

const text = (value: unknown, max: number) => {
	if (typeof value !== 'string') return undefined;
	const line = value.replace(/\s+/g, ' ').trim();
	return line ? line.slice(0, max) : undefined;
};
const picture = (value: unknown) => {
	if (typeof value !== 'string' || value.length > 512) return undefined;
	try {
		const url = new URL(value);
		return url.origin === 'https://cdn.bsky.app' &&
			!url.username &&
			!url.password &&
			url.pathname.startsWith('/img/')
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
};

/**
 * One item of a list. Left out: one that names its mini-app by anything but its author's DID,
 * or whose author is not that DID. One with labels is covered, whatever else it came with.
 */
export function storeApp(item: unknown): StoreApp | null {
	if (!item || typeof item !== 'object') return null;
	const raw = item as Record<string, any>;
	const pointer = parseTilePointer({ uri: raw.uri, cid: raw.cid });
	if (!pointer || raw.author?.did !== pointer.did) return null;
	const installs =
		Number.isSafeInteger(raw.installs) && raw.installs > 0 ? (raw.installs as number) : 0;
	const createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : undefined;
	const labelled = Array.isArray(raw.labels) && raw.labels.length > 0;
	const labels = labelled
		? (raw.labels as unknown[])
				.slice(0, MAX_LABELS)
				.filter(
					(label): label is string =>
						typeof label === 'string' && label.length > 0 && label.length <= 128
				)
		: [];
	// Covered whatever the labels turn out to be: the store said a label covers it.
	if (raw.covered === true || labelled)
		return { pointer, installs, createdAt, covered: true, labels };
	return {
		pointer,
		installs,
		createdAt,
		covered: false,
		name: text(raw.name, 120) ?? text(raw.shortName, 40) ?? 'Mini-app',
		description: text(raw.description, 300),
		icon: picture(raw.icon),
		screenshot: picture(raw.screenshot)
	};
}

const kept = new Map<string, Promise<Page<StoreApp>>>();

/** One page of a list, kept for the session; a failure is not kept and can be asked again. */
export function storePage(
	list: StoreList,
	cursor?: string,
	fetcher: typeof fetch = fetch
): Promise<Page<StoreApp>> {
	const search = new URLSearchParams({ limit: String(STORE_PAGE) });
	if (cursor) search.set('cursor', cursor);
	const url = `${STORE}/xrpc/${METHODS[list]}?${search}`;
	let hit = kept.get(url);
	if (!hit) {
		const asked = (hit = (async () => {
			let response: Response;
			try {
				response = await fetcher(url, {
					credentials: 'omit',
					signal: AbortSignal.timeout(TIMEOUT)
				});
			} catch {
				throw new Error(STORE_DOWN);
			}
			if (!response.ok) throw new Error(STORE_DOWN);
			const body = (await response.json().catch(() => null)) as {
				apps?: unknown;
				cursor?: unknown;
			} | null;
			if (!body || !Array.isArray(body.apps)) throw new Error(STORE_DOWN);
			// No more than a page is taken, whatever is sent.
			const items = body.apps.slice(0, STORE_PAGE).flatMap((item) => storeApp(item) ?? []);
			const next =
				typeof body.cursor === 'string' &&
				body.cursor.length > 0 &&
				body.cursor.length <= MAX_CURSOR &&
				body.cursor !== cursor
					? body.cursor
					: undefined;
			// A page with nothing that can be listed ends the list, whatever cursor it sends, and
			// so does a cursor that leads back to the same page: no asking on and on.
			return { items, cursor: items.length ? next : undefined };
		})());
		if (kept.size > 200) kept.clear();
		kept.set(url, asked);
		asked.catch(() => kept.get(url) === asked && kept.delete(url));
	}
	return hit;
}

/** Forgets what was kept: for tests. */
export const forgetStore = () => kept.clear();

/** Trending, Top or New, a page at a time; the same list across visits of the page. */
export const storeList = (list: StoreList) =>
	pager(
		`tiles:store:${list}`,
		() =>
			new Pager<StoreApp>(
				(cursor) => storePage(list, cursor),
				(app) => app.pointer.uri
			)
	);
