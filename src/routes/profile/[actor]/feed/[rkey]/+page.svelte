<script lang="ts">
	import { page } from '$app/state';
	import { Button, Icon, IconButton } from '@atmo-dev/kit';
	import { Heart, Pin, Plus, Rss, Share } from '@sketchyicons/svelte';
	import { createRecord, deleteRecord, share } from '#lib/actions.js';
	import { errorMessage, get, resolveDid } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import Text from '#lib/components/Text.svelte';
	import { removeFeed, savedFeed, saveFeed } from '#lib/saved-feeds.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { compact, plural } from '#lib/util/format.js';
	import { atUri, profileHref } from '#lib/util/uri.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let feed = $derived(
		query(`feed:${actor}/${rkey}`, async () =>
			get('app.bsky.feed.getFeedGenerator', {
				feed: atUri(await resolveDid(actor), 'app.bsky.feed.generator', rkey)
			})
		)
	);
	let view = $derived(feed.data?.view);
	let saved = $derived(view && savedFeed(view.uri));

	// Like state is local to this page; the generator view is refetched on return.
	let like = $state<string | null>();
	let liked = $derived(like !== undefined ? like : (view?.viewer?.like ?? null));
	let likeCount = $derived(
		Math.max(
			0,
			(view?.likeCount ?? 0) +
				(liked && !view?.viewer?.like ? 1 : !liked && view?.viewer?.like ? -1 : 0)
		)
	);
	let busy = false;
	async function toggleLike() {
		if (!view || busy || !session.require()) return;
		busy = true;
		const before = liked;
		try {
			if (before) {
				like = null;
				await deleteRecord(before);
			} else {
				like = 'pending';
				const res = await createRecord('app.bsky.feed.like', {
					subject: { uri: view.uri, cid: view.cid },
					createdAt: new Date().toISOString()
				});
				like = res.uri;
			}
		} catch (e) {
			like = before;
			toast(errorMessage(e));
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head
	>{#if view}<title>{view.displayName} · Atmo Social</title>{/if}</svelte:head
>

<PageHeader
	title={view?.displayName ?? 'Feed'}
	subtitle={view ? `by @${view.creator.handle}` : undefined}
>
	{#if view}
		<IconButton label="Share" onclick={() => share(page.url.pathname)}>
			<Icon img={Share} size={18} />
		</IconButton>
	{/if}
</PageHeader>

{#if view}
	<section class="border-b line px-4 py-4" aria-label="About this feed">
		<div class="flex items-center gap-3">
			{#if view.avatar}
				<img src={view.avatar} alt="" class="size-14 shrink-0 rounded-xl object-cover" />
			{:else}
				<span class="grid size-14 shrink-0 place-items-center rounded-xl recess muted">
					<Icon img={Rss} size={26} />
				</span>
			{/if}
			<div class="min-w-0 flex-1">
				<h2 class="truncate text-lg leading-tight font-semibold">{view.displayName}</h2>
				<p class="truncate text-sm muted">
					Feed by <a href={profileHref(view.creator)} class="hover:underline"
						>@{view.creator.handle}</a
					>
				</p>
			</div>
		</div>
		{#if view.description}
			<Text
				text={view.description}
				facets={view.descriptionFacets}
				detect
				class="mt-3 text-[15px] leading-snug"
			/>
		{/if}
		<div class="mt-3 flex flex-wrap items-center gap-2">
			{#if session.signedIn}
				<Button
					size="sm"
					variant={saved ? 'secondary' : 'primary'}
					onclick={() => (saved ? removeFeed(view.uri) : saveFeed(view.uri, 'feed', true))}
				>
					<Icon img={saved ? Pin : Plus} size={15} />
					{saved ? 'Pinned' : 'Pin to home'}
				</Button>
			{/if}
			<Button
				size="sm"
				variant="secondary"
				aria-pressed={!!liked}
				class={liked ? 'red' : ''}
				onclick={toggleLike}
			>
				<Icon
					img={Heart}
					size={15}
					fill={liked ? 'currentColor' : 'none'}
					class={liked ? 'action' : ''}
				/>
				{compact(likeCount)}
				{plural(likeCount, 'like')}
			</Button>
		</div>
	</section>
	{#if feed.data && !feed.data.isOnline}
		<p class="border-b line px-4 py-3 text-sm muted">This feed is currently offline.</p>
	{/if}
	<PostFeed source={{ type: 'feed', uri: view.uri }} empty="This feed is empty" poll />
{:else if feed.error}
	<p class="px-6 py-14 text-center text-sm muted">{feed.error}</p>
{:else}
	<Spinner />
{/if}
