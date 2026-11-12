<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { causeLabel, postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { postState } from '#lib/state/shadow.svelte.js';
	import { compact, displayName, fullDate, plural } from '#lib/util/format.js';
	import { postHref, profileHref } from '#lib/util/uri.js';
	import FollowButton from '../FollowButton.svelte';
	import Text from '../Text.svelte';
	import UserAvatar from '../UserAvatar.svelte';
	import Embed from './Embed.svelte';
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
	let shadow = $derived(postState(post));
	let href = $derived(postHref(post));
	let ui = $derived(postUi(post, 'view', session.moderation));
	let media = $derived(postUi(post, 'media', session.moderation));
	let revealed = $state(false);
	let collapsed = $derived(ui.blurs.length > 0 && !revealed);
	let counts = $derived(
		[
			{
				n: shadow.repostCount,
				label: plural(shadow.repostCount, 'repost'),
				href: `${href}/reposted-by`
			},
			{ n: shadow.quoteCount, label: plural(shadow.quoteCount, 'quote'), href: `${href}/quotes` },
			{ n: shadow.likeCount, label: plural(shadow.likeCount, 'like'), href: `${href}/liked-by` }
		].filter((c) => c.n > 0)
	);
</script>

<article class="border-b line px-4">
	<div class="flex items-center gap-3">
		<div class="flex flex-col items-center self-stretch">
			<div class="h-3 w-0.5 {lineAbove ? 'bg-base-300 dark:bg-base-700' : ''}"></div>
			<UserAvatar profile={post.author} size={48} />
		</div>
		<a href={profileHref(post.author)} class="min-w-0 flex-1 pt-3">
			<span class="block truncate leading-snug font-semibold hover:underline"
				>{displayName(post.author)}</span
			>
			<span class="block truncate text-sm muted">@{post.author.handle}</span>
		</a>
		<div class="pt-3"><FollowButton profile={post.author} /></div>
	</div>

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
			<div class="mt-3">
				<Embed
					embed={post.embed}
					blurMedia={media.blurs.length > 0}
					blurLabel={causeLabel(media.blurs[0])}
					noOverride={media.noOverride}
				/>
			</div>
		{/if}
		{#if ui.alerts.length || ui.informs.length}
			<p class="mt-2 text-xs muted">{[...ui.alerts, ...ui.informs].map(causeLabel).join(' · ')}</p>
		{/if}
	{/if}

	<p class="mt-3 text-sm muted">
		<time datetime={record.createdAt}>{fullDate(record.createdAt ?? post.indexedAt)}</time>
	</p>
	{#if post.viewer?.replyDisabled}
		<p class="mt-1 text-sm muted">Replies are limited by the author.</p>
	{/if}

	{#if counts.length}
		<div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t line py-3 text-sm">
			{#each counts as count (count.label)}
				<a href={count.href} class="hover:underline">
					<span class="font-semibold">{compact(count.n)}</span>
					<span class="muted">{count.label}</span>
				</a>
			{/each}
		</div>
	{/if}

	<div class="border-t line py-1 {counts.length ? '' : 'mt-3'}">
		<PostActions {post} large {onreply} />
	</div>
</article>
