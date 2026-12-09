<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { Icon, IconButton } from '@atmo-dev/kit';
	import { Pin, Plus, Rss } from '@sketchyicons/svelte';
	import { seedFeedInfo } from '#lib/prefetch.js';
	import { removeFeed, savedFeed, saveFeed } from '#lib/saved-feeds.js';
	import { session } from '#lib/state/session.svelte.js';
	import { compact } from '#lib/util/format.js';
	import { recordHref } from '#lib/util/uri.js';

	let { feed }: { feed: AppBskyFeedDefs.GeneratorView } = $props();
	let saved = $derived(savedFeed(feed.uri));
	// The feed's own page can start from this view.
	$effect(() => seedFeedInfo(feed));
</script>

<div class="flex gap-3 border-b line px-4 py-3">
	<a href={recordHref(feed.uri, feed.creator)} class="flex min-w-0 flex-1 gap-3">
		{#if feed.avatar}
			<img src={avatarThumb(feed.avatar)} alt="" class="size-10 shrink-0 rounded-lg object-cover" />
		{:else}
			<span class="grid size-10 shrink-0 place-items-center rounded-lg recess muted">
				<Icon img={Rss} size={20} />
			</span>
		{/if}
		<span class="min-w-0 flex-1">
			<span class="block truncate text-[15px] leading-snug font-semibold">{feed.displayName}</span>
			<span class="block truncate text-sm muted">
				by @{feed.creator.handle}{feed.likeCount ? ` · ${compact(feed.likeCount)} likes` : ''}
			</span>
			{#if feed.description}
				<span class="mt-1 line-clamp-2 block text-sm leading-snug wrap-anywhere">
					{feed.description}
				</span>
			{/if}
		</span>
	</a>
	{#if session.signedIn}
		<IconButton
			label={saved ? 'Remove from my feeds' : 'Add to my feeds'}
			size="sm"
			class={saved ? 'action' : ''}
			aria-pressed={!!saved}
			onclick={() => (saved ? removeFeed(feed.uri) : saveFeed(feed.uri, 'feed', true))}
		>
			<Icon img={saved ? Pin : Plus} size={18} />
		</IconButton>
	{/if}
</div>
