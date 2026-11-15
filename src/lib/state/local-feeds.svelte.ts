import * as TID from '@atcute/tid';
import { normaliseLocalFeed, type LocalFeed } from '../local-feeds.js';

const KEY = 'atmo-social:local-feeds';

function read(): LocalFeed[] {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]') as LocalFeed[];
		return stored.flatMap((feed) => {
			try {
				return [{ ...normaliseLocalFeed(feed), id: String(feed.id), rev: Number(feed.rev) || 0 }];
			} catch {
				return [];
			}
		});
	} catch {
		return [];
	}
}

/** Feeds made on this device. They stay in this browser and are not part of the account. */
export const localFeeds = $state<{ items: LocalFeed[] }>({
	items: typeof localStorage === 'undefined' ? [] : read()
});

const store = () => localStorage.setItem(KEY, JSON.stringify(localFeeds.items));

/** The tab a device feed has on the home screen. */
export const localFeedTab = (id: string) => `local:${id}`;

/** Adds a feed, or replaces the one with the same id. Throws when the feed is not valid. */
export function saveLocalFeed(input: unknown): LocalFeed {
	const id = (input as { id?: unknown })?.id;
	const existing = typeof id === 'string' && localFeeds.items.find((feed) => feed.id === id);
	const feed: LocalFeed = {
		...normaliseLocalFeed(input),
		id: existing ? existing.id : TID.now(),
		rev: Date.now()
	};
	localFeeds.items = existing
		? localFeeds.items.map((other) => (other === existing ? feed : other))
		: [...localFeeds.items, feed];
	store();
	return feed;
}

export function removeLocalFeed(id: string) {
	localFeeds.items = localFeeds.items.filter((feed) => feed.id !== id);
	store();
}
