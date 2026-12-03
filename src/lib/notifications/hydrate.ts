import type { ModerationOptions } from '@atcute/bluesky-moderation';
import { postUi, profileUi } from '../moderation.js';
import type { PostView } from '../types.js';
import { recordHref } from '../util/uri.js';
import { POST_KINDS, type Group, type Raw } from './group.js';

export type NotificationItem = Omit<Group, 'posts' | 'target'> & {
	/** Changes when the row does. */
	id: string;
	/** How many posts the row is about, loaded or not. */
	postCount: number;
	posts: PostView[];
	/** The post a row is about when it could not be loaded, so the row still leads to it. */
	uri?: string;
	target?: { name?: string; href?: string };
};

/** What was looked up for a page of rows. */
export type Lookup = {
	posts: ReadonlyMap<string, PostView>;
	/** Posts asked for whose request failed: not known to be gone, only not loaded. */
	failed: ReadonlySet<string>;
	/** Names of starter packs and feeds. */
	names: ReadonlyMap<string, string>;
};

/**
 * Whether a notification's author gets a row. An account the reader's settings leave out of
 * lists is shown all the same when the reader follows it, unless there is no way past what
 * hides it (`!hide`, a takedown), which following does not undo.
 */
export function visible(n: Raw, options: ModerationOptions): boolean {
	const ui = profileUi(n.author, 'list', options);
	if (!ui.filters.length) return true;
	return !!n.author.viewer?.following && !ui.noOverride;
}

/**
 * Whether someone else's post stays out of the list, as it would stay out of a feed. A reply,
 * mention or quote from someone followed is kept (and covered where the feed would cover it).
 * A post alert is not: an alert is on for accounts that are followed, so that exception
 * would let every muted word through.
 */
function dropped(
	post: PostView,
	kind: Group['kind'],
	followed: boolean,
	options: ModerationOptions
) {
	const ui = postUi(post, 'list', options);
	if (!ui.filters.length) return false;
	return ui.noOverride || !followed || kind === 'subscribed-post';
}

/**
 * Put rows and what was looked up for them together. `complete` is false when a post could
 * not be loaded: such a row is kept without its post, and the page must not count as seen.
 */
export function assemble(
	rows: readonly Group[],
	lookup: Lookup,
	options: ModerationOptions
): { items: NotificationItem[]; complete: boolean } {
	let complete = true;
	const items = rows.flatMap((row): NotificationItem[] => {
		const theirs = POST_KINDS.includes(row.kind);
		const followed = !!row.authors[0].viewer?.following;
		const unloaded = row.posts.filter((uri) => lookup.failed.has(uri));
		if (unloaded.length) complete = false;
		const found = row.posts
			.flatMap((uri) => lookup.posts.get(uri) ?? [])
			.filter((post) => !theirs || !dropped(post, row.kind, followed, options));
		// A reply deleted since, or one the reader's settings leave out, has nothing to show.
		// One that only failed to load keeps its row.
		if (theirs && !found.length && !unloaded.length) return [];
		const postCount = theirs ? found.length + unloaded.length : row.posts.length;
		return [
			{
				key: row.key,
				kind: row.kind,
				unread: row.unread,
				at: row.at,
				authors: row.authors,
				id: `${row.key}|${row.authors.length}|${postCount}|${found.length}|${row.unread}`,
				postCount,
				posts: found,
				uri: found.length ? undefined : unloaded[0],
				target: row.target
					? { name: lookup.names.get(row.target) || undefined, href: recordHref(row.target) }
					: undefined
			}
		];
	});
	return { items, complete };
}

/** A row as it is once it has been seen. */
export function seen(item: NotificationItem): NotificationItem {
	if (!item.unread) return item;
	return { ...item, unread: false, id: item.id.replace(/\|true$/, '|false') };
}
