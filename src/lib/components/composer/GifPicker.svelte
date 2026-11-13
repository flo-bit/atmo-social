<script lang="ts">
	import { Button, Input, Modal } from '@atmo-dev/kit';
	import type { DraftGif } from '#lib/compose.js';
	import { searchGifs, toDraftGif, type Gif } from '#lib/gifs.js';
	import Spinner from '../Spinner.svelte';

	let { open = $bindable(false), onselect }: { open?: boolean; onselect: (gif: DraftGif) => void } =
		$props();

	let q = $state('');
	let results = $state.raw<Gif[]>([]);
	let next = $state<string>();
	let loading = $state(false);
	let error = $state('');

	// Featured GIFs for an empty query; search follows typing after a short pause.
	$effect(() => {
		if (!open) return;
		const term = q.trim();
		const controller = new AbortController();
		const timer = setTimeout(
			async () => {
				loading = true;
				error = '';
				try {
					const page = await searchGifs(term, undefined, controller.signal);
					results = page.results;
					next = page.next;
				} catch (e) {
					if (!controller.signal.aborted) error = (e as Error).message;
				} finally {
					if (!controller.signal.aborted) loading = false;
				}
			},
			term ? 250 : 0
		);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});
	$effect(() => {
		if (!open) q = '';
	});

	async function more() {
		if (!next || loading) return;
		loading = true;
		try {
			const page = await searchGifs(q.trim(), next);
			results = [...results, ...page.results];
			next = page.next;
		} catch {
			next = undefined;
		} finally {
			loading = false;
		}
	}
	function pick(gif: Gif) {
		const draft = toDraftGif(gif);
		if (!draft) return;
		onselect(draft);
		open = false;
	}
</script>

<Modal bind:open title="GIFs" class="max-w-xl p-5 sm:p-6 [&>header]:mb-4">
	<Input
		type="search"
		bind:value={q}
		placeholder="Search GIFs"
		aria-label="Search GIFs"
		data-autofocus
	/>
	<div class="mt-4 min-h-64">
		{#if error}
			<p class="py-10 text-center text-sm muted">{error}</p>
		{:else}
			<div class="columns-2 gap-2 sm:columns-3">
				{#each results as gif (gif.id)}
					{@const preview = gif.media_formats.tinygif ?? gif.media_formats.gif}
					{#if preview}
						<button
							type="button"
							class="mb-2 block w-full cursor-pointer overflow-hidden rounded-ui recess focus-visible:outline-2 focus-visible:outline-accent-500"
							style="aspect-ratio:{preview.dims[0]}/{preview.dims[1]}"
							aria-label={gif.content_description || gif.title || 'GIF'}
							onclick={() => pick(gif)}
						>
							<img src={preview.url} alt="" loading="lazy" class="size-full object-cover" />
						</button>
					{/if}
				{/each}
			</div>
			{#if loading}
				<Spinner />
			{:else if next}
				<div class="flex justify-center py-3">
					<Button variant="secondary" size="sm" onclick={more}>More</Button>
				</div>
			{:else if !results.length}
				<p class="py-10 text-center text-sm muted">No GIFs found</p>
			{/if}
		{/if}
	</div>
	<p class="mt-3 text-center text-[11px] muted">Powered by KLIPY</p>
</Modal>
