import { signedIn, waitForAuth } from '#lib/api.js';
import type { Page } from '#lib/state/pager.svelte.js';
import {
	atmosphereSourceKey,
	enabledAtmosphereKinds,
	fetchForYouSkeleton,
	type ForYouSkeletonEntry
} from './foryou.js';
import { hydrateAtmosphereBatch } from './hydrate.js';
import type { AtmosphereItem, AtmosphereSource } from './types.js';

export * from './types.js';
export { atmosphereSourceKey, enabledAtmosphereKinds };

const SKELETON_LIMIT = 25;
const SLICE_SIZE = 10;
const TARGET_ITEMS = 5;
const MAX_SLICES = 2;

export function atmospherePages(
	source: AtmosphereSource
): (cursor: string | undefined) => Promise<Page<AtmosphereItem>> {
	let buffer: ForYouSkeletonEntry[] = [];
	let upstreamCursor: string | undefined;
	let upstreamDone = false;
	const seenUris = new Set<string>();
	const seenLiveStreamers = new Set<string>();
	let step = 0;

	return async (cursor: string | undefined): Promise<Page<AtmosphereItem>> => {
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

		const items: AtmosphereItem[] = [];
		for (let slice = 0; slice < MAX_SLICES && items.length < TARGET_ITEMS; slice++) {
			if (!buffer.length) {
				if (upstreamDone) break;
				try {
					const page = await fetchForYouSkeleton({
						kinds,
						limit: SKELETON_LIMIT,
						cursor: upstreamCursor
					});
					buffer.push(...page.feed);
					if (!page.cursor || page.cursor === upstreamCursor || !page.feed.length) {
						upstreamDone = true;
						upstreamCursor = undefined;
					} else {
						upstreamCursor = page.cursor;
					}
				} catch {
					// Fail open so blended feeds fall back seamlessly to Bluesky posts.
					upstreamDone = true;
					upstreamCursor = undefined;
					if (!items.length) return { items: [], cursor: undefined };
					break;
				}
			}

			if (!buffer.length) break;
			const chunk = buffer.splice(0, SLICE_SIZE);
			const hydrated = await hydrateAtmosphereBatch(chunk, {
				kinds,
				seenUris,
				seenLiveStreamers
			});
			items.push(...hydrated);
		}

		const hasMore = buffer.length > 0 || !upstreamDone;
		return {
			items,
			cursor: hasMore ? String(++step) : undefined
		};
	};
}
