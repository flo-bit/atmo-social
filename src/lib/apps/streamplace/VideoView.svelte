<script lang="ts">
	import { onMount } from 'svelte';
	import { RichText } from '@atmo-dev/kit';
	import {
		StreamPlayer,
		blobImage,
		formatCount,
		timeAgo,
		videoPlaylist,
		type VideoView
	} from '@atmo-dev/kit/streamplace';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { descriptionLinkEmbeds } from '#lib/embeds/index.js';
	import { profileHref } from '#lib/util/uri.js';
	import { claimPlayback } from './playback.js';
	import PlayCover from './PlayCover.svelte';

	let {
		video,
		profile
	}: {
		video: VideoView;
		profile: { did: string; handle: string; displayName?: string; avatar?: string };
	} = $props();

	let playing = $state(true);
	let volume = $state(1);
	let muted = $state(false);
	onMount(() => claimPlayback(() => (playing = false)));

	let name = $derived(profile.displayName?.trim() || profile.handle);
	let views = $derived(video.viewCounts?.count ?? 0);
</script>

<div class="aspect-video bg-black">
	{#if playing}
		<StreamPlayer
			src={videoPlaylist(video.uri)}
			poster={blobImage(video.author.did, video.record.thumb, 'feed_fullsize')}
			title={video.record.title}
			bind:volume
			bind:muted
		/>
	{:else}
		<PlayCover
			poster={blobImage(video.author.did, video.record.thumb, 'feed_fullsize')}
			label="Play {video.record.title}"
			onplay={() => (playing = true)}
		/>
	{/if}
</div>
<div class="flex items-start gap-3 px-4 py-3">
	<UserAvatar {profile} size={40} />
	<div class="min-w-0 flex-1">
		<h2 class="text-[15px] leading-snug font-semibold wrap-anywhere">{video.record.title}</h2>
		<p class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm muted">
			<a href={profileHref(profile)} class="truncate hover:underline">{name}</a>
			<span aria-hidden="true">·</span>
			<span>{timeAgo(video.record.createdAt)}</span>
			{#if views}
				<span aria-hidden="true">·</span>
				<span>{formatCount(views)} {views === 1 ? 'view' : 'views'}</span>
			{/if}
		</p>
		{#if video.record.description}
			<RichText
				text={video.record.description}
				facets={video.record.descriptionFacets}
				detectLinks
				embeds={descriptionLinkEmbeds}
				by={video.author.did}
				class="mt-3 text-sm"
			/>
		{/if}
	</div>
</div>
