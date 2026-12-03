<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import { getVideo } from '@atmo-dev/kit/streamplace-data';
	import Gate from '#lib/apps/streamplace/Gate.svelte';
	import { videoUri } from '#lib/apps/streamplace/links.js';
	import { nodeError, nodeSignal } from '#lib/apps/streamplace/moderation.js';
	import VideoView from '#lib/apps/streamplace/VideoView.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let profile = $derived(query(...profileQuery(actor)));
	let did = $derived(profile.data?.did);
	let video = $derived(
		did
			? query(`streamplace:video:${did}/${rkey}`, () =>
					getVideo(videoUri(did, rkey), { signal: nodeSignal() }).catch((e) => {
						throw new Error(nodeError(e));
					})
				)
			: undefined
	);
	let error = $derived(profile.error ?? video?.error);
</script>

<PageHeader title="Video" />

{#if profile.data && video?.data}
	<Gate profile={profile.data}>
		{#key video.data.uri}
			<VideoView video={video.data} profile={profile.data} />
		{/key}
	</Gate>
{:else if error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{error}</p>
		<Button
			variant="secondary"
			size="sm"
			onclick={() => (profile.error ? profile.reload() : video?.reload())}>Try again</Button
		>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
