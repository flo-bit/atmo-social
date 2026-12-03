<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import { channelState } from '#lib/apps/streamplace/api.js';
	import ChannelView from '#lib/apps/streamplace/ChannelView.svelte';
	import Gate from '#lib/apps/streamplace/Gate.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';

	let actor = $derived(page.params.actor!);
	let profile = $derived(query(...profileQuery(actor)));
	let did = $derived(profile.data?.did);
	let channel = $derived(
		did ? query(`streamplace:channel:${did}`, () => channelState(did)) : undefined
	);
	let name = $derived(profile.data?.displayName?.trim() || profile.data?.handle);
	// A cached answer says who streamed, but only a fresh one whether they still are.
	let live = $derived(
		channel?.data && Date.now() - channel.data.at < 30_000 ? channel.data.live : undefined
	);
</script>

<PageHeader title={name ?? 'Live'} subtitle={name ? 'Streamplace' : undefined} />

{#if profile.data && channel?.data}
	<Gate profile={profile.data}>
		{#key profile.data.did}
			<ChannelView
				did={profile.data.did}
				profile={profile.data}
				{live}
				stream={channel.data.stream}
			/>
		{/key}
	</Gate>
{:else if profile.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{profile.error}</p>
		<Button variant="secondary" size="sm" onclick={() => profile.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
