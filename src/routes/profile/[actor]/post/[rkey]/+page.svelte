<script lang="ts">
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { navigating, page } from '$app/state';
	import { Button, Icon, IconButton } from '@atmo-dev/kit';
	import { ChevronDown, ListTree, ScrollText } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import Menu from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostAnchor from '#lib/components/post/PostAnchor.svelte';
	import ThreadPost from '#lib/components/post/ThreadPost.svelte';
	import ThreadTree, { type Reply } from '#lib/components/post/ThreadTree.svelte';
	import { ReplyTree, isThread, postTime } from '#lib/thread-replies.svelte.js';
	import Spinner from '#lib/components/Spinner.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { seededPost, THREAD_DEPTH, threadQuery } from '#lib/prefetch.js';
	import { setPref, type ThreadSort } from '#lib/state/prefs.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { isDeleted } from '#lib/state/shadow.svelte.js';
	import { publications } from '#lib/state/publications.svelte.js';
	import PublicationRow from '#lib/components/post/PublicationRow.svelte';
	import { toast } from '#lib/state/toast.svelte.js';
	import {
		anchorReplyKey,
		chromeNavigated,
		inlineReply,
		startReply,
		setThreadView,
		settings,
		threadViews,
		onPullRefresh
	} from '#lib/state/ui.svelte.js';
	import { atUri, postHref } from '#lib/util/uri.js';

	type PostView = AppBskyFeedDefs.PostView;
	type ThreadPost = AppBskyFeedDefs.ThreadViewPost;

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let uri = $derived(atUri(actor, 'app.bsky.feed.post', rkey));
	let thread = $derived.by(() => {
		const [key, read] = threadQuery(uri);
		return query(actor.startsWith('did:') ? key : null, read);
	});
	$effect(() => {
		const current = thread;
		return onPullRefresh(() => current.reload());
	});
	// The post as last seen in a list, shown until the thread arrives.
	let seed = $derived(seededPost(uri));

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
	const time = postTime;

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

	// Each thread can be shown differently from the setting; the choice follows its posts.
	let threadKey = $derived(
		(focused?.record as { reply?: { root?: { uri?: string } } } | undefined)?.reply?.root?.uri ??
			focused?.uri ??
			uri
	);
	let view = $derived(threadViews.get(threadKey) ?? settings.threadView);

	// The replies as they are drawn: ordered, nested or followed straight down, further ones
	// fetched where they are asked for (shared with the comments under a blog post).
	const replies = new ReplyTree(
		() => root,
		() => view
	);
	// Narrow screens run out of room sooner; deeper branches are one tap away.
	const narrow = new MediaQuery('max-width: 480px');
	let forked = $derived(replies.forked);
	let tree = $derived(replies.tree);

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
	let total = $derived(size(tree));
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
	let localReplies = $derived(
		publications.items.filter(
			(entry) =>
				entry.did === session.did &&
				entry.replyTo?.uri === focused?.uri &&
				!tree.some((reply) => reply.uri === entry.post.uri)
		)
	);

	let anchor = $state<HTMLElement>();
	let ancestors = $state<HTMLElement>();
	let positioned = '';
	let restoring = false;
	// A page opened directly is shown once the app is ready, after its navigation has ended.
	let arrived = navigating.type === null;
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
		{ value: 'top', label: 'Top' },
		{ value: 'oldest', label: 'Oldest' },
		{ value: 'newest', label: 'Newest' }
	];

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

<PageHeader title="Post">
	{#if forked}
		<IconButton
			label="Nest replies"
			aria-pressed={view === 'tree'}
			class={view === 'tree' ? 'text-accent-700 dark:text-accent-300' : ''}
			onclick={() => setThreadView(threadKey, view === 'tree' ? 'linear' : 'tree')}
		>
			<Icon img={ListTree} size={18} />
		</IconButton>
	{/if}
	{#if tree.length}
		{#if session.signedIn}
			<Menu
				label="Sort replies"
				items={sorts.map((option) => ({
					label: option.label,
					checked: option.value === sort,
					onselect: () => setSort(option.value)
				}))}
			>
				{#snippet trigger({ props })}
					<Button {...props} variant="ghost" size="sm" class="gap-1 px-2.5 muted">
						<span class="sr-only">Replies:</span>
						{sorts.find((option) => option.value === sort)?.label ?? 'Top'}
						<Icon img={ChevronDown} size={15} />
					</Button>
				{/snippet}
			</Menu>
		{/if}
	{/if}
	<!-- Last, so it stays put in the reader, where it is the only control. -->
	{#if focused && numbers[focused.uri]}
		<IconButton label="Read thread" href="{postHref(focused)}/thread">
			<Icon img={ScrollText} size={18} />
		</IconButton>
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
			<!-- Set as the replies below are, so the thread reads the same in both directions. -->
			<div class="px-4">
				{#each parents.posts as parent, index (parent.uri)}
					{#if !isDeleted(parent.uri)}
						<ThreadPost
							post={parent}
							thread={numbers[parent.uri]}
							lineAbove={index > 0}
							lineBelow
							spaced
							onreply={() => thread.reload()}
						/>
					{/if}
				{/each}
			</div>
		</div>
		<!-- Just tall enough for the post to reach the top bar, whatever is above it; a fixed
		     height also keeps late replies from changing the available scroll range. The room
		     at the end keeps the last reply, or a reply being written, off the window's edge. -->
		<div class="min-h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] pb-24">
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

			{#if session.profile && !focused.viewer?.replyDisabled && !isDeleted(focused.uri) && inlineReply.key !== anchorReplyKey(focused.uri)}
				<button
					type="button"
					class="flex w-full cursor-pointer items-center gap-3 border-b line px-4 py-3 text-left hover:recess"
					onclick={() => startReply(anchorReplyKey(focused.uri), focused, () => thread.reload())}
				>
					<UserAvatar profile={session.profile} size={32} link={false} />
					<span class="text-[15px] muted">Write your reply</span>
				</button>
			{/if}

			{#each localReplies as entry (entry.post.uri)}<PublicationRow {entry} />{/each}
			{#if shownTree.length}
				<ThreadTree
					replies={shownTree}
					{numbers}
					loading={replies.fetching}
					onmore={replies.more}
					onpreload={replies.preload}
					onreply={() => thread.reload()}
					maxDepth={narrow.current ? 4 : THREAD_DEPTH}
				/>
			{/if}

			{#if replies.hiddenCount}
				<div class="flex justify-center py-4">
					<Button
						variant="ghost"
						size="sm"
						class="muted"
						onclick={() => (replies.showHidden = !replies.showHidden)}
					>
						{replies.showHidden ? 'Hide' : 'Show'}
						{replies.hiddenCount} hidden {replies.hiddenCount === 1 ? 'reply' : 'replies'}
					</Button>
				</div>
			{/if}

			{#if thread.error}
				<div class="flex items-center justify-center gap-3 py-6 text-sm muted">
					<p>{thread.error}</p>
					<Button variant="secondary" size="sm" onclick={() => thread.reload()}>Try again</Button>
				</div>
			{:else if !root}
				<Spinner />
			{/if}
		</div>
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
