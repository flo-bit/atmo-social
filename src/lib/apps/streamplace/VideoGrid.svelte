<script lang="ts">
	import { VideoCard, rkeyOf } from '@atmo-dev/kit/streamplace';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import { videoList } from './api.js';
	import { videoHref } from './links.js';

	let { did, empty = 'No videos' }: { did?: string; empty?: string } = $props();
	let pager = $derived(videoList(did));
</script>

<div class="grid gap-x-4 gap-y-6 p-4 empty:hidden sm:grid-cols-2">
	{#each pager.items as video (video.uri)}
		<VideoCard
			{video}
			href={videoHref(video.author.handle || video.author.did, rkeyOf(video.uri))}
			showAuthor={!did}
		/>
	{/each}
</div>
<InfiniteList {pager} {empty} />
