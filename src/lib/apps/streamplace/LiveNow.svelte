<script lang="ts" module>
	import type { LivestreamView as View } from '@atmo-dev/kit/streamplace';
	/** The last list, shown at once when the page is opened again. */
	let last: View[] | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { Button, Icon } from '@atmo-dev/kit';
	import { StreamCard, type LivestreamView } from '@atmo-dev/kit/streamplace';
	import { Radio } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import Spinner from '#lib/components/Spinner.svelte';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';
	import { liveNow } from './api.js';
	import { channelHref } from './links.js';

	/** How often the list is read again while the page is open. */
	const EVERY = 30_000;

	let streams = $state.raw<LivestreamView[] | undefined>(last);
	let error = $state<string | null>(null);
	let controller: AbortController | undefined;

	async function load() {
		controller?.abort();
		const current = (controller = new AbortController());
		try {
			const next = await liveNow(current.signal);
			if (current.signal.aborted) return;
			// Replaced in one go and keyed by stream, so cards stay where they are.
			streams = next;
			error = null;
			last = next;
		} catch (e) {
			if (current.signal.aborted) return;
			// A failed refresh keeps the list that is on screen.
			if (!streams) error = errorMessage(e);
		}
	}

	onMount(() => {
		void load();
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') void load();
		}, EVERY);
		const visible = () => document.visibilityState === 'visible' && void load();
		document.addEventListener('visibilitychange', visible);
		const unpull = onPullRefresh(load);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', visible);
			unpull();
			controller?.abort();
		};
	});
</script>

{#if streams?.length}
	<div class="grid gap-x-4 gap-y-6 p-4 sm:grid-cols-2">
		{#each streams as stream, index (stream.uri)}
			<StreamCard
				{stream}
				href={channelHref(stream.author.handle || stream.author.did)}
				eager={index < 4}
			/>
		{/each}
	</div>
{:else if streams}
	<div class="flex flex-col items-center gap-3 px-6 py-16 text-center muted">
		<Icon img={Radio} size={28} />
		<p class="text-sm">Nobody is live right now</p>
	</div>
{:else if error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{error}</p>
		<Button variant="secondary" size="sm" onclick={load}>Try again</Button>
	</div>
{:else}
	<Spinner />
{/if}
