<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import { Icon } from '@atmo-dev/kit';
	import { blobImage, formatCount } from '@atmo-dev/kit/streamplace-data';
	import { watchLinks } from '@atmo-dev/kit/watch-data';
	import {
		BookOpen,
		CalendarDays,
		Clapperboard,
		CodeXml,
		Images as ImagesIcon,
		Play,
		Share
	} from '@sketchyicons/svelte';
	import { share } from '#lib/actions.js';
	import BlogActions from '#lib/apps/blog/BlogActions.svelte';
	import { imageUrl } from '#lib/apps/blog/images.js';
	import { hostOf, publicationHref, readerHref } from '#lib/apps/blog/links.js';
	import { opensHere } from '#lib/apps/blog/records.js';
	import { blogSettings } from '#lib/apps/blog/settings.svelte.js';
	import { eventHref, type EventResponse } from '#lib/apps/events/api.js';
	import EventEmbed from '#lib/apps/events/EventEmbed.svelte';
	import GrainActions from '#lib/apps/grain/GrainActions.svelte';
	import { channelHref } from '#lib/apps/streamplace/links.js';
	import { claimPlayback } from '#lib/apps/streamplace/playback.js';
	import { writerFor } from '#lib/apps/tangled/write.js';
	import { links } from '#lib/apps/watch/links.js';
	import { session } from '#lib/state/session.svelte.js';
	import { whenNear } from '#lib/util/near.js';
	import { whenSeen } from '#lib/atmosphere/seen.js';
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

	let near = $state(false);
	let viewer = $derived(near ? (session.did ?? undefined) : undefined);
	let write = $derived(viewer ? writerFor(viewer) : undefined);
	let revealed = $state(false);
	let playing = $state(false);
	let volume = $state(1);
	let muted = $state(false);

	let actor = $derived(actorId(item.author));
	let goingFriends = $derived(item.kind === 'event' ? (item.goingFriends ?? []) : []);
	let lead = $derived(goingFriends[0] ?? item.author);
	let verb = $derived.by(() => {
		switch (item.kind) {
			case 'repo':
				return 'shared a repository';
			case 'blog':
				return item.post.publicationName ? 'wrote in' : 'wrote';
			case 'event':
				if (goingFriends.length > 1) {
					const rest = goingFriends.length - 1;
					return `and ${rest} ${rest === 1 ? 'other' : 'others'} are going`;
				}
				return goingFriends.length ? 'is going' : 'is hosting';
			case 'grain': {
				const count = item.gallery.photos.length;
				return `shared ${count} ${count === 1 ? 'photo' : 'photos'}${item.gallery.place ? ` · ${item.gallery.place}` : ''}`;
			}
			case 'livestream':
				return streamViewers ? `is live · ${formatCount(streamViewers)} watching` : 'is live';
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
			case 'review':
				// Hydration checks both the exact review URI and its record key.
				return { href: watchLinks().review(item.review)!, external: true };
			case 'repo':
				return { href: item.repo.url, external: true };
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
			case 'review':
				return { label: 'Movies & TV', href: '/watch', external: false };
			case 'repo':
				return { label: 'Tangled ↗', href: item.repo.url, external: true };
			case 'blog':
				return { label: 'Article', href: '/blog', external: false };
			case 'event':
				return { label: 'Event', href: '/events', external: false };
			case 'grain':
				return { label: 'Gallery on Grain ↗', href: item.gallery.url, external: true };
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

{#snippet header()}
	<div data-atmosphere-activity class="flex min-w-0 items-center gap-2 text-[15px] leading-snug">
		<UserAvatar profile={lead} size={24} />
		<span class="min-w-0 truncate">
			<a href={profileHref(lead)} class="font-semibold hover-action">{displayName(lead)}</a>
			<span class="muted" data-atmosphere-verb>{verb}</span>
			{#if item.kind === 'blog' && item.post.publicationName}
				<a
					href={item.post.publication ? publicationHref(actor, item.post.publication) : '/blog'}
					class="hover-action muted"
				>
					{item.post.publicationName}
				</a>
			{/if}
		</span>
		{#if timestamp && item.kind !== 'livestream'}
			<span class="muted" aria-hidden="true">·</span>
			<span class="shrink-0 muted" title={fullDate(timestamp)}>{ago(timestamp)}</span>
		{/if}
		<a
			href={provenance.href}
			target={provenance.external ? '_blank' : undefined}
			rel={provenance.external ? 'noopener noreferrer' : undefined}
			data-atmosphere-provenance
			class="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-[11px] font-semibold tracking-wide hover-action muted uppercase"
		>
			{#if item.kind === 'livestream'}
				<span class="size-2 animate-pulse rounded-full bg-red-500 motion-reduce:animate-none"
				></span>
			{:else}
				<Icon
					img={item.kind === 'blog'
						? BookOpen
						: item.kind === 'event'
							? CalendarDays
							: item.kind === 'repo'
								? CodeXml
								: ImagesIcon}
					size={13}
				/>
			{/if}
			<span class="max-sm:sr-only">{provenance.label}</span>
		</a>
	</div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<article
	class="relative cursor-pointer line bg-base-100/70 px-4 pt-3 pb-3.5 hover:bg-base-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-700 dark:bg-base-900/50 dark:hover:bg-base-900/80 dark:focus-visible:outline-accent-300 {settings.hidePostLines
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
	{@attach whenSeen(item.uri)}
	onpointerenter={() => seedProfile(lead)}
	onfocusin={() => seedProfile(lead)}
	ontouchstart={() => seedProfile(lead)}
	onmousedown={press}
	onclick={open}
	onkeydown={key}
>
	{#if item.kind !== 'review'}{@render header()}{/if}

	{#if warnText}
		<div
			data-no-nav
			data-atmosphere-warning
			class="mt-2 flex items-center justify-between gap-3 rounded-ui border line px-3 py-2"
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

	{#if item.kind === 'blog'}
		<div class="mt-1.5 flex items-start gap-3">
			<div class="min-w-0 flex-1">
				<a
					href={primaryLink.href}
					target={primaryLink.external ? '_blank' : undefined}
					rel={primaryLink.external ? 'noopener noreferrer' : undefined}
					data-sveltekit-preload-code={blogHere ? 'hover' : undefined}
					class="block text-lg leading-tight font-bold tracking-tight text-balance hover-action"
				>
					{item.post.title}
				</a>
				{#if item.post.description && !gated}
					<p class="mt-1 line-clamp-2 text-[15px] leading-snug muted">{item.post.description}</p>
				{/if}
				{#if !blogHere}
					<p class="mt-1.5 truncate text-[13px] muted">{hostOf(item.post.url)} ↗</p>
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
	{:else if !gated && item.kind === 'review'}
		{@const review = item.review}
		{#await import('@atmo-dev/kit/watch')}
			{review.media.title}
		{:then { ReviewCard }}
			<ReviewCard {review} {links} compact class="p-0 sm:p-0" />
		{:catch}
			<a href={primaryLink.href} target="_blank" rel="noopener noreferrer">{review.media.title}</a>
		{/await}
	{:else if !gated && item.kind === 'repo'}
		{@const repo = item.repo}
		<div class="mt-2" {@attach whenNear(() => (near = true))}>
			{#await import('@atmo-dev/kit/tangled')}
				{repo.name}
			{:then { TangledRepoCard }}
				{#key viewer}
					<TangledRepoCard {repo} owner={false} {viewer} {write} />
				{/key}
			{:catch}
				<a href={repo.url} target="_blank" rel="noopener noreferrer">{repo.name}</a>
			{/await}
		</div>
	{:else if !gated && item.kind === 'event'}
		{@const eventRef = seedEvent(actor, item.rkey, item.event)}
		<div class="mt-2">
			<EventEmbed
				ref={eventRef}
				url={`https://atmo.rsvp/p/${encodeURIComponent(actor)}/e/${encodeURIComponent(item.rkey)}`}
			>
				{#snippet fallback()}
					<a
						href={eventHref(actor, item.rkey)}
						class="block text-lg leading-tight font-bold tracking-tight hover-action"
					>
						{item.event.value?.name || 'Event'}
					</a>
				{/snippet}
			</EventEmbed>
		</div>
	{:else if !gated && item.kind === 'grain'}
		{@const titled = !!item.gallery.title && item.gallery.title !== 'Untitled'}
		{@const count = item.gallery.photos.length}
		{#if titled}
			<p class="mt-1.5 text-lg leading-tight font-bold tracking-tight">{item.gallery.title}</p>
		{/if}
		{#if item.gallery.description}
			<p class="mt-1 line-clamp-2 text-[15px] leading-snug muted">{item.gallery.description}</p>
		{/if}
		{#if count === 1}
			<div class="mt-2"><Images images={item.gallery.photos} /></div>
		{:else if count > 1}
			<div class="mt-2" style="--bleed-l: 16px; --bleed-r: 16px">
				<Gallery images={item.gallery.photos} />
			</div>
		{/if}
	{:else if !gated && item.kind === 'livestream'}
		<div data-no-nav data-atmosphere-stream class="mt-2" {@attach inView}>
			<div class="relative aspect-video overflow-hidden rounded-ui bg-black">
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
							<img src={streamThumb} alt="" class="absolute inset-0 size-full object-cover" />
						{/if}
						<span
							class="relative grid size-12 place-items-center rounded-full bg-black/60 text-white transition group-hover/play:bg-black/75"
						>
							<Icon img={Play} size={22} />
						</span>
					</button>
				{/if}
			</div>
		</div>
		<a
			href={channelHref(actor)}
			data-sveltekit-preload-code="hover"
			class="mt-2 line-clamp-2 block text-lg leading-tight font-bold tracking-tight hover-action"
		>
			{streamTitle}
		</a>
	{/if}
	<footer data-no-nav data-atmosphere-actions class="mt-1.5 flex items-center gap-5">
		{#if !gated && item.kind === 'blog'}
			<BlogActions post={item.post} />
		{:else if !gated && item.kind === 'grain'}
			<div class="w-40 max-w-full">
				{#key session.did}
					<GrainActions gallery={item.gallery} />
				{/key}
			</div>
		{:else if item.kind === 'review'}
			<a
				href="/watch"
				data-atmosphere-provenance
				class="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide hover-action muted uppercase"
			>
				<Icon img={Clapperboard} size={13} />{provenance.label}
			</a>
		{/if}
		<button
			type="button"
			class="-m-1.5 ml-auto flex min-h-9 cursor-pointer items-center rounded-full p-1.5 muted transition-transform duration-75 hover:text-base-950 focus-visible:outline-2 focus-visible:outline-accent-700 active:scale-90 motion-reduce:transition-none dark:hover:text-base-50 dark:focus-visible:outline-accent-300"
			aria-label="Share"
			onclick={() => share(primaryLink.href)}
		>
			<Icon img={Share} size={17} />
		</button>
	</footer>
</article>
