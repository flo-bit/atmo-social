<script lang="ts">
	import { Button, Icon, Textarea } from '@atmo-dev/kit';
	import { Dialog } from 'bits-ui';
	import { RatingInput } from '@atmo-dev/kit/watch';
	import { toMediaRouteKind } from '@atmo-dev/kit/watch-data';
	import { Clock, Ellipsis, X } from '@sketchyicons/svelte';
	import { onDestroy, tick, untrack } from 'svelte';
	import { libraryFor, view, WatchConflict, type Change } from './library.js';
	import type { Title } from './records.js';

	let props: { did: string; media: Title } = $props();
	// WatchReview remounts on login or target changes. Never read a newer prop
	// with an older panel's selection or snapshot, even during teardown.
	const { did, media } = untrack(() => ({ did: props.did, media: { ...props.media } }));
	const library = libraryFor(did);
	let disposed = false;
	onDestroy(() => {
		disposed = true;
	});
	let snapshot = $state.raw<Awaited<ReturnType<typeof library.load>>>();
	let rating = $state(0);
	let selected = $state(false);
	let draft = $state('');
	let spoilers = $state(false);
	let preview = $state<HTMLImageElement>();
	let imageReady = $state(false);
	let imageFailed = $state(false);
	let target = $state.raw<ReturnType<typeof view>>();
	let waiting = $derived(!!target?.artwork && !imageReady && !imageFailed);
	const watchUrl = `https://atmo.watch/${toMediaRouteKind(media.creativeWorkType)}/${media.tmdbId}`;
	let busy = $state(false);
	let message = $state('');
	let open = $state(false);
	let panel = $state<HTMLDivElement>();
	const label = $derived(`Rate or add ${media.title} to watchlist`);

	// Re-encode the exact displayed CDN thumbnail only after Save/Add. No
	// second fetch, original metadata, arbitrary URL or foreign blob reference.
	async function posterBlob(image: HTMLImageElement) {
		const { naturalWidth: width, naturalHeight: height } = image;
		if (!width || !height || width > 2048 || height > 2048)
			throw new WatchConflict('Poster is too large.');
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		canvas.getContext('2d')!.drawImage(image, 0, 0);
		const blob = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, 'image/jpeg', 0.9)
		);
		if (!blob || blob.size > 2000000) throw new WatchConflict('Could not prepare the poster.');
		return blob;
	}

	async function update(change?: Change) {
		if (disposed || busy || (change && waiting)) return;
		busy = true;
		message = '';
		const previous = snapshot;
		if (!change) {
			snapshot = undefined;
			target = undefined;
			imageReady = imageFailed = false;
		}
		try {
			if (change && target?.confirmation) {
				change.confirmation = target.confirmation;
				change.omitArtwork = imageFailed;
				if (target.blobImage && !imageFailed) {
					if (!preview || preview.currentSrc !== target.artwork)
						throw new WatchConflict('Check the poster before saving.');
					change.poster = await posterBlob(preview);
					if (disposed || !open) return;
				}
			}
			const next =
				change && previous ? await library.change(previous, media, change) : await library.load();
			if (disposed) return;
			// Removing the last owned entry can leave no verifiable target.
			snapshot = undefined;
			target = view(next, did, media);
			if (!change || 'rating' in change) rating = target.rating;
			if (change && 'rating' in change && change.text?.trim()) {
				draft = '';
				spoilers = false;
			}
			selected = target.selected;
			snapshot = next;
			if (change && 'rating' in change && !change.rating && rating)
				message = 'Cleared. Showing your previous rating.';
		} catch (error) {
			if (error instanceof WatchConflict) {
				message = change && !snapshot ? 'Saved. No other entry in your library.' : error.message;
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
		// Opening focuses Close. A slow library response must not pull focus off
		// that button or a link the reader has already reached.
		if (open && panel && document.activeElement === document.body) {
			(
				panel.querySelector<HTMLElement>('input:checked, button[data-reload]') ??
				panel.querySelector('input')
			)?.focus();
		}
	}
</script>

<Dialog.Root
	bind:open={
		() => open,
		(next) => {
			open = next;
			if (next) void update();
		}
	}
>
	<Dialog.Trigger
		class="absolute right-1 bottom-1 flex size-8 items-center justify-center rounded bg-black/80 text-base-300 backdrop-blur-sm hover:bg-black/90 hover:text-white focus-visible:outline-2 focus-visible:outline-white sm:size-7 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/poster:opacity-100 [@media(hover:hover)]:group-hover/poster:opacity-100"
		aria-label={label}
		title={label}
	>
		<Icon img={Ellipsis} class="size-4.5" strokeWidth={1.7} aria-hidden="true" />
	</Dialog.Trigger>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-black/55" />
		<Dialog.Content
			class="fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto rounded-t-2xl border-t border-base-200 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-sm shadow-xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-80 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border dark:border-white/10 dark:bg-base-900"
		>
			<Dialog.Title class="sr-only">{label}</Dialog.Title>
			<Dialog.Close
				aria-label="Close"
				class="float-right -mt-1 -mr-1 ml-2 flex size-9 items-center justify-center rounded-full muted hover:bg-base-100 dark:hover:bg-white/10"
			>
				<Icon img={X} size={18} aria-hidden="true" />
			</Dialog.Close>
			<div bind:this={panel}>
				{#if target?.artwork && !imageFailed}
					<img
						bind:this={preview}
						class="float-left mr-3 h-12 w-8 rounded-sm object-contain"
						src={target.artwork}
						crossorigin={target.blobImage ? 'anonymous' : undefined}
						referrerpolicy="no-referrer"
						alt={`Poster for ${target.title}`}
						onload={() => (imageReady = true)}
						onerror={() => (imageFailed = true)}
					/>
				{/if}
				<p class="font-semibold break-words">
					{target?.title ?? media.title}{target?.year ? ` (${target.year})` : ''}
				</p>
				<p class="text-xs muted">
					{media.creativeWorkType === 'movie' ? 'Film' : 'TV show'} ·
					<a
						href={`https://www.themoviedb.org/${toMediaRouteKind(media.creativeWorkType)}/${media.tmdbId}`}
						class="underline"
						target="_blank"
						rel="noreferrer"
					>
						TMDB {media.tmdbId}
					</a>
				</p>
				{#if target?.confirmation && target.genres?.length}<p class="text-xs break-words muted">
						{target.genres.join(' · ')}
					</p>{/if}
				{#if imageFailed}<p class="text-xs muted">Poster unavailable. Saving without it.</p>{/if}
				<Dialog.Description class="clear-both pt-2 text-xs muted">
					{target?.confirmation
						? 'Save these title details publicly with your review or watchlist entry.'
						: 'Ratings, reviews and watchlists are public.'}
				</Dialog.Description>
				{#if snapshot && target}
					<button
						type="button"
						class="my-2 flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium hover:bg-base-100 aria-pressed:text-accent-600 dark:hover:bg-white/5 dark:aria-pressed:text-accent-400"
						aria-label={`${selected ? 'Remove from watchlist' : 'Add to watchlist'}: ${target.title}`}
						aria-pressed={selected}
						aria-disabled={busy || waiting}
						onclick={() => update({ selected: !selected })}
					>
						<Icon img={Clock} size={22} strokeWidth={selected ? 2.2 : 1.7} aria-hidden="true" />
						{selected ? 'Remove from watchlist' : 'Add to watchlist'}
					</button>
					<div
						class="flex flex-col items-center gap-1 border-t border-base-200 pt-3 dark:border-white/10"
					>
						<RatingInput bind:value={rating} {busy} starClass="size-10 sm:size-8" />
						{#if target.rating}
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
					{#if !target.written || draft}
						<Textarea
							class="mt-2"
							rows={2}
							placeholder="Write a review (optional)"
							aria-label="Your review"
							bind:value={draft}
							disabled={busy}
							readonly={target.written}
						/>
						{#if target.written}<p class="text-xs muted">
								Your library already has a review. This draft won’t replace it.
							</p>
						{:else if draft.trim()}<label class="mt-1 flex items-center gap-2 text-xs">
								<input type="checkbox" bind:checked={spoilers} disabled={busy} />Contains spoilers
							</label>{/if}
					{/if}
					<Button
						class="mt-2 w-full"
						aria-label={`${draft.trim() ? 'Save review' : 'Save rating'} for ${target.title}`}
						disabled={busy ||
							waiting ||
							!rating ||
							(target.written && !!draft.trim()) ||
							(rating === target.rating && !draft.trim())}
						onclick={() => update({ rating, text: draft, spoilers })}
					>
						{draft.trim() ? 'Save review' : 'Save rating'}
					</Button>
				{/if}
				<p role="status" class="text-xs muted not-empty:mt-2">
					{busy ? (snapshot ? 'Saving…' : 'Loading…') : message}
				</p>
				{#if !snapshot && !busy}
					<Button data-reload size="sm" variant="ghost" onclick={() => update()}>Reload</Button>
				{/if}
				{#if message && !busy}
					<a class="inline-block py-2 underline" href={watchUrl} rel="noreferrer" target="_blank">
						Open on atmo.watch
					</a>
				{/if}
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
