<script lang="ts">
	import { StreamPlayer, blobImage, liveThumbnail } from '@atmo-dev/kit/streamplace';
	import PlayCover from './PlayCover.svelte';
	import { play, watching, type Watched } from './watching.svelte.js';

	/**
	 * The player of the stream being watched. It is mounted once, outside any page, and moved
	 * between the channel page and the corner, so playback goes on across screens.
	 */
	let { watched }: { watched: Watched } = $props();

	let channel = $derived(watched.channel);
	let record = $derived(channel.livestream?.record);
	let name = $derived(watched.profile.displayName?.trim() || watched.profile.handle);
	let poster = $derived(
		channel.live
			? liveThumbnail(watched.did)
			: (blobImage(watched.did, record?.thumb, 'feed_fullsize') ?? undefined)
	);
</script>

{#if watched.playing}
	<StreamPlayer
		user={watched.did}
		live={channel.live}
		renditions={channel.renditions}
		{poster}
		title={record?.title}
		bind:volume={watching.volume}
		bind:muted={watching.muted}
	>
		{#snippet offline()}
			<div class="grid h-full place-items-center p-6 text-center">
				<p class="text-sm text-white/80">{name} is offline</p>
			</div>
		{/snippet}
	</StreamPlayer>
{:else}
	<PlayCover {poster} label="Play {record?.title ?? 'stream'}" onplay={() => play(watched)} />
{/if}
