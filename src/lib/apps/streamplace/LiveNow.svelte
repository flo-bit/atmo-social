<script lang="ts" module>
	import type { LivestreamView as View } from '@atmo-dev/kit/streamplace';
	import type { Moderated } from './api.js';
	/** The last list, shown at once when the page is opened again. */
	let last: Moderated<View>[] | undefined;
	/** Kept as long as the account it was read for. */
	let lastFor: string | null = null;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { Button, Icon } from '@atmo-dev/kit';
	import { StreamCard } from '@atmo-dev/kit/streamplace';
	import { Radio } from '@sketchyicons/svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';
	import { liveNow } from './api.js';
	import { channelHref } from './links.js';
	import { COVERED, coveredStream } from './covered.js';
	import { nodeError } from './moderation.js';

	/** How often the list is read again while the page is open. */
	const EVERY = 30_000;

	let streams = $state.raw<Moderated<View>[] | undefined>(
		lastFor === session.did ? last : undefined
	);
	let error = $state<string | null>(null);
	let busy = false;
	let alive = true;

	async function load() {
		if (busy) return;
		busy = true;
		try {
			const next = await liveNow();
			if (!alive) return;
			// Replaced in one go and keyed by stream, so cards stay where they are.
			streams = next;
			error = null;
			last = next;
			lastFor = session.did;
		} catch (e) {
			if (!alive) return;
			// A failed refresh keeps the list that is on screen.
			if (!streams) error = nodeError(e);
		} finally {
			busy = false;
		}
	}
	function retry() {
		error = null;
		void load();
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
			alive = false;
		};
	});
</script>

{#if streams?.length}
	<div class="@container">
		<div class="grid gap-x-4 gap-y-6 p-4 @md:grid-cols-2 @3xl:grid-cols-3 @6xl:grid-cols-4">
			{#each streams as stream, index (stream.uri)}
				{@const covered = !!stream.verdict.cover}
				<StreamCard
					stream={covered ? coveredStream(stream) : stream}
					href={channelHref(stream.author.handle || stream.author.did)}
					eager={index < 4}
					thumbnail={covered ? COVERED : undefined}
					preview={!covered}
					prefetch={!covered}
				/>
			{/each}
		</div>
	</div>
{:else if streams}
	<div class="flex flex-col items-center gap-3 px-6 py-16 text-center muted">
		<Icon img={Radio} size={28} />
		<p class="text-sm">Nobody is live right now</p>
	</div>
{:else if error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{error}</p>
		<Button variant="secondary" size="sm" onclick={retry}>Try again</Button>
	</div>
{:else}
	<Spinner />
{/if}
