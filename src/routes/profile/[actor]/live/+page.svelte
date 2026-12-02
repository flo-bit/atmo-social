<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import { getLivestream } from '@atmo-dev/kit/streamplace-data';
	import { isLive } from '#lib/apps/streamplace/api.js';
	import ChannelView from '#lib/apps/streamplace/ChannelView.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';

	let actor = $derived(page.params.actor!);
	let profile = $derived(query(...profileQuery(actor)));
	let did = $derived(profile.data?.did);
	let channel = $derived(
		did
			? query(`streamplace:channel:${did}`, async () => {
					const [stream, live] = await Promise.all([
						getLivestream(did).catch(() => null),
						isLive(did).catch(() => undefined)
					]);
					return { stream: live ?? stream, live: !!live };
				})
			: undefined
	);
	let name = $derived(profile.data?.displayName?.trim() || profile.data?.handle);
</script>

<PageHeader title={name ?? 'Live'} subtitle={name ? 'Streamplace' : undefined} />

{#if profile.data && channel?.data}
	{#key profile.data.did}
		<ChannelView
			did={profile.data.did}
			profile={profile.data}
			live={channel.data.live}
			stream={channel.data.stream}
		/>
	{/key}
{:else if profile.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{profile.error}</p>
		<Button variant="secondary" size="sm" onclick={() => profile.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
