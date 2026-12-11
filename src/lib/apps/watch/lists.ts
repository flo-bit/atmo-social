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
	reviewLists,
	unique,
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

/** How many reviews a page takes from its lists, before moderation leaves some out. */
const PAGE = 20;

/**
 * A merge and its pages, by number. A page is kept as its read, not its result: a second ask
 * while it is still loading (Try again after a refresh that failed) waits for the same read,
 * so one merge never runs two `next()` at once.
 */
type Run = { id: number; merged: Merged<Timed>; pages: Map<number, Promise<Timed[]>> };
/** Merges kept for cursors still in use: the list on screen, and one a refresh may replace. */
const KEPT = 3;

/** A page of a merge: the read already started for it, or a new one. A read that fails is dropped. */
function pageOf(run: Run, page: number, size: number): Promise<Timed[]> {
	let read = run.pages.get(page);
	if (!read) {
		const started = run.merged.next(size);
		started.catch(() => run.pages.get(page) === started && run.pages.delete(page));
		run.pages.set(page, started);
		read = started;
	}
	return read;
}

/**
 * A list read through `Merged`, as a Pager. The cursor names the merge and the page
 * (`<merge>:<page>`), and a merge keeps its pages, so asking for a page again (Try again, after
 * a failure) gives that same page. A first page, as a refresh asks for, starts a new merge, kept
 * only once that page is complete; the merge behind the list on screen stays until a newer one
 * is in. After a refresh that failed, Try again goes on with the list on screen.
 */
export function mergedPager(
	build: () => Promise<Merged<Timed>>,
	show: (found: Timed[]) => Promise<ReviewCardModel[]>,
	size = PAGE
): Pager<ReviewCardModel> {
	const runs = new Map<number, Run>();
	let ids = 0;
	return new Pager<ReviewCardModel>(
		async (cursor) => {
			let run: Run | undefined;
			let page = 0;
			if (cursor) {
				const [id, wanted] = cursor.split(':').map(Number);
				run = runs.get(id);
				// A merge no longer kept: that list has ended.
				if (!run || !Number.isInteger(wanted)) return { items: [] };
				page = wanted;
			} else run = { id: ++ids, merged: await build(), pages: new Map() };
			const found = await pageOf(run, page, size);
			const items = unique(await show(found), (review) => review.uri);
			if (!runs.has(run.id)) {
				runs.set(run.id, run);
				for (const id of runs.keys()) if (runs.size > KEPT) runs.delete(id);
			}
			const more = run.pages.has(page + 1) || !run.merged.done;
			return { items, cursor: more ? `${run.id}:${page + 1}` : undefined };
		},
		(review) => review.uri
	);
}

/** Recent written reviews of films and shows, everyone's. Per reader: moderation decides. */
export const recentReviews = () =>
	pager(`watch:recent:${session.did ?? ''}`, () => mergedPager(async () => reviewLists(), shown));

/**
 * The accounts the reader follows, newest first, from the copy of their repository on this
 * device (or their server, when the mirror does not have it). The copy is read once a session
 * (`repoRecords`): someone followed since then is asked about after a reload.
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
/** Most tiles for one person: one who added many titles at once does not fill the grid. */
export const PER_PERSON = 2;
/** Asked for per batch: more than are shown, as moderation and `PER_PERSON` leave some out. */
const ASKED = 36;
/** How long what friends did is shown again without asking: a visit asks 13 batches at most. */
export const FRIENDS_FRESH = 5 * 60_000;

/** Of the things friends did, newest first, at most `PER_PERSON` for each person. */
export function fewPerPerson<T extends { did: string }>(entries: T[], most = PER_PERSON): T[] {
	const counts = new Map<string, number>();
	return entries.filter((entry) => {
		const count = (counts.get(entry.did) ?? 0) + 1;
		counts.set(entry.did, count);
		return count <= most;
	});
}

/** What the people the reader follows did last; `null` when they follow nobody. */
export const friendActivity = (viewer: string) =>
	query(
		`watch:activity:${viewer}`,
		async (): Promise<FriendActivity[] | null> => {
			const dids = await follows(viewer);
			if (!dids.length) return null;
			const found = await activity(dids, ASKED);
			if (!found.length) return [];
			const authors = await loadAuthors(found.map((entry) => entry.did));
			const shown = listed(found, (entry) => entry.did, authors, session.moderation).map(
				({ item, author }) => ({ ...item, author })
			);
			return fewPerPerson(shown).slice(0, ACTIVITY);
		},
		{ fresh: FRIENDS_FRESH }
	);

/** The written reviews of the people the reader follows, newest first. */
export const friendsReviews = (viewer: string) =>
	pager(`watch:friends:${viewer}`, () =>
		// A first page starts over, with the follows as they are now.
		mergedPager(async () => friendReviews(await follows(viewer)), shown)
	);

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
	pager(`watch:reviews:${did}`, () =>
		mergedPager(
			async () => reviewLists(did),
			async (found) => found.map((entry) => entry.review)
		)
	);
