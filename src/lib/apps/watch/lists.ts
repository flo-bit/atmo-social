import {
	mediaKey,
	type MediaSummary,
	type ReviewCardModel,
	type WatchActor
} from '@atmo-dev/kit/watch-data';
import { repoRecords } from '#lib/pages/data.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import { query } from '#lib/state/query.svelte.js';
import { session } from '#lib/state/session.svelte.js';
import { loadAuthors } from '../blog/author.js';
import {
	MAX_FOLLOWS,
	activity,
	followedDids,
	friendReviews,
	reviewPage,
	watchedPage,
	watchlistPage,
	type Activity,
	type Merged,
	type Timed,
	type Watched
} from './api.js';
import { listed } from './moderation.js';

// The lists the app shows, kept across navigation (`pager`, `query`). Lists of other people's
// reviews and logs show only those the reader's moderation lets through.

/** Reviews whose authors a list may show, named as the app view names them. */
async function shown(found: Timed[]): Promise<ReviewCardModel[]> {
	if (!found.length) return [];
	const authors = await loadAuthors(found.map((entry) => entry.review.author.did));
	return listed(found, (entry) => entry.review.author.did, authors, session.moderation).map(
		({ item, author }) => ({ ...item.review, author })
	);
}

/** Recent written reviews of films and shows, everyone's. Per reader: moderation decides. */
export const recentReviews = () =>
	pager(
		`watch:recent:${session.did ?? ''}`,
		() =>
			new Pager<ReviewCardModel>(
				async (cursor) => {
					const page = await reviewPage(cursor);
					return { items: await shown(page.items), cursor: page.cursor };
				},
				(review) => review.uri
			)
	);

/**
 * The accounts the reader follows, newest first, from the copy of their repository on this
 * device (or their server, when the mirror does not have it).
 */
export async function follows(viewer: string): Promise<string[]> {
	const records = await repoRecords<{ subject?: unknown }>(viewer, 'app.bsky.graph.follow', {
		max: MAX_FOLLOWS
	});
	return followedDids(records, viewer);
}

export type FriendActivity = Activity & { author: WatchActor };
/** How many of the newest things friends did are shown. */
export const ACTIVITY = 12;

/** What the people the reader follows did last; `null` when they follow nobody. */
export const friendActivity = (viewer: string) =>
	query(`watch:activity:${viewer}`, async (): Promise<FriendActivity[] | null> => {
		const dids = await follows(viewer);
		if (!dids.length) return null;
		// Some may be left out; more are asked for than are shown.
		const found = await activity(dids, ACTIVITY * 2);
		if (!found.length) return [];
		const authors = await loadAuthors(found.map((entry) => entry.did));
		return listed(found, (entry) => entry.did, authors, session.moderation)
			.slice(0, ACTIVITY)
			.map(({ item, author }) => ({ ...item, author }));
	});

/** How many of friends' reviews a page holds, before moderation leaves some out. */
const FRIENDS_PAGE = 20;

/** The written reviews of the people the reader follows, newest first. */
export const friendsReviews = (viewer: string) =>
	pager(`watch:friends:${viewer}`, () => {
		let merged: Merged<Timed> | undefined;
		let page = 0;
		// Taken from the lists but not shown yet: their authors could not be looked up.
		let held: Timed[] | undefined;
		return new Pager<ReviewCardModel>(
			async (cursor) => {
				// The first page starts over, with the follows as they are now.
				if (!cursor || !merged) {
					merged = friendReviews(await follows(viewer));
					page = 0;
					held = undefined;
				}
				const found = (held ??= await merged.next(FRIENDS_PAGE));
				const items = await shown(found);
				held = undefined;
				return { items, cursor: merged.done ? undefined : String(++page) };
			},
			(review) => review.uri
		);
	});

/** What an account watched, latest first, with its ratings. */
export const watchedList = (did: string) =>
	pager(
		`watch:watched:${did}`,
		() => new Pager<Watched>((cursor) => watchedPage(did, cursor), mediaKey)
	);

/** An account's watchlist, newest first. */
export const watchlistList = (did: string) =>
	pager(
		`watch:watchlist:${did}`,
		() => new Pager<MediaSummary>((cursor) => watchlistPage(did, cursor), mediaKey)
	);

/**
 * An account's written reviews, newest first. Shown on its own profile, which has the account's
 * moderation already: its name and picture are the profile's.
 */
export const accountReviews = (did: string) =>
	pager(
		`watch:reviews:${did}`,
		() =>
			new Pager<ReviewCardModel>(
				async (cursor) => {
					const page = await reviewPage(cursor, { actor: did });
					return { items: page.items.map((entry) => entry.review), cursor: page.cursor };
				},
				(review) => review.uri
			)
	);
