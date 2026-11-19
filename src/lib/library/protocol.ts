import type { AppBskyFeedDefs } from '@atcute/bluesky';
import type { Source } from './doc.js';
import type { Change, Counts } from './index.js';

// What the page and the worker that keeps the posts say to each other.

export const DATABASE = 'atmo-social-library';
export const VERSION = 2;
/** `views` holds each post as it was last seen, for showing it before it is fetched again. */
export const STORES = ['docs', 'refs', 'gone', 'meta', 'views'] as const;
export const upgrade = (db: IDBDatabase) => {
	for (const store of STORES) if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
};
/** Everything stored for one account; keys begin with its DID. */
export const accountRange = (did: string) => IDBKeyRange.bound([did], [did, []]);

export type Listed = { uri: string; at: number; key?: string };
type PostView = AppBskyFeedDefs.PostView;
export type Request =
	| { type: 'open'; did: string }
	/** Whether this tab is the one that fetches. */
	| { type: 'lead'; on: boolean }
	/** A copy of the account's repository, to read its likes, posts and reposts from. */
	| { type: 'archive'; bytes: Uint8Array }
	/** Everything a collection holds, as of `taken`. */
	| { type: 'listing'; source: Source; items: Listed[]; taken: number }
	| { type: 'change'; change: Change }
	| { type: 'known'; source: Source; uris: string[] }
	/** A complete listing begun at `started`; what it lacks is dropped. */
	| { type: 'unlisted'; source: Source; uris: string[]; started: number }
	| { type: 'page'; source: Source; q: string; me: string; cursor?: string; limit: number }
	/** Posts that could not be shown; they are dropped if they no longer exist. */
	| { type: 'check'; uris: string[] }
	/** Posts as they are now, to keep for showing them at once another time. */
	| { type: 'views'; posts: PostView[] }
	| { type: 'meta'; name: string; value?: unknown };

export type Opened = { rev?: string };
export type PageResult = {
	uris: string[];
	/** Each post as it was last seen, where that has been kept. */
	views: (PostView | undefined)[];
	cursor?: string;
	done: boolean;
	waiting: boolean;
};
export type Progress = { counts: Counts; syncing: boolean };
export type FromWorker = { id: number; result?: unknown; error?: string } | { progress: Progress };
