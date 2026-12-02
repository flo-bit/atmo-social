<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { Icon, type LinkEmbedProps } from '@atmo-dev/kit';
	import {
		StreamPlayer,
		blobImage,
		formatCount,
		getLivestream,
		getLiveStreamsCached,
		getVideo,
		handleOf,
		timeAgo,
		videoPlaylist,
		type LivestreamView,
		type VideoView
	} from '@atmo-dev/kit/streamplace';
	import { Play, Radio } from '@sketchyicons/svelte';
	import { getExternal } from '../external.js';
	import { channelHref, VIDEO, videoHref, type StreamplaceRef } from './links.js';
	import { claimPlayback } from './playback.js';

	let { ref, fallback }: LinkEmbedProps<StreamplaceRef> = $props();
	const external = getExternal();

	type Shown =
		| { kind: 'channel'; stream: LivestreamView; live: LivestreamView | undefined }
		| { kind: 'video'; video: VideoView };

	let seen = $state(false);
	let shown = $state.raw<Shown | null>();
	let playing = $state(false);
	let volume = $state(1);
	let muted = $state(false);

	// Nothing is asked of stream.place until the card comes near the screen.
	function inView(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				const near = entries.some((entry) => entry.isIntersecting);
				if (near) seen = true;
				// Out of sight, or on a page kept hidden under another: stop playing.
				else playing = false;
			},
			{ rootMargin: '200px 0px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}
	beforeNavigate(() => (playing = false));

	$effect(() => {
		if (!seen) return;
		const { actor, rkey } = ref;
		let current = true;
		shown = undefined;
		const load = rkey
			? getVideo(`at://${actor}/${VIDEO}/${rkey}`).then((video): Shown => ({
					kind: 'video',
					video
				}))
			: getLivestream(actor).then(async (stream): Promise<Shown | null> => {
					if (!stream) return null;
					const streams = await getLiveStreamsCached().catch(() => []);
					const live = streams.find((other) => other.author.did === stream.author.did);
					return { kind: 'channel', stream, live };
				});
		load.then(
			(result) => current && (shown = result),
			() => current && (shown = null)
		);
		return () => (current = false);
	});

	$effect(() => {
		if (playing) return claimPlayback(() => (playing = false));
	});

	let author = $derived(
		shown?.kind === 'video'
			? shown.video.author
			: shown
				? (shown.live ?? shown.stream).author
				: undefined
	);
	let record = $derived(
		shown?.kind === 'video'
			? shown.video.record
			: shown
				? (shown.live ?? shown.stream).record
				: undefined
	);
	let live = $derived(shown?.kind === 'channel' && !!shown.live);
	let href = $derived(
		ref.rkey ? videoHref(ref.actor, ref.rkey) : channelHref(author ? handleOf(author) : ref.actor)
	);
	// The stream's own picture, from the Bluesky CDN; the node's live frame waits for a click.
	let thumb = $derived(
		(author && blobImage(author.did, record?.thumb, 'feed_fullsize')) || external?.().thumb
	);
	let playable = $derived(shown?.kind === 'video' || live);
	let meta = $derived.by(() => {
		if (!shown || !author) return '';
		const name = author.displayName?.trim() || `@${handleOf(author)}`;
		if (shown.kind === 'video') {
			const views = shown.video.viewCounts?.count ?? 0;
			return [
				name,
				timeAgo(shown.video.record.createdAt),
				views ? `${formatCount(views)} views` : ''
			]
				.filter(Boolean)
				.join(' · ');
		}
		return name;
	});
	let viewers = $derived(shown?.kind === 'channel' ? (shown.live?.viewerCount?.count ?? 0) : 0);
</script>

<div data-no-nav {@attach inView}>
	{#if shown && author}
		<div class="overflow-hidden rounded-ui border line">
			{#if playable}
				<div class="relative aspect-video bg-black">
					{#if playing}
						{#if shown.kind === 'video'}
							<StreamPlayer
								src={videoPlaylist(shown.video.uri)}
								poster={thumb}
								title={record?.title}
								bind:volume
								bind:muted
							/>
						{:else}
							<StreamPlayer
								user={author.did}
								live
								poster={thumb}
								title={record?.title}
								bind:volume
								bind:muted
							/>
						{/if}
					{:else}
						<button
							type="button"
							class="group/play absolute inset-0 grid cursor-pointer place-items-center"
							aria-label="Play {record?.title ?? 'stream'}"
							onclick={() => (playing = true)}
						>
							{#if thumb}
								<img src={thumb} alt="" class="absolute inset-0 size-full object-cover" />
							{/if}
							<span
								class="relative grid size-12 place-items-center rounded-full bg-black/60 text-white transition group-hover/play:bg-black/75"
							>
								<Icon img={Play} size={22} />
							</span>
							{#if live}
								<span
									class="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white"
								>
									<span class="size-1.5 rounded-full bg-accent-500"></span>
									Live{#if viewers}&nbsp;· {formatCount(viewers)} watching{/if}
								</span>
							{/if}
						</button>
					{/if}
				</div>
			{/if}
			<a
				{href}
				data-sveltekit-preload-code="hover"
				class="group/link flex items-center gap-3 p-3 {playable ? 'border-t line' : ''}"
			>
				{#if !playable}
					<span class="grid size-10 shrink-0 place-items-center rounded-ui recess muted">
						<Icon img={Radio} size={20} />
					</span>
				{/if}
				<span class="min-w-0">
					<span
						class="line-clamp-2 block text-[15px] leading-snug font-semibold group-hover/link:action"
						>{record?.title || external?.().title || 'Stream'}</span
					>
					<span class="mt-0.5 block truncate text-xs muted"
						>{meta}{#if shown.kind === 'channel' && !live}&nbsp;· Offline{/if}</span
					>
				</span>
			</a>
		</div>
	{:else if shown === null}
		{@render fallback()}
	{:else}
		<div
			class="aspect-video animate-pulse rounded-ui border line recess motion-reduce:animate-none"
		></div>
	{/if}
</div>
