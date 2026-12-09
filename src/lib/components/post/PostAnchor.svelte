<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { causeLabel, postUi } from '#lib/moderation.js';
	import { shownText, sourceOf } from '#lib/translation/state.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { shownEmbed } from '#lib/state/shadow.svelte.js';
	import { anchorReplyKey, settings } from '#lib/state/ui.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import type { ThreadNumber } from '#lib/prefetch.js';
	import { profileHref } from '#lib/util/uri.js';
	import FollowButton from '../FollowButton.svelte';
	import Text from '../Text.svelte';
	import UserAvatar from '../UserAvatar.svelte';
	import Embed from './Embed.svelte';
	import { tilePointer } from '#lib/apps/tiles/index.js';
	import Labels from './Labels.svelte';
	import PostActions from './PostActions.svelte';
	import Translation from './Translation.svelte';

	// The focused post of a thread, shown larger with full details.
	let {
		post,
		thread,
		lineAbove = false,
		onreply
	}: {
		post: AppBskyFeedDefs.PostView;
		/** Position in the author's own thread. */
		thread?: ThreadNumber;
		lineAbove?: boolean;
		onreply?: (uri: string) => void;
	} = $props();

	let record = $derived(
		post.record as { text?: string; facets?: unknown; createdAt?: string; langs?: string[] }
	);
	// The embed already shows where a closing link to it leads.
	let source = $derived(sourceOf(post.uri, post.cid, post.record, post.embed));
	let body = $derived(shownText(source));
	let ui = $derived(postUi(post, 'view', session.moderation));
	let media = $derived(postUi(post, 'media', session.moderation));
	let revealed = $state(false);
	let collapsed = $derived(ui.blurs.length > 0 && !revealed);
</script>

{#snippet number()}
	{#if thread}
		<span class="ml-1 text-[0.87em] whitespace-nowrap muted">
			<span class="sr-only">Post {thread.index} of {thread.count}</span>
			<span aria-hidden="true">{thread.index}/{thread.count}</span>
		</span>
	{/if}
{/snippet}

<article
	class="line px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300 {settings.hidePostLines
		? ''
		: 'border-b'}"
	data-post-uri={post.uri}
>
	<div class="flex items-center gap-3">
		<div class="flex flex-col items-center self-stretch">
			<!-- In line with the narrower avatars of the posts above. -->
			<div
				class="ml-[13px] h-3 w-0.5 self-start {lineAbove ? 'bg-base-300 dark:bg-base-700' : ''}"
			></div>
			<UserAvatar profile={post.author} size={48} />
		</div>
		<a href={profileHref(post.author)} class="min-w-0 flex-1 pt-3">
			<span class="block truncate leading-snug font-semibold hover-action">
				{displayName(post.author)}
			</span>
			<span class="flex min-w-0 gap-1.5 text-sm muted">
				<span class="truncate">@{post.author.handle}</span>
				<span aria-hidden="true">·</span>
				<time
					class="shrink-0"
					datetime={record.createdAt}
					title={fullDate(record.createdAt ?? post.indexedAt)}
				>
					{ago(record.createdAt ?? post.indexedAt)}
				</time>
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
					class="cursor-pointer text-sm font-medium action"
					onclick={() => (revealed = !revealed)}
				>
					{revealed ? 'Hide' : 'Show'}
				</button>
			{/if}
		</div>
	{/if}

	{#if !collapsed}
		{#if body.text}
			<Text
				text={body.text}
				facets={body.facets}
				markdown
				note={thread && number}
				class="mt-3 text-lg leading-snug"
			/>
		{:else if thread}
			<p class="mt-3 text-lg leading-snug">{@render number()}</p>
		{/if}
		<Translation post={source} class="mt-2" />
		{#if post.embed}
			<div class="mt-3" style="--bleed-l: 16px; --bleed-r: 16px">
				<Embed
					embed={shownEmbed(post)}
					tile={tilePointer(post.record)}
					blurMedia={media.blurs.length > 0}
					blurLabel={causeLabel(media.blurs[0])}
					noOverride={media.noOverride}
				/>
			</div>
		{/if}
	{/if}

	<div class="mt-3 border-t line py-1">
		<PostActions {post} large {onreply} replyKey={anchorReplyKey(post.uri)} />
	</div>
</article>
