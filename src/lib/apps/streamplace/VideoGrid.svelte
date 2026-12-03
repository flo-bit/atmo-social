<script lang="ts">
	import { VideoCard, rkeyOf } from '@atmo-dev/kit/streamplace';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import { videoList } from './api.js';
	import { coveredStream } from './covered.js';
	import { videoHref } from './links.js';

	let { did, empty = 'No videos' }: { did?: string; empty?: string } = $props();
	let pager = $derived(videoList(did));
</script>

<div class="@container">
	<div
		class="grid gap-x-4 gap-y-6 p-4 empty:hidden @md:grid-cols-2 @3xl:grid-cols-3 @6xl:grid-cols-4"
	>
		{#each pager.items as video (video.uri)}
			{@const covered = !!video.verdict.cover}
			<VideoCard
				video={covered ? coveredStream(video) : video}
				href={videoHref(video.author.handle || video.author.did, rkeyOf(video.uri))}
				showAuthor={!did}
				prefetch={!covered}
			/>
		{/each}
	</div>
</div>
<InfiniteList {pager} {empty} />
