<script lang="ts">
	import { untrack } from 'svelte';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { navigating } from '$app/state';
	import { resume } from '#lib/state/ui.svelte.js';
	import { visibleAtmosphereItem } from '#lib/atmosphere/hydrate.js';
	import type { AtmosphereItem } from '#lib/atmosphere/types.js';
	import { feedPager, normalizeEntry, rowKey, type FeedItem, type FeedSource } from '#lib/feeds.js';
	import type { Feedback } from '#lib/feed-feedback.js';
	import { sourceLabel, type LocalFeedSource } from '#lib/local-feeds.js';
	import { leftOut } from '#lib/moderation.js';
	import { feedMeta, feedNames } from '#lib/state/feed-meta.svelte.js';
	import { profileHref, recordHref } from '#lib/util/uri.js';
	import { session } from '#lib/state/session.svelte.js';
	import { publications } from '#lib/state/publications.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import PublicationRow from './PublicationRow.svelte';
	import InfiniteList from '../InfiniteList.svelte';
	import AtmosphereRow from './AtmosphereRow.svelte';
	import PostItem from './PostItem.svelte';

	type PostView = AppBskyFeedDefs.PostView;
	let {
		source,
		empty = 'No posts yet',
		active = true,
		local = false
	}: {
		source: FeedSource;
		empty?: string;
		active?: boolean;
		local?: boolean;
	} = $props();

	let pager = $derived(feedPager(source));
	let following = $derived(source.type === 'following');
	let serverUris = $derived(
		new Set(
			pager.items.flatMap((raw) => {
				const entry = normalizeEntry(raw);
				return entry.kind === 'post' ? [entry.item.post.uri] : [];
			})
		)
	);
	let ownPosts = $derived(
		publications.items.filter((entry) => {
			if (entry.did !== session.did || (entry.status === 'sent' && serverUris.has(entry.post.uri)))
				return false;
			if (local) return !entry.replyTo || entry.status !== 'sent';
			return (
				source.type === 'author' &&
				source.actor === session.did &&
				(source.filter === 'posts_with_replies' ||
					(!entry.replyTo && source.filter === 'posts_and_author_threads'))
			);
		})
	);
	let localUris = $derived(new Set(ownPosts.map((entry) => entry.post.uri)));

	type Thread = { index: number; count: number };
	type Row =
		| {
				kind: 'post';
				key: string;
				item: FeedItem;
				parent?: PostView;
				replyTo?: PostView['author'];
				thread?: Thread;
				parentThread?: Thread;
		  }
		| {
				kind: 'atmosphere';
				key: string;
				item: AtmosphereItem;
		  };

	const isPost = (value: unknown): value is PostView =>
		(value as { $type?: string } | undefined)?.$type === 'app.bsky.feed.defs#postView';
	const followed = (author: PostView['author']) =>
		author.did === session.did || !!author.viewer?.following;

	/** Apply moderation and feed preferences, attach reply context, and drop duplicates. */
	let rows = $derived.by(() => {
		const prefs = session.prefs.feedView;
		const seen = new Set<string>();
		const out: Row[] = [];
		for (const raw of pager.items) {
			const entry = normalizeEntry(raw);
			if (entry.kind === 'atmosphere') {
				if (seen.has(entry.item.uri)) continue;
				const item = visibleAtmosphereItem(entry.item, session.moderation);
				if (!item) continue;
				seen.add(item.uri);
				out.push({ kind: 'atmosphere', key: item.uri, item });
				continue;
			}
			const { item } = entry;
			const { post, reason } = item;
			const repost = reason?.$type === 'app.bsky.feed.defs#reasonRepost';
			const parent = isPost(item.reply?.parent) ? item.reply.parent : undefined;
			const root = isPost(item.reply?.root) ? item.reply.root : undefined;
			const isReply = !!(post.record as { reply?: unknown }).reply;
			if (seen.has(post.uri) || localUris.has(post.uri)) continue;
			const author = profileState(post.author);
			if (source.type !== 'author' && (author.muted || author.blocking)) continue;
			const profileOf = source.type === 'author' ? source.actor : undefined;
			if (leftOut(post, session.moderation, profileOf)) continue;
			if (following || item.via?.type === 'following') {
				if (repost && prefs.hideReposts) continue;
				if (isReply && !repost) {
					if (prefs.hideReplies) continue;
					// Replies are only interesting when the viewer follows the conversation.
					if (
						prefs.hideRepliesByUnfollowed &&
						post.author.did !== session.did &&
						!(parent && followed(parent.author) && (!root || followed(root.author)))
					)
						continue;
				}
				if (prefs.hideQuotePosts && !repost) {
					const type = (post.embed as { $type?: string } | undefined)?.$type ?? '';
					if (type.startsWith('app.bsky.embed.record')) continue;
				}
			}
			seen.add(post.uri);
			const key = rowKey(item);
			const showParent =
				!repost &&
				parent &&
				!seen.has(parent.uri) &&
				!leftOut(parent, session.moderation, profileOf);
			if (showParent) seen.add(parent.uri);
			// Threads of one post are not worth numbering.
			const { opThreadPostIndex: index, opThreadPostCount: count } = item;
			const thread = index && count && count > 1 ? { index, count } : undefined;
			out.push({
				kind: 'post',
				key,
				item,
				parent: showParent ? parent : undefined,
				replyTo: !showParent && isReply ? parent?.author : undefined,
				thread,
				parentThread:
					thread && thread.index > 1 && parent?.author.did === post.author.did
						? { index: thread.index - 1, count: thread.count }
						: undefined
			});
		}
		return out;
	});

	// Building thirty rows at once takes longer than a frame or two. The rows that fit the
	// screen are shown first and the rest follow in the next frame; later pages come in a few
	// rows per frame, so reading on is not held up either. A screen that opens where it was
	// left needs the whole list at once to land on its place.
	const FIRST = 8;
	const STEP = 12;
	let budget = $state(
		untrack(() => (navigating.type === 'popstate' || resume.pending ? Infinity : FIRST))
	);
	let shown = $derived(budget >= rows.length ? rows : rows.slice(0, budget));
	$effect(() => {
		const count = rows.length;
		if (budget >= count) return;
		const frame = requestAnimationFrame(() => (budget = budget > FIRST ? budget + STEP : count));
		return () => cancelAnimationFrame(frame);
	});

	// A newer first page that arrives while a restored list is on screen waits for a refresh.
	$effect(() => {
		if (!active) return;
		const list = pager;
		list.shown = true;
		return () => (list.shown = false);
	});
	// A feed that stays mounted keeps its list, however many others are opened meanwhile.
	$effect(() => {
		const list = pager;
		list.held++;
		return () => void list.held--;
	});

	// In a mix, reports go to the feed the post was taken from.
	const feedbackFor = (item: FeedItem): Feedback | undefined => {
		const from = item.via ?? source;
		return from.type === 'feed'
			? { feed: from.uri, feedContext: item.feedContext, reqId: item.reqId }
			: undefined;
	};

	let names = $derived(feedNames());
	function sourceHref(from: LocalFeedSource): string | undefined {
		switch (from.type) {
			case 'feed':
			case 'list':
				return feedMeta[from.uri]?.href ?? recordHref(from.uri);
			case 'author':
				return profileHref(from.actor);
			case 'search':
				return `/search?q=${encodeURIComponent(from.q)}`;
		}
	}
	const viaOf = ({ via }: FeedItem) =>
		via && {
			label: sourceLabel(via, names).replace(/^a (feed|list)$/, '…'),
			href: sourceHref(via)
		};
</script>

{#each ownPosts as entry (entry.post.uri)}<PublicationRow {entry} />{/each}
<!-- Rows are derived from the pager; the list only drives pagination. -->
{#each shown as row (row.key)}
	{#if row.kind === 'atmosphere'}
		<!-- A previous Show click must not reveal a new warning. -->
		{#key row.item.warning}
			<AtmosphereRow item={row.item} />
		{/key}
	{:else if row.parent}
		<PostItem
			post={row.parent}
			lineBelow
			replyTo={row.item.reply?.grandparentAuthor}
			thread={row.parentThread}
			via={viaOf(row.item)}
		/>
		<PostItem post={row.item.post} lineAbove thread={row.thread} feedback={feedbackFor(row.item)} />
	{:else}
		<PostItem
			post={row.item.post}
			reason={row.item.reason}
			replyTo={row.replyTo}
			thread={row.thread}
			via={viaOf(row.item)}
			feedback={feedbackFor(row.item)}
		/>
	{/if}
{/each}
<!-- The end of the list is not near until all of it is there. -->
<InfiniteList {pager} empty={ownPosts.length ? '' : empty} active={active && shown === rows} />
