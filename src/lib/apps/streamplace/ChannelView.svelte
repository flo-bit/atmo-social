<script lang="ts">
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { RichText, blueskyLinkPreview } from '@atmo-dev/kit';
	import { chatTileEmbed } from '#lib/apps/tiles/line.js';
	import { appLinkEmbeds, descriptionLinkEmbeds } from '#lib/embeds/index.js';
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
	const chatModeration = moderateChat(channel);
	// Links in chat look as they do in posts; channel links open here. A mini-app is a small
	// card under the message, which goes by the sender as the chat's moderation checked them.
	const embeds = [
		chatTileEmbed(chatModeration.senders),
		streamLinkEmbed({ href: channelHref }),
		...appLinkEmbeds.filter((embed) => !['streamplace', 'tile'].includes(embed.id))
	];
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
	// phone's bottom bar is not shown on this page (see the layout). A phone on its side is
	// wider than a phone and far too short for the player above the chat: there the chat
	// stands beside the player, in the same height.
	const phone = new MediaQuery('(width < 40rem)', false);
	const low = new MediaQuery('(width >= 40rem) and (width < 64rem) and (height < 32rem)', false);
	let fitted = $derived(phone.current || low.current);
	let frame = $state<HTMLElement>();
	let keyboard = $state(false);
	$effect(() => {
		const node = frame;
		if (!fitted || !node) return;
		const viewport = window.visualViewport;
		// How far the channel is moved down just now; its place on the page is without that.
		let shift = 0;
		const fit = () => {
			const visible = viewport?.height ?? innerHeight;
			const open = keyboardOpen(innerHeight, visible);
			keyboard = open;
			const top = node.getBoundingClientRect().top + scrollY - shift;
			// A chat that was at its newest message stays there when its room changes.
			const list = node.querySelector<HTMLElement>('[aria-label="Chat"] .overflow-y-auto');
			const atEnd = !!list && list.scrollHeight - list.scrollTop - list.clientHeight < 48;
			node.style.setProperty('--channel-height', `${channelHeight(visible, top)}px`);
			if (list && atEnd) requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
			// Browsers pan the window to bring a focused field into view. It already is: the page
			// is put back, and where the browser pans what is seen without scrolling the page
			// (iOS, under the keyboard) the channel goes along with it.
			if (open && scrollY) scrollTo(0, 0);
			shift = open ? Math.round(viewport?.offsetTop ?? 0) : 0;
			node.style.setProperty('--channel-shift', `${shift}px`);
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
			node.style.removeProperty('--channel-shift');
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
	style:transform={keyboard ? 'translateY(var(--channel-shift, 0px))' : undefined}
	class="{low.current
		? 'grid h-(--channel-height,calc(100dvh-3.5rem-1px)) grid-cols-[minmax(0,1fr)_18rem] overflow-hidden'
		: ''} max-sm:flex max-sm:h-(--channel-height,calc(100dvh-3.5rem-1px-env(safe-area-inset-top))) max-sm:flex-col max-sm:overflow-hidden lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]"
>
	<div class="min-w-0 max-sm:shrink-0 {low.current ? 'flex min-h-0 flex-col' : ''}">
		<!-- Never more than two fifths of the room: with the keyboard open the chat needs the rest. -->
		<div
			class="bg-black max-sm:max-h-[calc(var(--channel-height,100dvh)*0.4)] max-sm:w-full {low.current
				? 'min-h-0 flex-1'
				: 'aspect-video'}"
			data-channel-player
		>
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
		<div class="flex items-start gap-3 px-4 py-3 {keyboard ? 'hidden' : ''}">
			<UserAvatar {profile} size={40} />
			<div class="min-w-0 flex-1">
				{#if record?.title}
					<!-- A div: a mini-app named in the title is a card, which a heading cannot hold. -->
					<div
						role="heading"
						aria-level="2"
						class="text-[15px] leading-snug font-semibold [&_[data-link-embed]]:font-normal"
					>
						<RichText
							text={record.title}
							detectLinks
							embeds={descriptionLinkEmbeds}
							by={did}
							class="leading-snug font-semibold"
						/>
					</div>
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
		class="line page max-sm:min-h-0 max-sm:flex-1 max-sm:border-t lg:sticky lg:top-14 lg:h-[calc(100dvh-3.5rem)] lg:border-l max-sm:[&_textarea]:text-base {low.current
			? 'h-full min-h-0 border-l [&_textarea]:text-base'
			: 'sm:max-lg:h-[70dvh] sm:max-lg:border-t'} {keyboard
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
