import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { errorMessage, get } from './api.js';
import type { Reply } from './components/post/ThreadTree.svelte';
import { shutOut } from './moderation.js';
import { THREAD_DEPTH } from './prefetch.js';
import { session } from './state/session.svelte.js';
import { currentPost, isDeleted, isReplyHidden } from './state/shadow.svelte.js';
import { toast } from './state/toast.svelte.js';
import type { ThreadView } from './state/ui.svelte.js';

type PostView = AppBskyFeedDefs.PostView;
export type ThreadNode = AppBskyFeedDefs.ThreadViewPost;

export const isThread = (node: unknown): node is ThreadNode =>
	(node as { $type?: string } | undefined)?.$type === 'app.bsky.feed.defs#threadViewPost';

export const postTime = (post: PostView) =>
	Date.parse((post.record as { createdAt?: string }).createdAt ?? post.indexedAt);

/** How many posts a conversation is read on by at a time in the linear view. */
const CHAIN = 5;

/**
 * The replies under a post, as `ThreadTree` draws them: for the thread page, and for the
 * comments under a blog post. Deleted replies, replies there is no way to show the reader
 * (blocked either way, hidden by a label, adult content while that is off) and, until asked
 * for, replies the thread's author hid are dropped; the rest are ordered by the
 * reader's setting, the author's and the reader's own first, and nested under the post they
 * answer or, in the linear view, followed straight down. Replies below the loaded depth are
 * fetched where they are asked for.
 */
export class ReplyTree {
	/** Replies the thread's author hid for everyone stay out until asked for. */
	showHidden = $state(false);
	/** Posts whose replies are being fetched. */
	readonly fetching = new SvelteSet<string>();
	readonly #fetched = new SvelteMap<string, unknown[]>();
	// Asked for as soon as the control that shows them is on screen, so a tap needs no wait.
	readonly #requests = new Map<string, Promise<unknown[]>>();
	/** How far each conversation has been read on, by its first reply. */
	readonly #lengths = new SvelteMap<string, number>();
	readonly #root: () => ThreadNode | undefined;
	readonly #view: () => ThreadView;

	constructor(root: () => ThreadNode | undefined, view: () => ThreadView) {
		this.#root = root;
		this.#view = view;
	}

	readonly #repliesOf = (node: ThreadNode): unknown[] | undefined =>
		this.#fetched.get(node.post.uri) ?? node.replies;

	// Replies that are never drawn (deleted, or no way to show them) are not counted, nor is
	// anything under them: the button must not promise what it cannot show.
	readonly #hiddenIn = (replies: unknown[] | undefined): number =>
		(replies ?? [])
			.filter(isThread)
			.reduce(
				(sum, r) =>
					sum +
					(isDeleted(r.post.uri) || shutOut(currentPost(r.post), session.moderation)
						? 0
						: isReplyHidden(r.post.uri)
							? 1
							: this.#hiddenIn(this.#repliesOf(r))),
				0
			);
	hiddenCount = $derived.by(() => {
		const root = this.#root();
		return root ? this.#hiddenIn(root.replies) : 0;
	});

	#ordered(replies: unknown[] | undefined, op: string): ThreadNode[] {
		const sort = session.prefs.threadSort;
		const visible = (replies ?? []).filter(isThread).filter(
			(r) =>
				!isDeleted(r.post.uri) &&
				(this.showHidden || !isReplyHidden(r.post.uri)) &&
				// Left out with everything below it; what is only covered stays (`replyUi`).
				!shutOut(currentPost(r.post), session.moderation)
		);
		const rank = (r: ThreadNode) =>
			r.post.author.did === op ? 0 : r.post.author.did === session.did ? 1 : 2;
		return visible.sort((a, b) => {
			if (rank(a) !== rank(b)) return rank(a) - rank(b);
			if (sort === 'oldest') return postTime(a.post) - postTime(b.post);
			if (sort === 'newest') return postTime(b.post) - postTime(a.post);
			return (
				(b.post.likeCount ?? 0) - (a.post.likeCount ?? 0) || postTime(a.post) - postTime(b.post)
			);
		});
	}

	/** Replies nested under the post they answer. */
	#nest(replies: unknown[] | undefined, op: string): Reply[] {
		return this.#ordered(replies, op).map((node) => {
			const loaded = this.#repliesOf(node);
			const nested = loaded && this.#nest(loaded, op);
			return {
				uri: node.post.uri,
				post: node.post,
				replies: nested,
				fork: (nested?.length ?? 0) > 1
			};
		});
	}
	nested = $derived.by(() => {
		const root = this.#root();
		return root ? this.#nest(root.replies, root.post.author.did) : [];
	});
	/** The two views only differ once some reply has been answered more than once. */
	forked = $derived(forks(this.nested));
	linear = $derived.by(() => this.forked && this.#view() === 'linear');
	/** What `ThreadTree` is given. */
	tree = $derived(
		this.linear
			? this.nested.map((reply) => straight(reply, this.#lengths.get(reply.uri) ?? CHAIN))
			: this.nested
	);

	#preloadReplies(post: PostView): Promise<unknown[]> {
		let request = this.#requests.get(post.uri);
		if (!request) {
			request = get('app.bsky.feed.getPostThread', {
				uri: post.uri,
				depth: THREAD_DEPTH,
				parentHeight: 0
			}).then((r) => (isThread(r.thread) ? (r.thread.replies ?? []) : []));
			this.#requests.set(post.uri, request);
			// A failure is reported, and tried again, when the replies are asked for.
			request.catch(() => this.#requests.delete(post.uri));
		}
		return request;
	}
	async #loadReplies(post: PostView) {
		if (this.#fetched.has(post.uri) || this.fetching.has(post.uri)) return;
		this.fetching.add(post.uri);
		try {
			this.#fetched.set(post.uri, await this.#preloadReplies(post));
		} catch (e) {
			toast(errorMessage(e));
		} finally {
			this.fetching.delete(post.uri);
		}
	}

	/** Where a post sits in the conversation below a top-level reply. */
	#place(uri: string) {
		for (const top of this.nested) {
			let length = 1;
			for (let node: Reply | undefined = top; node; node = node.replies?.[0], length++)
				if (node.uri === uri) return { top, node, length };
		}
	}

	/** Show the replies of a post that came without them. */
	readonly more = async (post: PostView) => {
		const at = this.linear && this.#place(post.uri);
		if (!at) return this.#loadReplies(post);
		// What is already here may stop short of a full stretch; fetch the rest first.
		const gap = missing(at.node);
		if (gap) await this.#loadReplies(gap);
		this.#lengths.set(at.top.uri, at.length + CHAIN);
	};
	/** Fetch them ahead, once the control that shows them is on screen. */
	readonly preload = (post: PostView) => {
		const at = this.linear && this.#place(post.uri);
		const gap = at ? missing(at.node) : post;
		if (gap) void this.#preloadReplies(gap);
	};
}

const forks = (replies: Reply[]): boolean =>
	replies.some((reply) => reply.fork || forks(reply.replies ?? []));

/** A reply followed by the first answer at each step, as far as it has been read. */
function straight(reply: Reply, limit: number): Reply {
	const next = reply.replies?.[0];
	if (next && limit > 1) return { ...reply, fork: false, replies: [straight(next, limit - 1)] };
	// The conversation goes on; the rest is shown in place when asked for.
	return {
		...reply,
		fork: false,
		replies: next ? undefined : reply.replies,
		more: next && (reply.post.replyCount || reply.replies!.length)
	};
}

/** The post whose replies are missing from the next stretch of a conversation, if any. */
function missing(node: Reply): PostView | undefined {
	let end = node;
	let left = CHAIN;
	for (; end.replies?.[0] && left > 0; left--) end = end.replies[0];
	return left > 0 && !end.replies && end.post.replyCount ? end.post : undefined;
}
