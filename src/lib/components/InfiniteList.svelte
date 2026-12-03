<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import { Button } from '@atmo-dev/kit';
	import type { Pager } from '#lib/state/pager.svelte.js';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';
	import Spinner from './Spinner.svelte';

	let {
		pager,
		item,
		key,
		empty = 'Nothing here yet',
		end = false,
		active = true,
		held = false,
		more = 'Load more',
		onmore
	}: {
		pager: Pager<T>;
		/** Hidden retained feeds must not paginate against a zero-height layout. */
		active?: boolean;
		/** Omit when the caller renders rows itself and only needs pagination. */
		item?: Snippet<[T, number]>;
		key?: (item: T, index: number) => string;
		empty?: string;
		/** Show an end marker after the last page. */
		end?: boolean;
		/** Stop loading further pages on its own, and offer a button for the next one. */
		held?: boolean;
		/** The button's label while held. */
		more?: string;
		onmore?: () => void;
	} = $props();

	let sentinel = $state<HTMLElement>();
	// Far enough ahead that a fast flick does not reach the end before the next page is in.
	const AHEAD = 6000;

	$effect(() => {
		if (active && !pager.loaded && !pager.loading && !pager.error) void pager.more();
	});
	// A list on screen is refreshed by pulling the page down.
	$effect(() => {
		const current = pager;
		if (active) return onPullRefresh(() => current.refresh());
	});
	$effect(() => {
		const node = sentinel;
		const current = pager;
		if (!active || held || !node) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting) && !current.error) void current.more();
			},
			{ rootMargin: `${AHEAD}px 0px` }
		);
		observer.observe(node);
		return () => observer.disconnect();
	});
	// A short page can leave the sentinel in view without a new intersection event.
	$effect(() => {
		void pager.items;
		const node = sentinel;
		if (!active || held || !node || pager.loading || pager.done || pager.error || !pager.loaded)
			return;
		if (node.getBoundingClientRect().top < innerHeight + AHEAD) void pager.more();
	});
</script>

{#if item}
	{#each pager.items as entry, index (key ? key(entry, index) : index)}
		{@render item(entry, index)}
	{/each}
{/if}

{#if pager.error}
	<div class="flex flex-col items-center gap-3 px-6 py-10 text-center">
		<p class="text-sm muted">{pager.error}</p>
		<Button variant="secondary" size="sm" onclick={() => pager.more()}>Try again</Button>
	</div>
{:else if pager.empty && pager.done && empty}
	<p class="px-6 py-14 text-center text-sm muted">{empty}</p>
{:else if held && !pager.done && !pager.loading}
	{#if !pager.items.length && empty}
		<p class="px-6 pt-14 text-center text-sm muted">{empty}</p>
	{/if}
	<div class="flex justify-center py-8">
		<Button variant="secondary" size="sm" onclick={() => onmore?.()}>{more}</Button>
	</div>
{:else if !pager.done}
	<div bind:this={sentinel}><Spinner /></div>
{:else if end && pager.items.length}
	<p class="py-10 text-center text-xs muted">End of list</p>
{/if}
