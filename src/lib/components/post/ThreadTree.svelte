<script lang="ts" module>
	import type { AppBskyFeedDefs } from '@atcute/bluesky';

	export type Reply = {
		uri: string;
		post: AppBskyFeedDefs.PostView;
		/** Undefined while the replies have not been loaded. */
		replies?: Reply[];
		/** How many replies are left out, when not the post's own count. */
		more?: number;
		/** Answered more than once, so its replies sit a level further in. */
		fork: boolean;
	};
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { whenVisible, type ThreadNumber } from '#lib/prefetch.js';
	import { settings } from '#lib/state/ui.svelte.js';
	import { plural } from '#lib/util/format.js';
	import { postHref } from '#lib/util/uri.js';
	import ThreadPost from './ThreadPost.svelte';
	import ThreadTree from './ThreadTree.svelte';

	// Replies under the post they answer. A reply with a single answer continues straight
	// down; only a post answered several times moves its replies a level in.
	let {
		replies,
		numbers = {},
		loading,
		onmore,
		onpreload,
		onreply,
		maxDepth = 6,
		depth = 0
	}: {
		replies: Reply[];
		/** Positions in the author's own thread, by post. */
		numbers?: Record<string, ThreadNumber>;
		/** Posts whose replies are being fetched. */
		loading: ReadonlySet<string>;
		/** Fetch the replies of a post that came without them. */
		onmore: (post: AppBskyFeedDefs.PostView) => void;
		/** Fetch them ahead, once the control that shows them is on screen. */
		onpreload?: (post: AppBskyFeedDefs.PostView) => void;
		onreply?: () => void;
		/** Levels of indentation before the rest of a branch opens on its own page. */
		maxDepth?: number;
		/** Set by the component for its nested levels. */
		depth?: number;
	} = $props();

	/** Each reply with the run of single answers below it. */
	let chains = $derived(
		replies.map((reply) => {
			const chain = [reply];
			for (let last = reply; !last.fork && last.replies?.length === 1;)
				chain.push((last = last.replies[0]));
			return chain;
		})
	);

	/** Posts the viewer has folded away, with everything below them. */
	const folded = new SvelteSet<string>();
	/** Folding swaps one control for another; focus follows to the one that takes its place. */
	async function toggle(event: MouseEvent, uri: string) {
		const item = (event.currentTarget as HTMLElement).closest('li');
		if (folded.has(uri)) folded.delete(uri);
		else folded.add(uri);
		await tick();
		item
			?.querySelector<HTMLElement>(`[data-thread-toggle="${CSS.escape(uri)}"]`)
			?.focus({ preventScroll: true });
	}
	const total = (list: Reply[]): number =>
		list.reduce((sum, reply) => sum + 1 + total(reply.replies ?? []), 0);

	const line = 'border-base-300 dark:border-base-700';
	// The hover shade is set here so it follows the theme's dark variant.
	const hover = '[--thread-hover:var(--base-400)] dark:[--thread-hover:var(--base-500)]';
	const quiet =
		'cursor-pointer rounded-ui text-xs font-medium action hover:underline focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300';
</script>

<!-- The curve from a parent's line into a reply, and the line on to the next reply. -->
{#snippet branch(last: boolean, height: string)}
	<span
		data-thread-line
		aria-hidden="true"
		class="pointer-events-none absolute top-0 left-[calc(-1*var(--thread-indent))] w-[calc(var(--thread-indent)-4px)] rounded-bl-[10px] border-b-2 border-l-2 {line} {height}"
	></span>
	{#if !last}<span
			data-thread-line
			aria-hidden="true"
			class="pointer-events-none absolute inset-y-0 left-[calc(-1*var(--thread-indent))] border-l-2 {line}"
		></span>{/if}
{/snippet}

<ul
	role="list"
	class={depth
		? 'ml-[13px] pl-(--thread-indent)'
		: `[--thread-indent:18px] sm:[--thread-indent:26px] ${hover}`}
>
	{#each chains as chain, index (chain[0].uri)}
		{@const tail = chain[chain.length - 1]}
		{@const below = tail.replies ?? []}
		<!-- A folded post ends the chain: it stays as its author line, the rest goes. -->
		{@const cut = chain.findIndex((reply) => folded.has(reply.uri))}
		{@const shown = cut < 0 ? chain : chain.slice(0, cut + 1)}
		{@const nested = below.length > 0 && depth + 1 < maxDepth}
		<!-- Replies that were never loaded, as opposed to ones too far in to show here. -->
		{@const unloaded = tail.replies ? 0 : (tail.more ?? tail.post.replyCount ?? 0)}
		<li
			class="relative min-w-0 pt-3 {depth
				? ''
				: `line px-4 pb-1.5 ${settings.hidePostLines ? '' : 'border-b'}`}"
		>
			{#if depth}{@render branch(index === replies.length - 1, 'h-[27px]')}{/if}
			{#each shown as reply, step (reply.uri)}
				<ThreadPost
					post={reply.post}
					thread={numbers[reply.uri]}
					lineAbove={step > 0}
					lineBelow={step !== cut && (reply !== tail || below.length > 0 || unloaded > 0)}
					folded={step === cut}
					hidden={chain.length - 1 - step + (total(below) || unloaded)}
					onfold={(event) => toggle(event, reply.uri)}
					{onreply}
				/>
			{/each}
			{#if cut >= 0}
				<!-- Everything below went with the folded post. -->
			{:else if nested}
				<div class="thread-children relative">
					<!-- The line goes on beside the replies, and so does the way to fold. -->
					<button
						type="button"
						class="thread-fold absolute inset-y-0 left-1 z-1 w-5 cursor-pointer"
						tabindex="-1"
						aria-hidden="true"
						onclick={(event) => toggle(event, tail.uri)}
					></button>
					<ThreadTree
						replies={below}
						{numbers}
						{loading}
						{onmore}
						{onpreload}
						{onreply}
						{maxDepth}
						depth={depth + 1}
					/>
				</div>
			{:else if below.length || unloaded}
				<div class="relative ml-[calc(13px+var(--thread-indent))] flex h-9 items-center">
					{@render branch(true, 'h-[19px]')}
					{#if unloaded && (unloaded === 1 || depth + 1 < maxDepth)}
						<!-- A single answer continues straight down, so it needs no room. -->
						<button
							type="button"
							class="{quiet} disabled:cursor-default disabled:opacity-60"
							disabled={loading.has(tail.uri)}
							{@attach whenVisible(() => onpreload?.(tail.post))}
							onclick={() => onmore(tail.post)}>Show more</button
						>
					{:else}
						<!-- No room left to move these in. -->
						<a href={postHref(tail.post)} class={quiet}
							>{total(below) || unloaded} more {plural(
								total(below) || unloaded,
								'reply',
								'replies'
							)}</a
						>
					{/if}
				</div>
			{/if}
		</li>
	{/each}
</ul>

<style>
	/* Pointing at a post's line marks it and the replies it would hide, all the way down. */
	li > :global(article:has(> [data-thread-toggle]:hover) > [data-thread-line='below']),
	li > :global(article:has(> [data-thread-toggle]:hover) ~ article > [data-thread-line]),
	li > :global(article:has(> [data-thread-toggle]:hover) ~ div > [data-thread-line]),
	li
		> :global(
			article:has(> [data-thread-toggle]:hover) ~ .thread-children > ul > li > [data-thread-line]
		),
	li > :global(article:has(+ .thread-children > .thread-fold:hover) > [data-thread-line='below']),
	.thread-children:has(> .thread-fold:hover) > :global(ul > li > [data-thread-line]) {
		border-color: var(--thread-hover);
	}
</style>
