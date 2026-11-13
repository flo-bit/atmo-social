<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { causeLabel, postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { settings } from '#lib/state/ui.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';
	import FollowButton from '../FollowButton.svelte';
	import Text from '../Text.svelte';
	import UserAvatar from '../UserAvatar.svelte';
	import Embed from './Embed.svelte';
	import Labels from './Labels.svelte';
	import PostActions from './PostActions.svelte';

	// The focused post of a thread, shown larger with full details.
	let {
		post,
		lineAbove = false,
		onreply
	}: {
		post: AppBskyFeedDefs.PostView;
		lineAbove?: boolean;
		onreply?: (uri: string) => void;
	} = $props();

	let record = $derived(
		post.record as { text?: string; facets?: unknown; createdAt?: string; langs?: string[] }
	);
	let ui = $derived(postUi(post, 'view', session.moderation));
	let media = $derived(postUi(post, 'media', session.moderation));
	let revealed = $state(false);
	let collapsed = $derived(ui.blurs.length > 0 && !revealed);
</script>

<article class="line px-4 {settings.hidePostLines ? '' : 'border-b'}">
	<div class="flex items-center gap-3">
		<div class="flex flex-col items-center self-stretch">
			<div class="h-3 w-0.5 {lineAbove ? 'bg-base-300 dark:bg-base-700' : ''}"></div>
			<UserAvatar profile={post.author} size={48} />
		</div>
		<a href={profileHref(post.author)} class="min-w-0 flex-1 pt-3">
			<span class="block truncate leading-snug font-semibold hover:underline"
				>{displayName(post.author)}</span
			>
			<span class="flex min-w-0 gap-1.5 text-sm muted">
				<span class="truncate">@{post.author.handle}</span>
				<span aria-hidden="true">·</span>
				<time
					class="shrink-0"
					datetime={record.createdAt}
					title={fullDate(record.createdAt ?? post.indexedAt)}
					>{ago(record.createdAt ?? post.indexedAt)}</time
				>
			</span>
		</a>
		<div class="pt-3"><FollowButton profile={post.author} /></div>
	</div>

	<Labels {ui} class="mt-2.5" />

	{#if ui.blurs.length}
		<div class="mt-3 flex items-center justify-between gap-3 rounded-ui border line px-3 py-2">
			<span class="text-sm muted">{causeLabel(ui.blurs[0])}</span>
			{#if !ui.noOverride}
				<button
					type="button"
					class="cursor-pointer text-sm font-medium action hover:underline"
					onclick={() => (revealed = !revealed)}>{revealed ? 'Hide' : 'Show'}</button
				>
			{/if}
		</div>
	{/if}

	{#if !collapsed}
		{#if record.text}
			<Text text={record.text} facets={record.facets} class="mt-3 text-lg leading-snug" />
		{/if}
		{#if post.embed}
			<div class="mt-3" style="--bleed-l: 16px; --bleed-r: 16px">
				<Embed
					embed={post.embed}
					blurMedia={media.blurs.length > 0}
					blurLabel={causeLabel(media.blurs[0])}
					noOverride={media.noOverride}
				/>
			</div>
		{/if}
	{/if}

	<div class="mt-3 border-t line py-1">
		<PostActions {post} large {onreply} />
	</div>
</article>
