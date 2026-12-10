<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { Icon } from '@atmo-dev/kit';
	import { blobImage, formatCount } from '@atmo-dev/kit/streamplace-data';
	import { PublicationIcon } from '@atmo-dev/kit/articles';
	import { BookOpen, CalendarDays, Images as ImagesIcon, Play } from '@sketchyicons/svelte';
	import { imageUrl } from '#lib/apps/blog/images.js';
	import { hostOf, publicationHref, readerHref } from '#lib/apps/blog/links.js';
	import { opensHere } from '#lib/apps/blog/records.js';
	import { blogSettings } from '#lib/apps/blog/settings.svelte.js';
	import { eventHref, type EventResponse } from '#lib/apps/events/api.js';
	import EventEmbed from '#lib/apps/events/EventEmbed.svelte';
	import { channelHref } from '#lib/apps/streamplace/links.js';
	import { claimPlayback } from '#lib/apps/streamplace/playback.js';
	import type { AtmosphereItem } from '#lib/atmosphere/types.js';
	import { retainRowLayout } from '#lib/feed-layout.js';
	import { seedProfile } from '#lib/prefetch.js';
	import { seed } from '#lib/state/query.svelte.js';
	import { settings, showPhotos } from '#lib/state/ui.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import { actorId, profileHref } from '#lib/util/uri.js';
	import UserAvatar from '../UserAvatar.svelte';
	import Gallery from './Gallery.svelte';
	import Images from './Images.svelte';

	let {
		item,
		border = true
	}: {
		item: AtmosphereItem;
		border?: boolean;
	} = $props();

	let revealed = $state(false);
	let playing = $state(false);
	let volume = $state(1);
	let muted = $state(false);

	let actor = $derived(actorId(item.author));
	let goingFriends = $derived(item.kind === 'event' ? (item.goingFriends ?? []) : []);
	let lead = $derived(goingFriends[0] ?? item.author);
	let verb = $derived.by(() => {
		switch (item.kind) {
			case 'blog':
				return 'wrote:';
			case 'event':
				if (goingFriends.length > 1) {
					const rest = goingFriends.length - 1;
					return `and ${rest} ${rest === 1 ? 'other' : 'others'} are going to:`;
				}
				return goingFriends.length ? 'is going to:' : 'is hosting:';
			case 'grain':
				return 'shared a photo gallery:';
			case 'livestream':
				return 'is streaming live:';
		}
	});
	let blogHere = $derived(
		item.kind === 'blog' && opensHere(item.post, blogSettings.open, item.inline)
	);
	let timestamp = $derived(
		item.createdAt ??
			(item.kind === 'blog'
				? item.post.publishedAt
				: item.kind === 'grain'
					? item.gallery.createdAt
					: item.kind === 'livestream'
						? item.stream.record.createdAt
						: undefined)
	);
	let primaryLink = $derived.by((): { href: string; external: boolean } => {
		switch (item.kind) {
			case 'blog':
				return {
					href: blogHere ? readerHref(actor, item.post.rkey) : item.post.url,
					external: !blogHere
				};
			case 'event':
				return { href: eventHref(actor, item.rkey), external: false };
			case 'grain':
				return { href: item.gallery.url, external: true };
			case 'livestream':
				return { href: channelHref(actor), external: false };
		}
	});
	let provenance = $derived.by((): { label: string; href: string; external: boolean } => {
		switch (item.kind) {
			case 'blog':
				return { label: 'Article', href: '/blog', external: false };
			case 'event':
				return { label: 'Event', href: '/events', external: false };
			case 'grain':
				return { label: 'Grain ↗', href: item.gallery.url, external: true };
			case 'livestream':
				return { label: 'Live', href: channelHref(actor), external: false };
		}
	});
	let inAppHref = $derived(primaryLink.external ? undefined : primaryLink.href);

	// Content warnings hide the body until clicked; covered media on non-blog items also gates behind Show.
	let warnText = $derived(
		item.warning || (item.covered && item.kind !== 'blog' ? 'Content warning' : undefined)
	);
	let gated = $derived(!!warnText && !revealed);
	let hideBlogCover = $derived((item.covered || !!item.warning) && !revealed);

	let grainPhotos = $derived(
		item.kind === 'grain'
			? item.gallery.photos.map((photo) => ({
					src: photo.fullsize,
					thumbnail: photo.thumb,
					alt: photo.alt,
					width: photo.aspectRatio?.width,
					height: photo.aspectRatio?.height
				}))
			: []
	);
	let streamThumb = $derived(
		item.kind === 'livestream'
			? blobImage(item.stream.author.did, item.stream.record?.thumb, 'feed_thumbnail')
			: undefined
	);
	let streamPoster = $derived(
		item.kind === 'livestream'
			? blobImage(item.stream.author.did, item.stream.record?.thumb, 'feed_fullsize') || streamThumb
			: undefined
	);
	let streamViewers = $derived(
		item.kind === 'livestream' ? (item.stream.viewerCount?.count ?? 0) : 0
	);
	let streamTitle = $derived(
		item.kind === 'livestream' ? item.stream.record?.title || 'Live stream' : ''
	);

	function seedEvent(eventActor: string, rkey: string, data: EventResponse) {
		seed(`embed:event:${eventActor}/${rkey}`, data);
		if (data.did && data.did !== eventActor) seed(`embed:event:${data.did}/${rkey}`, data);
		return { actor: eventActor, rkey };
	}

	function inView(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) playing = false;
			},
			{ rootMargin: '200px 0px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}
	beforeNavigate(() => (playing = false));
	$effect(() => {
		if (playing) return claimPlayback(() => (playing = false));
	});
	$effect(() => {
		if (gated) playing = false;
	});

	const interactive = 'a,button,video,input,textarea,[role=menu],[data-no-nav],[data-quote]';
	function activate() {
		if (item.kind === 'grain') {
			if (gated) return;
			if (grainPhotos.length) showPhotos(grainPhotos, 0);
			else window.open(item.gallery.url, '_blank', 'noopener,noreferrer');
			return;
		}
		if (primaryLink.external) window.open(primaryLink.href, '_blank', 'noopener,noreferrer');
		else void goto(primaryLink.href);
	}

	let pressed = false;
	function press(event: MouseEvent) {
		pressed = false;
		if (item.kind === 'grain' || primaryLink.external) return;
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
			return;
		if ((event.target as HTMLElement).closest(interactive)) return;
		pressed = true;
		void goto(primaryLink.href);
	}
	function open(event: MouseEvent) {
		if (pressed) return void (pressed = false);
		if ((event.target as HTMLElement).closest(interactive)) return;
		if ((event.metaKey || event.ctrlKey) && item.kind !== 'grain') {
			window.open(primaryLink.href, '_blank', 'noopener,noreferrer');
			return;
		}
		activate();
	}
	function key(event: KeyboardEvent) {
		if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
		event.preventDefault();
		activate();
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<article
	class="relative cursor-pointer line px-4 hover:bg-base-100/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-700 dark:hover:bg-base-900/40 dark:focus-visible:outline-accent-300 {settings.hidePostLines
		? 'rounded-panel'
		: border
			? 'border-b'
			: ''}"
	tabindex="0"
	data-feed-row
	data-atmosphere-kind={item.kind}
	data-atmosphere-uri={item.uri}
	data-prefetch={inAppHref}
	{@attach retainRowLayout}
	onpointerenter={() => seedProfile(lead)}
	onfocusin={() => seedProfile(lead)}
	ontouchstart={() => seedProfile(lead)}
	onmousedown={press}
	onclick={open}
	onkeydown={key}
>
	<div class="flex gap-3">
		<div class="flex shrink-0 flex-col items-center">
			<div class="h-3 w-0.5"></div>
			<UserAvatar profile={lead} />
		</div>

		<div class="min-w-0 flex-1 pt-3 pb-3">
			<div
				data-atmosphere-activity
				class="flex min-w-0 items-center gap-1.5 text-[15px] leading-snug"
			>
				{#if item.kind === 'livestream'}
					<span class="grid size-[15px] shrink-0 place-items-center" aria-hidden="true">
						<span class="size-2 animate-pulse rounded-full bg-accent-500"></span>
					</span>
				{:else}
					<span class="shrink-0 muted" aria-hidden="true">
						<Icon
							img={item.kind === 'blog'
								? BookOpen
								: item.kind === 'event'
									? CalendarDays
									: ImagesIcon}
							size={15}
						/>
					</span>
				{/if}
				<span class="min-w-0 truncate">
					<a href={profileHref(lead)} class="font-semibold hover-action">{displayName(lead)}</a>
					<span class="muted" data-atmosphere-verb>{verb}</span>
				</span>
				{#if timestamp && item.kind !== 'livestream'}
					<span class="muted" aria-hidden="true">·</span>
					<a
						href={primaryLink.href}
						target={primaryLink.external ? '_blank' : undefined}
						rel={primaryLink.external ? 'noopener noreferrer' : undefined}
						class="shrink-0 hover-action muted"
						title={fullDate(timestamp)}
					>
						{ago(timestamp)}
					</a>
				{/if}
				<a
					href={provenance.href}
					target={provenance.external ? '_blank' : undefined}
					rel={provenance.external ? 'noopener noreferrer' : undefined}
					data-atmosphere-provenance
					class="ml-auto max-w-36 shrink-0 truncate pl-2 text-xs hover-action muted"
				>
					{provenance.label}
				</a>
			</div>

			{#if warnText}
				<div
					data-no-nav
					data-atmosphere-warning
					class="mt-1.5 flex items-center justify-between gap-3 rounded-ui border line px-3 py-2"
				>
					<span class="text-sm muted">{warnText}</span>
					<button
						type="button"
						class="cursor-pointer text-sm font-medium action"
						onclick={() => (revealed = !revealed)}
					>
						{revealed ? 'Hide' : 'Show'}
					</button>
				</div>
			{/if}

			{#if !gated}
				{#if item.kind === 'blog'}
					<div
						data-atmosphere-card
						class="group/card mt-2 flex items-start gap-3 overflow-hidden rounded-ui border line p-3"
					>
						<div class="min-w-0 flex-1">
							{#if item.post.publicationName}
								<a
									href={item.post.publication
										? publicationHref(actor, item.post.publication)
										: '/blog'}
									class="flex w-fit max-w-full items-center gap-1.5 text-xs font-medium hover-action muted"
								>
									{#if !hideBlogCover}
										<PublicationIcon
											name={item.post.publicationName}
											src={item.post.publicationIcon
												? imageUrl(item.post.did, item.post.publicationIcon, 'icon')
												: undefined}
											size={16}
										/>
									{/if}
									<span class="truncate">{item.post.publicationName}</span>
								</a>
							{/if}
							<a
								href={primaryLink.href}
								target={primaryLink.external ? '_blank' : undefined}
								rel={primaryLink.external ? 'noopener noreferrer' : undefined}
								data-sveltekit-preload-code={blogHere ? 'hover' : undefined}
								class="mt-1 block text-[16px] leading-snug font-semibold text-balance group-hover/card:action"
							>
								{item.post.title}
							</a>
							{#if item.post.description}
								<p class="mt-1 line-clamp-2 text-sm leading-snug muted">
									{item.post.description}
								</p>
							{/if}
							{#if !blogHere}
								<p class="mt-1.5 truncate text-xs muted">{hostOf(item.post.url)} ↗</p>
							{/if}
						</div>
						{#if item.post.cover && !hideBlogCover}
							<img
								src={imageUrl(item.post.did, item.post.cover, 'thumbnail')}
								alt=""
								loading="lazy"
								class="aspect-[4/3] w-24 shrink-0 rounded-ui recess object-cover sm:w-28"
							/>
						{/if}
					</div>
				{:else if item.kind === 'event'}
					{@const eventRef = seedEvent(actor, item.rkey, item.event)}
					<div class="mt-2">
						<EventEmbed
							ref={eventRef}
							url={`https://atmo.rsvp/p/${encodeURIComponent(actor)}/e/${encodeURIComponent(item.rkey)}`}
						>
							{#snippet fallback()}
								<a
									href={eventHref(actor, item.rkey)}
									class="block rounded-ui border line px-3 py-2.5 text-[15px] font-semibold hover-action"
								>
									{item.event.value?.name || 'Event'}
								</a>
							{/snippet}
						</EventEmbed>
					</div>
				{:else if item.kind === 'grain'}
					{@const titled = !!item.gallery.title && item.gallery.title !== 'Untitled'}
					{@const count = item.gallery.photos.length}
					<div data-atmosphere-card class="mt-2 overflow-hidden rounded-ui border line p-3">
						{#if titled}
							<p class="text-[15px] leading-snug font-semibold">{item.gallery.title}</p>
						{/if}
						{#if item.gallery.description}
							<p class="mt-0.5 line-clamp-2 text-sm leading-snug muted">
								{item.gallery.description}
							</p>
						{/if}
						{#if count === 1}
							<div class={titled || item.gallery.description ? 'mt-2' : ''}>
								<Images images={item.gallery.photos} />
							</div>
						{:else if count > 1}
							<div
								class={titled || item.gallery.description ? 'mt-2' : ''}
								style="--bleed-l: 12px; --bleed-r: 12px"
							>
								<Gallery images={item.gallery.photos} />
							</div>
						{/if}
						<p class="mt-2 flex min-w-0 items-center gap-1.5 text-xs muted">
							<span class="shrink-0">{count} {count === 1 ? 'photo' : 'photos'}</span>
							{#if item.gallery.place}
								<span aria-hidden="true">·</span>
								<span class="min-w-0 truncate">{item.gallery.place}</span>
							{/if}
							<span aria-hidden="true">·</span>
							<a
								href={item.gallery.url}
								target="_blank"
								rel="noopener noreferrer"
								class="shrink-0 hover-action"
							>
								grain.social ↗
							</a>
						</p>
					</div>
				{:else if item.kind === 'livestream'}
					<div data-no-nav data-atmosphere-stream class="mt-2" {@attach inView}>
						<div class="overflow-hidden rounded-ui border line">
							<div class="relative aspect-video bg-black">
								{#if playing}
									{#await import('@atmo-dev/kit/streamplace') then { StreamPlayer }}
										<StreamPlayer
											user={item.stream.author.did}
											live
											poster={streamPoster}
											title={item.stream.record?.title}
											bind:volume
											bind:muted
										/>
									{/await}
								{:else}
									<button
										type="button"
										class="group/play absolute inset-0 grid cursor-pointer place-items-center"
										aria-label="Play {streamTitle}"
										onclick={() => (playing = true)}
									>
										{#if streamThumb}
											<img
												src={streamThumb}
												alt=""
												class="absolute inset-0 size-full object-cover"
											/>
										{/if}
										<span
											class="relative grid size-12 place-items-center rounded-full bg-black/60 text-white transition group-hover/play:bg-black/75"
										>
											<Icon img={Play} size={22} />
										</span>
										<span
											class="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white"
										>
											<span class="size-1.5 rounded-full bg-accent-500"></span>
											Live{#if streamViewers}&nbsp;· {formatCount(streamViewers)} watching{/if}
										</span>
									</button>
								{/if}
							</div>
							<a
								href={channelHref(actor)}
								data-sveltekit-preload-code="hover"
								class="group/link flex items-center gap-3 border-t line p-3"
							>
								<span class="min-w-0">
									<span
										class="line-clamp-2 block text-[15px] leading-snug font-semibold group-hover/link:action"
									>
										{streamTitle}
									</span>
								</span>
							</a>
						</div>
					</div>
				{/if}
			{/if}
		</div>
	</div>
</article>
