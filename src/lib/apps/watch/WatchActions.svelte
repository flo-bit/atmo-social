<script lang="ts">
	import { Button, Icon, Popover } from '@atmo-dev/kit';
	import { RatingInput } from '@atmo-dev/kit/watch';
	import { Star, Bookmark } from '@sketchyicons/svelte';
	import { tick } from 'svelte';
	import { libraryFor, view, WatchConflict, type Change } from './library.js';
	import type { Title } from './records.js';

	let { did, media }: { did: string; media: Title } = $props();
	let library = $derived(libraryFor(did));
	let snapshot = $state.raw<Awaited<ReturnType<typeof library.load>>>();
	let rating = $state(0);
	let selected = $state(false);
	let busy = $state(false);
	let message = $state('');
	let open = $state(false);
	let panel = $state<HTMLDivElement>();
	const label = $derived(`Rate or add ${media.title} to watchlist`);

	async function update(change?: Change) {
		if (busy) return;
		busy = true;
		message = '';
		const previous = snapshot;
		if (!change) snapshot = undefined;
		try {
			const next =
				change && previous ? await library.change(previous, media, change) : await library.load();
			const state = view(next, did, media);
			rating = state.rating;
			selected = state.selected;
			snapshot = next;
			if (change && 'rating' in change && !change.rating && rating)
				message = 'Cleared. Showing your previous rating.';
		} catch (error) {
			if (error instanceof WatchConflict && previous) {
				rating = view(previous, did, media).rating;
				message = error.message;
			} else {
				snapshot = undefined;
				message = change
					? 'Change not confirmed. Reload to check.'
					: 'Could not load your ratings and lists.';
			}
		} finally {
			busy = false;
		}
		await tick();
		if (open && panel && (!change || !snapshot || document.activeElement === document.body)) {
			(
				panel.querySelector<HTMLElement>('input:checked, button[data-reload]') ??
				panel.querySelector('input')
			)?.focus();
		}
	}
</script>

<Popover
	bind:open={
		() => open,
		(next) => {
			open = next;
			if (next) void update();
		}
	}
	aria-label={label}
	align="start"
	class="max-h-[var(--bits-popover-content-available-height)] w-72 overflow-y-auto p-3 text-sm shadow-lg"
>
	{#snippet trigger({ props })}
		<button
			{...props}
			type="button"
			class="mt-1 flex min-h-9 w-full items-center justify-center gap-1 rounded-full muted hover:bg-base-100 hover:text-accent-600 dark:hover:bg-base-800"
			aria-label={label}
			title={label}
		>
			<Icon img={Star} size={17} aria-hidden="true" />
			<Icon img={Bookmark} size={16} aria-hidden="true" />
		</button>
	{/snippet}
	<div bind:this={panel}>
		<p class="line-clamp-2 font-semibold break-words">{media.title}</p>
		<p class="mb-2 text-xs muted">Ratings and watchlists are public.</p>
		{#if snapshot}
			<div class="flex items-center justify-between">
				<RatingInput bind:value={rating} {busy} onchange={(rating) => update({ rating })} />
				{#if rating}
					<Button
						size="sm"
						variant="ghost"
						aria-label="Clear latest rating"
						aria-disabled={busy}
						onclick={() => update({ rating: 0 })}
					>
						Clear
					</Button>
				{/if}
			</div>
			<Button
				class="mt-3 w-full"
				variant="secondary"
				aria-pressed={selected}
				aria-disabled={busy}
				onclick={() => update({ selected: !selected })}
			>
				<Icon img={Bookmark} size={16} aria-hidden="true" />
				{selected ? 'Remove from watchlist' : 'Add to watchlist'}
			</Button>
		{/if}
		<p role="status" class="text-xs muted not-empty:mt-2">
			{busy ? (snapshot ? 'Saving…' : 'Loading…') : message}
		</p>
		{#if !snapshot && !busy}
			<Button data-reload size="sm" variant="ghost" onclick={() => update()}>Reload</Button>
		{/if}
	</div>
</Popover>
