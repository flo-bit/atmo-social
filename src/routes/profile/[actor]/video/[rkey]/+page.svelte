<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import Gate from '#lib/apps/streamplace/Gate.svelte';
	import VideoLoader from '#lib/apps/streamplace/VideoLoader.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let profile = $derived(query(...profileQuery(actor)));
</script>

<PageHeader title="Video" />

{#if profile.data}
	<!-- Nothing is asked of stream.place before the gate lets the video through. -->
	<Gate profile={profile.data}>
		<VideoLoader profile={profile.data} {rkey} />
	</Gate>
{:else if profile.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{profile.error}</p>
		<Button variant="secondary" size="sm" onclick={() => profile.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
