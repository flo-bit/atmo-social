<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import ChannelLoader from '#lib/apps/streamplace/ChannelLoader.svelte';
	import Gate from '#lib/apps/streamplace/Gate.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';

	let actor = $derived(page.params.actor!);
	let profile = $derived(query(...profileQuery(actor)));
	let name = $derived(profile.data?.displayName?.trim() || profile.data?.handle);
</script>

<PageHeader title={name ?? 'Live'} subtitle={name ? 'Streamplace' : undefined} />

{#if profile.data}
	<!-- Nothing is asked of stream.place before the gate lets the channel through. -->
	<Gate profile={profile.data}>
		<ChannelLoader profile={profile.data} />
	</Gate>
{:else if profile.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{profile.error}</p>
		<Button variant="secondary" size="sm" onclick={() => profile.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
