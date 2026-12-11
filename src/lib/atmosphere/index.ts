import { signedIn, waitForAuth } from '#lib/api.js';
import type { Page } from '#lib/state/pager.svelte.js';
import {
	atmosphereSourceKey,
	enabledAtmosphereKinds,
	fetchForYouSkeleton,
	type ForYouSkeletonEntry
} from './foryou.js';
import { hydrateAtmosphereBatch } from './hydrate.js';
import { isSeen } from './seen.js';
import type { AtmosphereItem, AtmosphereSource } from './types.js';

export * from './types.js';
export { atmosphereSourceKey, enabledAtmosphereKinds };

const SKELETON_LIMIT = 25;
const SLICE_SIZE = 10;
const TARGET_ITEMS = 5;
const MAX_SLICES = 2;
/** More skeleton pages read for one page when most of what came was seen already. */
const EXTRA_READS = 2;

export function atmospherePages(
	source: AtmosphereSource,
	signal?: AbortSignal
): (cursor: string | undefined) => Promise<Page<AtmosphereItem>> {
	let buffer: ForYouSkeletonEntry[] = [];
	let upstreamCursor: string | undefined;
	let upstreamDone = false;
	const seenUris = new Set<string>();
	const seenLiveStreamers = new Set<string>();
	let step = 0;
	const key = atmosphereSourceKey(source);
	const stale = () => signal?.aborted || !signedIn() || key !== atmosphereSourceKey(source);

	return async (cursor: string | undefined): Promise<Page<AtmosphereItem>> => {
		if (signal?.aborted) return { items: [] };
		await waitForAuth();
		const kinds = enabledAtmosphereKinds(source.kinds);
		if (!signedIn() || !kinds.length) {
			return { items: [], cursor: undefined };
		}

		if (cursor === undefined) {
			buffer = [];
			upstreamCursor = undefined;
			upstreamDone = false;
			seenUris.clear();
			seenLiveStreamers.clear();
			step = 0;
		}

		if (stale()) return { items: [] };
		const items: AtmosphereItem[] = [];
		let reads = 0;
		for (let slice = 0; slice < MAX_SLICES && items.length < TARGET_ITEMS; slice++) {
			if (!buffer.length) {
				if (upstreamDone) break;
				try {
					// Items the reader has seen are left out. When they make up most of a page,
					// a few more pages are read before giving up.
					while (!upstreamDone && reads <= EXTRA_READS) {
						reads++;
						const page = await fetchForYouSkeleton({
							kinds,
							limit: SKELETON_LIMIT,
							signal,
							cursor: upstreamCursor
						});
						if (stale()) return { items: [] };
						const unseen = page.feed.filter((entry) => !isSeen(entry.record));
						buffer.push(...unseen);
						if (!page.cursor || page.cursor === upstreamCursor || !page.feed.length) {
							upstreamDone = true;
							upstreamCursor = undefined;
						} else {
							upstreamCursor = page.cursor;
						}
						if (unseen.length * 2 >= page.feed.length) break;
					}
				} catch {
					if (stale()) return { items: [] };
					// Fail open so blended feeds fall back seamlessly to Bluesky posts.
					upstreamDone = true;
					upstreamCursor = undefined;
					if (!items.length && !buffer.length) return { items: [], cursor: undefined };
				}
			}

			if (!buffer.length) break;
			const chunk = buffer.splice(0, SLICE_SIZE);
			const hydrated = await hydrateAtmosphereBatch(chunk, {
				signal,
				kinds,
				seenUris,
				seenLiveStreamers
			});
			if (stale()) return { items: [] };
			items.push(...hydrated);
		}

		const hasMore = buffer.length > 0 || !upstreamDone;
		return {
			items,
			cursor: hasMore ? String(++step) : undefined
		};
	};
}
