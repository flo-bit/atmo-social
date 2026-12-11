import { ApiError, get, requestAccount, signedIn, waitForAuth } from '#lib/api.js';
import { appEnabled } from '#lib/apps/index.js';
import { blog } from '#lib/apps/blog/index.js';
import { events } from '#lib/apps/events/index.js';
import { grain } from '#lib/apps/grain/index.js';
import { streamplace } from '#lib/apps/streamplace/index.js';
import { tangled } from '#lib/apps/tangled/index.js';
import { watch } from '#lib/apps/watch/index.js';
import { session } from '#lib/state/session.svelte.js';
import {
	ATMOSPHERE_COLLECTIONS,
	FOR_YOU_PROXY,
	type AtmosphereKind,
	type AtmosphereSource
} from './types.js';

export const ALL_ATMOSPHERE_KINDS: readonly AtmosphereKind[] = [
	'blog',
	'event',
	'grain',
	'livestream',
	'review',
	'repo'
];

const APP_BY_KIND = {
	blog,
	event: events,
	grain,
	livestream: streamplace,
	review: watch,
	repo: tangled
} as const;

export function enabledAtmosphereKinds(kinds?: readonly AtmosphereKind[]): AtmosphereKind[] {
	const wanted = kinds ? new Set(kinds) : null;
	return ALL_ATMOSPHERE_KINDS.filter(
		(kind) => (!wanted || wanted.has(kind)) && appEnabled(APP_BY_KIND[kind])
	);
}

export function atmosphereSourceKey(source: AtmosphereSource): string {
	const account = session.did ?? requestAccount() ?? '';
	return `atmo:${source.provider}:${enabledAtmosphereKinds(source.kinds).join(',')}:${account}`;
}

export type ForYouSkeletonEntry = {
	record: string;
	feedContext?: string;
};

export type ForYouSkeletonPage = {
	feed: ForYouSkeletonEntry[];
	cursor?: string;
};

const DEFAULT_LIMIT = 24;
const DEFAULT_RETRY_AFTER = 30_000;
/** The least time between two requests to foryou.club. */
export const MIN_GAP = 1000;
/** How long one request to foryou.club may take once it is sent. */
export const REQUEST_TIMEOUT = 3000;
let rateLimitedUntil = 0;
/** When the next request may start; each one claims its slot before it waits. */
let nextSlot = 0;

export const forYouCooldownUntil = () => rateLimitedUntil;
export const resetForYouCooldown = () => {
	rateLimitedUntil = 0;
	nextSlot = 0;
};

/** Waits for this request's turn, `MIN_GAP` after the one before. */
function turn(signal?: AbortSignal): Promise<void> {
	const now = Date.now();
	const at = Math.max(now, nextSlot);
	nextSlot = at + MIN_GAP;
	if (at <= now) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const timer = setTimeout(resolve, at - now);
		signal?.addEventListener(
			'abort',
			() => {
				clearTimeout(timer);
				reject(signal.reason);
			},
			{ once: true }
		);
	});
}

export async function fetchForYouSkeleton({
	kinds,
	limit = DEFAULT_LIMIT,
	cursor,
	signal
}: {
	kinds: readonly AtmosphereKind[];
	limit?: number;
	cursor?: string;
	signal?: AbortSignal;
}): Promise<ForYouSkeletonPage> {
	await waitForAuth();
	if (!signedIn() || kinds.length === 0 || Date.now() < rateLimitedUntil) {
		return { feed: [], cursor: undefined };
	}
	const nsids = [...new Set(kinds.map((kind) => ATMOSPHERE_COLLECTIONS[kind]))];
	const viewer = requestAccount();
	await turn(signal);
	if (!signedIn() || requestAccount() !== viewer || Date.now() < rateLimitedUntil)
		return { feed: [], cursor: undefined };
	const timeout = AbortSignal.timeout(REQUEST_TIMEOUT);
	let res: { feed?: unknown; cursor?: unknown } | undefined;
	try {
		res = (await get(
			'club.foryou.feed.getFeedSkeleton' as any,
			{
				nsid: nsids.join(','),
				limit,
				cursor
			},
			{ proxy: FOR_YOU_PROXY, signal: signal ? AbortSignal.any([signal, timeout]) : timeout }
		)) as { feed?: unknown; cursor?: unknown } | undefined;
	} catch (error) {
		if (error instanceof ApiError && error.status === 429) {
			rateLimitedUntil = Date.now() + Math.max(error.retryAfter ?? DEFAULT_RETRY_AFTER, 1000);
		}
		throw error;
	}

	const feed: ForYouSkeletonEntry[] = Array.isArray(res?.feed)
		? res.feed.flatMap((entry) => {
				if (!entry || typeof entry !== 'object') return [];
				const { record, feedContext } = entry as { record?: unknown; feedContext?: unknown };
				if (typeof record !== 'string' || !record) return [];
				return [
					{
						record,
						...(typeof feedContext === 'string' && feedContext ? { feedContext } : {})
					}
				];
			})
		: [];
	const nextCursor = typeof res?.cursor === 'string' && res.cursor ? res.cursor : undefined;
	return { feed, cursor: nextCursor };
}
