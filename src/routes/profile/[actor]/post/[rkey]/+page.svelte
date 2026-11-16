<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { navigating, page } from '$app/state';
	import { Button, Icon, NestedComments, type PostData } from '@atmo-dev/kit';
	import { ChevronDown } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import Menu from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostAnchor from '#lib/components/post/PostAnchor.svelte';
	import PostActions from '#lib/components/post/PostActions.svelte';
	import PostItem from '#lib/components/post/PostItem.svelte';
	import ThreadReply from '#lib/components/post/ThreadReply.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { postUi, profileUi } from '#lib/moderation.js';
	import { seededPost, THREAD_DEPTH, threadQuery } from '#lib/prefetch.js';
	import { setPref, type ThreadSort } from '#lib/state/prefs.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { isDeleted } from '#lib/state/shadow.svelte.js';
	import { publications } from '#lib/state/publications.svelte.js';
	import PublicationRow from '#lib/components/post/PublicationRow.svelte';
	import { toast } from '#lib/state/toast.svelte.js';
	import { chromeNavigated, compose, saveSettings, settings } from '#lib/state/ui.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { atUri, postHref, profileHref } from '#lib/util/uri.js';

	type PostView = AppBskyFeedDefs.PostView;
	type ThreadPost = AppBskyFeedDefs.ThreadViewPost;

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let uri = $derived(atUri(actor, 'app.bsky.feed.post', rkey));
	let thread = $derived(query(...threadQuery(actor, rkey)));
	// The post as last seen in a list, shown until the thread arrives.
	let seed = $derived(seededPost(actor, rkey));

	const isThread = (node: unknown): node is ThreadPost =>
		(node as { $type?: string } | undefined)?.$type === 'app.bsky.feed.defs#threadViewPost';

	let root = $derived(thread.data && isThread(thread.data.thread) ? thread.data.thread : undefined);
	let unavailable = $derived(
		thread.data && !root
			? thread.data.thread.$type === 'app.bsky.feed.defs#blockedPost'
				? 'This post is from a blocked account.'
				: 'Post not found.'
			: null
	);

	let focused = $derived(unavailable ? undefined : (root?.post ?? seed));

	// Ancestors, oldest first. A missing or blocked ancestor ends the chain with a note.
	let parents = $derived.by(() => {
		const posts: PostView[] = [];
		let gap = false;
		let node: unknown = root?.parent;
		while (node) {
			if (!isThread(node)) {
				gap = true;
				break;
			}
			posts.unshift(node.post);
			node = node.parent;
		}
		return { posts, gap };
	});

	let sort = $derived(session.prefs.threadSort);
	const time = (p: PostView) =>
		Date.parse((p.record as { createdAt?: string }).createdAt ?? p.indexedAt);

	/**
	 * Positions in the author's own thread. The service numbers the focused post and those
	 * above it; the rest of the thread below is the author's earliest reply at each step.
	 */
	let numbers = $derived.by(() => {
		const known = thread.data?.numbers ?? {};
		const from = root && known[root.post.uri];
		if (!root || !from) return known;
		const out = { ...known };
		let node: ThreadPost | undefined = root;
		for (let index = from.index + 1; node && index <= from.count; index++) {
			const author: string = node.post.author.did;
			const replies: ThreadPost[] = ((node.replies ?? []) as unknown[]).filter(isThread);
			node = replies
				.filter((reply) => reply.post.author.did === author)
				.sort((a, b) => time(a.post) - time(b.post))[0];
			if (node) out[node.post.uri] = { index, count: from.count };
		}
		return out;
	});

	function ordered(replies: unknown[] | undefined, op: string): ThreadPost[] {
		const visible = (replies ?? [])
			.filter(isThread)
			.filter(
				(r) => !isDeleted(r.post.uri) && !postUi(r.post, 'view', session.moderation).filters.length
			);
		const rank = (r: ThreadPost) =>
			r.post.author.did === op ? 0 : r.post.author.did === session.did ? 1 : 2;
		return visible.sort((a, b) => {
			if (rank(a) !== rank(b)) return rank(a) - rank(b);
			if (sort === 'oldest') return time(a.post) - time(b.post);
			if (sort === 'newest') return time(b.post) - time(a.post);
			return (b.post.likeCount ?? 0) - (a.post.likeCount ?? 0) || time(a.post) - time(b.post);
		});
	}

	type Reply = PostData & { view: PostView; replies?: Reply[] };
	/** Replies nested under the post they answer. */
	function nest(replies: unknown[] | undefined, op: string, level = 1): Reply[] {
		return ordered(replies, op).map(({ post, replies }) => {
			const record = post.record as { text?: string; createdAt?: string };
			const { author } = post;
			return {
				uri: post.uri,
				href: postHref(post),
				author: {
					did: author.did,
					handle: author.handle,
					name: displayName(author),
					// Labeled avatars fall back to the placeholder.
					avatar: profileUi(author, 'media', session.moderation).blurs.length
						? undefined
						: author.avatar
				},
				text: record.text ?? '',
				createdAt: record.createdAt ?? post.indexedAt,
				replyCount: post.replyCount,
				view: post,
				// Below the loaded depth, the reply links to its own thread instead.
				replies: level < THREAD_DEPTH ? nest(replies, op, level + 1) : undefined
			};
		});
	}
	// Narrow screens run out of room sooner; deeper replies are one tap away.
	const narrow = new MediaQuery('max-width: 480px');
	let tree = $derived(
		root && settings.threadView === 'tree' ? nest(root.replies, root.post.author.did) : []
	);

	type Row = { post: PostView; lineAbove: boolean; lineBelow: boolean; more?: number };
	/** Each top-level reply followed by its leading chain of replies. */
	let branches = $derived.by(() => {
		if (!root || settings.threadView === 'tree') return [];
		const op = root.post.author.did;
		return ordered(root.replies, op).map((reply) => {
			const rows: Row[] = [];
			let node: ThreadPost | undefined = reply;
			for (let depth = 0; node && depth < 5; depth++) {
				const children: ThreadPost[] = ordered(node.replies, op);
				const next: ThreadPost | undefined = depth < 4 ? children[0] : undefined;
				rows.push({
					post: node.post,
					lineAbove: depth > 0,
					lineBelow: !!next,
					// Deeper replies are one tap away.
					more: !next && node.post.replyCount ? node.post.replyCount : undefined
				});
				node = next;
			}
			return { key: reply.post.uri, rows };
		});
	});

	// A thread with hundreds of replies takes long enough to build that opening it would
	// stall. Show the first few with the post, then add the rest between frames.
	const FIRST = 6;
	const STEP = 10;
	// Going back to a place further down needs the whole page at once to land on it.
	let first = $derived.by(() => {
		void uri;
		return untrack(() =>
			navigating.type === 'popstate' && (navigating.to?.scroll?.y ?? 0) > 0 ? Infinity : FIRST
		);
	});
	let grown = $state.raw({ uri: '', count: 0 });
	let budget = $derived(grown.uri === uri ? grown.count : first);
	const size = (replies: Reply[]): number =>
		replies.reduce((sum, reply) => sum + 1 + size(reply.replies ?? []), 0);
	let total = $derived(size(tree) + branches.reduce((sum, branch) => sum + branch.rows.length, 0));
	$effect(() => {
		if (budget >= total) return;
		const next = { uri, count: budget + STEP };
		let timer: ReturnType<typeof setTimeout>;
		const frame = requestAnimationFrame(() => (timer = setTimeout(() => (grown = next))));
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(timer);
		};
	});
	/** The first `left.count` replies in reading order; whole branches keep their identity. */
	function take(replies: Reply[], left: { count: number }): Reply[] {
		const shown: Reply[] = [];
		for (const reply of replies) {
			if (left.count <= 0) break;
			left.count--;
			const nested = reply.replies && take(reply.replies, left);
			shown.push(
				!nested ||
					(nested.length === reply.replies!.length &&
						nested.every((r, i) => r === reply.replies![i]))
					? reply
					: { ...reply, replies: nested }
			);
		}
		return shown;
	}
	let shownTree = $derived(budget >= total ? tree : take(tree, { count: budget }));
	let shownBranches = $derived.by(() => {
		if (budget >= total) return branches;
		let rows = 0;
		return branches.filter(
			(branch) => (rows += branch.rows.length) <= budget || rows === branch.rows.length
		);
	});

	let localReplies = $derived(
		publications.items.filter(
			(entry) =>
				entry.did === session.did &&
				entry.replyTo?.uri === focused?.uri &&
				!branches.some((branch) => branch.rows.some((row) => row.post.uri === entry.post.uri)) &&
				!tree.some((reply) => reply.uri === entry.post.uri)
		)
	);

	let anchor = $state<HTMLElement>();
	let ancestors = $state<HTMLElement>();
	let positioned = '';
	let restoring = false;
	let arrived = false;
	beforeNavigate(() => {
		arrived = false;
	});
	const headerHeight = () =>
		document.querySelector<HTMLElement>('[data-page-header]')?.offsetHeight ?? 56;
	function position() {
		if (!arrived || !anchor || positioned === uri || restoring) return;
		positioned = uri;
		chromeNavigated();
		scrollTo({ top: Math.max(0, scrollY + anchor.getBoundingClientRect().top - headerHeight()) });
	}
	afterNavigate((navigation) => {
		arrived = true;
		restoring = navigation.type === 'popstate';
		position();
	});
	$effect(() => {
		const node = ancestors;
		if (!node || !anchor) return;
		// Another thread in the same view starts over: its ancestors replace the previous
		// ones, which is not growth to make up for.
		void uri;
		position();
		let height = node.getBoundingClientRect().height;
		const observer = new ResizeObserver(() => {
			const rect = node.getBoundingClientRect();
			const delta = rect.height - height;
			height = rect.height;
			// Ancestors (and their media) can arrive later. Compensate before paint, but
			// not when the reader has deliberately scrolled up into those ancestors.
			if (delta && rect.bottom - delta <= headerHeight() + 1) {
				chromeNavigated();
				scrollBy({ top: delta });
			}
		});
		observer.observe(node);
		return () => observer.disconnect();
	});

	const sorts: { value: ThreadSort; label: string }[] = [
		{ value: 'top', label: 'Top replies' },
		{ value: 'oldest', label: 'Oldest first' },
		{ value: 'newest', label: 'Newest first' }
	];

	const views = [
		{ value: 'tree', label: 'Threaded' },
		{ value: 'linear', label: 'Linear' }
	] as const;

	async function setSort(value: ThreadSort) {
		if (!session.signedIn) return;
		try {
			await session.updatePrefs((raw) => {
				const current = raw.find((p) => p.$type === 'app.bsky.actor.defs#threadViewPref');
				return setPref(raw, 'threadViewPref', { ...current, sort: value });
			});
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<svelte:head>
	{#if focused}<title
			>{focused.author.displayName || focused.author.handle}: “{(
				(focused.record as { text?: string }).text ?? ''
			).slice(0, 80)}” · Atmo Social</title
		>{/if}
</svelte:head>

<PageHeader title="Post">
	{#if root && tree.length + branches.length > 0}
		<Menu
			label="Replies"
			items={[
				...views.map((option) => ({
					label: option.label,
					checked: option.value === settings.threadView,
					onselect: () => saveSettings({ threadView: option.value })
				})),
				...(session.signedIn
					? sorts.map((option, index) => ({
							label: option.label,
							checked: option.value === sort,
							separated: index === 0,
							onselect: () => setSort(option.value)
						}))
					: [])
			]}
		>
			{#snippet trigger({ props })}
				<Button {...props} variant="ghost" size="sm" class="gap-1 px-2.5 muted">
					<span class="sr-only">Replies:</span>
					{session.signedIn
						? (sorts.find((option) => option.value === sort)?.label ?? 'Top replies')
						: views.find((option) => option.value === settings.threadView)?.label}
					<Icon img={ChevronDown} size={15} />
				</Button>
			{/snippet}
		</Menu>
	{/if}
</PageHeader>

{#if focused}
	<div style="overflow-anchor: none" data-thread-view>
		<div bind:this={ancestors}>
			{#if parents.gap}
				<p class="border-b line px-4 py-3 text-sm muted">
					Earlier posts in this thread are unavailable.
				</p>
			{/if}
			{#each parents.posts as parent, index (parent.uri)}
				<PostItem
					post={parent}
					context="view"
					thread={numbers[parent.uri]}
					lineAbove={index > 0}
					lineBelow
				/>
			{/each}
		</div>
		<div bind:this={anchor} data-thread-focus>
			{#if isDeleted(focused.uri)}
				<p class="border-b line px-4 py-10 text-center text-sm muted">This post was deleted.</p>
			{:else}
				<PostAnchor
					post={focused}
					thread={numbers[focused.uri]}
					lineAbove={parents.posts.length > 0}
					onreply={() => thread.reload()}
				/>
			{/if}
		</div>

		{#if session.profile && !focused.viewer?.replyDisabled && !isDeleted(focused.uri)}
			<button
				type="button"
				class="flex w-full cursor-pointer items-center gap-3 border-b line px-4 py-3 text-left hover:recess"
				onclick={() => compose({ replyTo: focused, onpost: () => thread.reload() })}
			>
				<UserAvatar profile={session.profile} size={32} link={false} />
				<span class="text-[15px] muted">Write your reply</span>
			</button>
		{/if}

		{#each localReplies as entry (entry.post.uri)}<PublicationRow {entry} />{/each}
		{#if shownTree.length}
			<div class="px-4 py-4">
				<NestedComments
					comments={shownTree}
					maxDepth={narrow.current ? 4 : THREAD_DEPTH}
					postUrl={(reply) => reply.href}
					profileUrl={(reply) => profileHref(reply.view.author)}
				>
					{#snippet content(reply)}<ThreadReply
							post={reply.view}
							thread={numbers[reply.uri]}
						/>{/snippet}
					{#snippet actions(reply)}<PostActions
							post={reply.view}
							onreply={() => thread.reload()}
						/>{/snippet}
				</NestedComments>
			</div>
		{/if}
		{#each shownBranches as branch (branch.key)}
			{#each branch.rows as row (row.post.uri)}
				<PostItem
					post={row.post}
					context="view"
					thread={numbers[row.post.uri]}
					lineAbove={row.lineAbove}
					lineBelow={row.lineBelow}
					border={!row.more}
				/>
				{#if row.more}
					<a
						href={postHref(row.post)}
						class="block border-b line py-2.5 pr-4 pl-[70px] text-sm action hover:underline"
					>
						Read {row.more} more {row.more === 1 ? 'reply' : 'replies'}
					</a>
				{/if}
			{/each}
		{/each}

		{#if thread.error}
			<div class="flex items-center justify-center gap-3 py-6 text-sm muted">
				<p>{thread.error}</p>
				<Button variant="secondary" size="sm" onclick={() => thread.reload()}>Try again</Button>
			</div>
		{:else if !root}
			<Spinner />
		{/if}
		<!-- Also present for a seed: late replies must not change the available scroll range. -->
		<div class="h-[100dvh]"></div>
	</div>
{:else if unavailable}
	<p class="px-6 py-14 text-center text-sm muted">{unavailable}</p>
{:else if thread.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{thread.error}</p>
		<Button variant="secondary" size="sm" onclick={() => thread.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner />
{/if}
