import * as TID from '@atcute/tid';
import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { noteLibrary } from './library.svelte.js';
import { ApiError, errorMessage, get, post } from '../api.js';
import { session } from './session.svelte.js';
import { incrementReplies } from './shadow.svelte.js';
import { toast } from './toast.svelte.js';

type PostView = AppBskyFeedDefs.PostView;
export type Publication = {
	did: string;
	post: PostView;
	record: Record<string, unknown>;
	rkey: string;
	replyTo?: PostView;
	status: 'sending' | 'failed' | 'sent';
	error?: string;
	onpost?: (uri: string) => void;
};

/** Session-only previews, not an offline queue. Failed sends require an explicit retry. */
export const publications = $state<{ items: Publication[] }>({ items: [] });
export const clearPublications = () => {
	publications.items = [];
};

const canonical = (value: unknown): string =>
	JSON.stringify(value, (_key, item) =>
		item && typeof item === 'object' && !Array.isArray(item)
			? Object.fromEntries(
					Object.keys(item)
						.sort()
						.map((key) => [key, item[key]])
				)
			: item
	);
const current = (entry: Publication) =>
	session.did === entry.did && publications.items.includes(entry);

export function publishText(options: {
	text: string;
	facets: unknown[];
	languages: string[];
	replyTo?: PostView;
	onpost?: (uri: string) => void;
}) {
	if (!session.did || !session.profile) return;
	const did = session.did;
	const rkey = TID.now();
	const createdAt = new Date().toISOString();
	const parent = options.replyTo;
	const ref = (post: PostView) => ({ uri: post.uri, cid: post.cid });
	const reply = parent
		? {
				root: (parent.record as { reply?: { root: unknown } }).reply?.root ?? ref(parent),
				parent: ref(parent)
			}
		: undefined;
	const record = {
		$type: 'app.bsky.feed.post',
		text: options.text,
		...(options.facets.length ? { facets: options.facets } : {}),
		...(options.languages.length ? { langs: options.languages.slice(0, 3) } : {}),
		...(reply ? { reply } : {}),
		createdAt
	};
	publications.items = [
		...publications.items,
		{
			did,
			rkey,
			record,
			replyTo: parent,
			status: 'sending',
			onpost: options.onpost,
			post: {
				$type: 'app.bsky.feed.defs#postView',
				uri: `at://${did}/app.bsky.feed.post/${rkey}`,
				cid: '',
				author: session.profile,
				record,
				indexedAt: createdAt,
				likeCount: 0,
				replyCount: 0,
				repostCount: 0,
				quoteCount: 0
			} as PostView
		}
	];
	const entry = publications.items.at(-1)!;
	void send(entry, false);
	return entry.post.uri;
}

async function existing(entry: Publication) {
	try {
		const record = await get('com.atproto.repo.getRecord', {
			repo: entry.did,
			collection: 'app.bsky.feed.post',
			rkey: entry.rkey
		});
		if (canonical(record.value) !== canonical(entry.record))
			throw new Error('Could not verify the existing post');
		return { uri: record.uri, cid: record.cid! };
	} catch (error) {
		if (error instanceof ApiError && error.error === 'RecordNotFound') return;
		throw error;
	}
}

async function send(entry: Publication, retry: boolean) {
	try {
		// Reuse the exact record key. A lost response must not make Retry create a duplicate.
		const found = retry ? await existing(entry) : undefined;
		if (!current(entry)) return;
		const result =
			found ??
			(await post('com.atproto.repo.createRecord', {
				repo: entry.did,
				collection: 'app.bsky.feed.post',
				rkey: entry.rkey,
				record: entry.record
			}));
		if (!current(entry)) return;
		entry.post = { ...entry.post, cid: result.cid };
		entry.status = 'sent';
		noteLibrary('posts', entry.post, true);
		if (entry.replyTo) incrementReplies(entry.replyTo);
		toast(entry.replyTo ? 'Reply sent' : 'Posted');
		// A view refresh failing must never turn a confirmed write back into a failed send.
		try {
			entry.onpost?.(entry.post.uri);
		} catch {
			/* The post is already confirmed. */
		}
	} catch (error) {
		if (!current(entry)) return;
		entry.status = 'failed';
		entry.error = errorMessage(error);
		toast('Post unconfirmed. Your text is kept on Home.');
	}
}

export function retryPublication(uri: string) {
	const entry = publications.items.find(
		(entry) => entry.post.uri === uri && entry.did === session.did
	);
	if (!entry || entry.status !== 'failed') return;
	entry.status = 'sending';
	entry.error = undefined;
	void send(entry, true);
}
export function discardPublication(uri: string) {
	publications.items = publications.items.filter(
		(entry) => entry.post.uri !== uri || entry.status !== 'failed'
	);
}
