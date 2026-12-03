<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { blueskyLinkPreview, defaultLinkEmbeds } from '@atmo-dev/kit';
	import { linkEmbeds } from '#lib/apps/index.js';
	import {
		Channel,
		StreamChat,
		StreamPlayer,
		activityName,
		blobImage,
		formatCount,
		liveThumbnail,
		streamLinkEmbed,
		type LivestreamView
	} from '@atmo-dev/kit/streamplace';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { profileHref } from '#lib/util/uri.js';
	import { chatViewer, chatWriter } from './api.js';
	import { moderateChat } from './chat-moderation.js';
	import { channelHeight, keyboardOpen } from './fit.js';
	import { channelHref } from './links.js';
	import { claimPlayback } from './playback.js';
	import PlayCover from './PlayCover.svelte';

	let {
		did,
		profile,
		live: initial,
		stream
	}: {
		did: string;
		profile: { did: string; handle: string; displayName?: string; avatar?: string };
		/** Whether the live list has them, for the first render; unknown when not fresh. */
		live?: boolean;
		/** Their latest stream record, if any. */
		stream: LivestreamView | null;
	} = $props();

	// svelte-ignore state_referenced_locally
	const channel = new Channel(did, { livestream: stream, live: initial, write: chatWriter });
	// Links in chat look as they do in posts; channel links open here.
	const embeds = [
		streamLinkEmbed({ href: channelHref }),
		...linkEmbeds.filter((embed) => embed.id !== 'streamplace'),
		...defaultLinkEmbeds
	];
	const chatModeration = moderateChat(channel);
	$effect(() => {
		void channel.authors.size;
		chatModeration.update();
	});

	let playing = $state(true);
	let volume = $state(1);
	let muted = $state(false);
	let previews = $state(true);
	let times = $state(false);

	onMount(() => {
		channel.connect();
		const release = claimPlayback(() => (playing = false));
		return () => {
			release();
			chatModeration.stop();
			channel.close();
		};
	});

	// On a phone the page is as tall as what can be seen of the window, so the message box is
	// always in view: above the home indicator, and above the keyboard when that is open. The
	// phone's bottom bar is not shown on this page (see the layout).
	const phone = new MediaQuery('(width < 40rem)', false);
	let frame = $state<HTMLElement>();
	let keyboard = $state(false);
	$effect(() => {
		const node = frame;
		if (!phone.current || !node) return;
		const viewport = window.visualViewport;
		const fit = () => {
			const visible = viewport?.height ?? innerHeight;
			const open = keyboardOpen(innerHeight, visible);
			keyboard = open;
			const top = node.getBoundingClientRect().top + scrollY;
			node.style.setProperty('--channel-height', `${channelHeight(visible, top)}px`);
			// Browsers pan the window to bring a focused field into view. It already is.
			if (open && (viewport?.offsetTop || scrollY)) scrollTo(0, 0);
		};
		fit();
		viewport?.addEventListener('resize', fit);
		viewport?.addEventListener('scroll', fit);
		addEventListener('resize', fit);
		return () => {
			viewport?.removeEventListener('resize', fit);
			viewport?.removeEventListener('scroll', fit);
			removeEventListener('resize', fit);
			node.style.removeProperty('--channel-height');
			keyboard = false;
		};
	});

	let record = $derived(channel.livestream?.record ?? stream?.record);
	let name = $derived(profile.displayName?.trim() || profile.handle);
	let viewer = $derived(session.did ? chatViewer() : null);
	let activity = $derived(activityName(record?.activity));
	let poster = $derived(
		channel.live
			? liveThumbnail(did)
			: (blobImage(did, record?.thumb, 'feed_fullsize') ?? undefined)
	);
</script>

<div
	bind:this={frame}
	data-channel
	class="max-sm:flex max-sm:h-(--channel-height,calc(100dvh-3.5rem-1px-env(safe-area-inset-top))) max-sm:flex-col max-sm:overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]"
>
	<div class="min-w-0 max-sm:shrink-0">
		<div class="aspect-video bg-black max-sm:max-h-[40dvh] max-sm:w-full">
			{#if playing}
				<StreamPlayer
					user={did}
					live={channel.live}
					renditions={channel.renditions}
					{poster}
					title={record?.title}
					bind:volume
					bind:muted
				>
					{#snippet offline()}
						<div class="grid h-full place-items-center p-6 text-center">
							<p class="text-sm text-white/80">{name} is offline</p>
						</div>
					{/snippet}
				</StreamPlayer>
			{:else}
				<PlayCover
					{poster}
					label="Play {record?.title ?? 'stream'}"
					onplay={() => (playing = true)}
				/>
			{/if}
		</div>
		<!-- With the keyboard open there is little room: the chat gets the title's. -->
		<div class="flex items-start gap-3 px-4 py-3 {keyboard ? 'max-sm:hidden' : ''}">
			<UserAvatar {profile} size={40} />
			<div class="min-w-0 flex-1">
				{#if record?.title}
					<h2 class="text-[15px] leading-snug font-semibold wrap-anywhere">{record.title}</h2>
				{/if}
				<p class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm muted">
					<a href={profileHref(profile)} class="truncate hover:underline">{name}</a>
					{#if activity}<span aria-hidden="true">·</span><span>{activity}</span>{/if}
				</p>
			</div>
			<p class="mt-0.5 flex shrink-0 items-center gap-1.5 text-sm muted">
				{#if channel.live}
					<span class="size-2 rounded-full bg-accent-500" aria-hidden="true"></span>
					<span class="font-medium action" role="status">Live</span>
					{#if channel.viewers !== null}
						<span aria-hidden="true">·</span>
						<span class="tabular-nums"
							>{formatCount(channel.viewers)}
							<span class="max-sm:sr-only">watching</span></span
						>
					{/if}
				{:else if channel.settled || initial === false}
					<span role="status">Offline</span>
				{/if}
			</p>
		</div>
	</div>
	<!--
		Beside the player on wide screens, sticky under the page header; below it otherwise. On a
		phone it takes what is left of the window, clear of the home indicator. Its message box is
		set in a size at which phones do not zoom in on a field that gets focus.
	-->
	<div
		class="border-t line page max-sm:min-h-0 max-sm:flex-1 sm:h-[70dvh] lg:sticky lg:top-14 lg:h-[calc(100dvh-3.5rem)] lg:border-t-0 lg:border-l max-sm:[&_textarea]:text-base {keyboard
			? ''
			: 'max-sm:pb-[env(safe-area-inset-bottom)]'}"
	>
		<StreamChat
			{channel}
			{viewer}
			onsignin={() => session.require()}
			linkPreview={blueskyLinkPreview}
			channelUrl={channelHref}
			{embeds}
			bind:previews
			bind:times
		/>
	</div>
</div>
