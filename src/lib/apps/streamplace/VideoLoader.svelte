<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { getVideo } from '@atmo-dev/kit/streamplace-data';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { videoUri } from './links.js';
	import { nodeError, nodeSignal } from './moderation.js';
	import VideoView from './VideoView.svelte';

	/** Reads the video once the page's gate lets it through: nothing is asked before. */
	let {
		profile,
		rkey
	}: {
		profile: { did: string; handle: string; displayName?: string; avatar?: string };
		rkey: string;
	} = $props();

	let video = $derived(
		query(`streamplace:video:${profile.did}/${rkey}`, () =>
			getVideo(videoUri(profile.did, rkey), { signal: nodeSignal() }).catch((e) => {
				throw new Error(nodeError(e));
			})
		)
	);
</script>

{#if video.data}
	{#key video.data.uri}
		<VideoView video={video.data} {profile} />
	{/key}
{:else if video.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{video.error}</p>
		<Button variant="secondary" size="sm" onclick={() => video.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
