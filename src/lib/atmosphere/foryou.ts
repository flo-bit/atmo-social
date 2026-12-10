import { ApiError, get, requestAccount, signedIn, waitForAuth } from '#lib/api.js';
import { appEnabled } from '#lib/apps/index.js';
import { blog } from '#lib/apps/blog/index.js';
import { events } from '#lib/apps/events/index.js';
import { grain } from '#lib/apps/grain/index.js';
import { streamplace } from '#lib/apps/streamplace/index.js';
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
	'livestream'
];

const APP_BY_KIND = {
	blog,
	event: events,
	grain,
	livestream: streamplace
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
let rateLimitedUntil = 0;

export const forYouCooldownUntil = () => rateLimitedUntil;
export const resetForYouCooldown = () => {
	rateLimitedUntil = 0;
};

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
	let res: { feed?: unknown; cursor?: unknown } | undefined;
	try {
		res = (await get(
			'club.foryou.feed.getFeedSkeleton' as any,
			{
				nsid: nsids.join(','),
				limit,
				cursor
			},
			{ proxy: FOR_YOU_PROXY, signal }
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
