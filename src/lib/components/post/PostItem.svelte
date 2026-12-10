<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { Icon } from '@atmo-dev/kit';
	import { Pin, Repeat2, Reply } from '@sketchyicons/svelte';
	import { retainRowLayout } from '#lib/feed-layout.js';
	import { postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { isDeleted } from '#lib/state/shadow.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import { parseAtUri, postHref, profileHref } from '#lib/util/uri.js';
	import UserAvatar from '../UserAvatar.svelte';
	import { report, type Feedback } from '#lib/feed-feedback.js';
	import { seedPost, whenRead, type ThreadNumber } from '#lib/prefetch.js';
	import { settings } from '#lib/state/ui.svelte.js';
	import Labels from './Labels.svelte';
	import PostActions from './PostActions.svelte';
	import PostBody from './PostBody.svelte';

	let {
		post,
		reason,
		replyTo,
		thread,
		via,
		lineAbove = false,
		lineBelow = false,
		border = true,
		feedback,
		context = 'list',
		pending = false
	}: {
		post: AppBskyFeedDefs.PostView;
		pending?: boolean;
		/** Repost or pin attribution from a feed. */
		reason?: any;
		/** Author being replied to, when the parent is not rendered above. */
		replyTo?: { did: string; handle: string; displayName?: string };
		/** Position in the author's own thread. */
		thread?: ThreadNumber;
		/** Where a mixed feed took this post from. */
		via?: { label: string; href?: string };
		lineAbove?: boolean;
		lineBelow?: boolean;
		border?: boolean;
		/** The custom feed this row came from, for interaction reports. */
		feedback?: Feedback;
		/** Thread views apply the more lenient content-view moderation. */
		context?: 'list' | 'view';
	} = $props();

	let record = $derived(
		post.record as { createdAt?: string; reply?: { parent?: { uri?: string } } }
	);
	// A reply whose parent is neither above it nor known still says that it is one.
	let parentUri = $derived(
		!replyTo && !lineAbove && context === 'list' ? record.reply?.parent?.uri : undefined
	);
	let repliedTo = $derived(
		replyTo ??
			(parentUri && parseAtUri(parentUri)?.repo === post.author.did ? post.author : undefined)
	);
	let href = $derived(postHref(post));
	// A repost or pin says so above the post, which then sits closer to that note.
	let noted = $derived(
		reason?.$type === 'app.bsky.feed.defs#reasonRepost' ||
			reason?.$type === 'app.bsky.feed.defs#reasonPin'
	);
	let ui = $derived(postUi(post, context, session.moderation));
	// The line between a post and its reply, down the middle of the small avatar.
	const line = 'pointer-events-none absolute left-[11px] w-0.5 bg-base-300 dark:bg-base-700';

	const interactive = 'a,button,video,input,textarea,[role=menu],[data-no-nav],[data-quote]';
	function follow() {
		report(feedback, post.uri, 'clickthroughItem');
		void goto(href);
	}
	// A plain mouse press opens the thread right away; everything else arrives as a click.
	let pressed = false;
	function press(event: MouseEvent) {
		pressed = false;
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
			return;
		if ((event.target as HTMLElement).closest(interactive)) return;
		pressed = true;
		follow();
	}
	function open(event: MouseEvent) {
		if (pressed) return void (pressed = false);
		if ((event.target as HTMLElement).closest(interactive)) return;
		if (event.metaKey || event.ctrlKey) window.open(href, '_blank');
		else follow();
	}
	function key(event: KeyboardEvent) {
		if (event.key === 'Enter' && event.target === event.currentTarget) follow();
	}
</script>

{#if !isDeleted(post.uri)}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<article
		class="relative cursor-pointer line px-4 hover:bg-base-100/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-700 dark:hover:bg-base-900/40 dark:focus-visible:outline-accent-300 {settings.hidePostLines
			? 'rounded-panel'
			: border && !lineBelow
				? 'border-b'
				: ''}"
		tabindex="0"
		data-prefetch={href}
		data-post-uri={post.uri}
		inert={pending}
		{@attach context === 'list' ? retainRowLayout : undefined}
		{@attach pending
			? undefined
			: whenRead(post, () => report(feedback, post.uri, 'interactionSeen'))}
		onpointerenter={() => seedPost(post)}
		onfocusin={() => seedPost(post)}
		ontouchstart={() => seedPost(post)}
		onmousedown={press}
		onclick={open}
		onkeydown={key}
	>
		{#if reason?.$type === 'app.bsky.feed.defs#reasonRepost'}
			<a
				href={profileHref(reason.by)}
				class="flex items-center gap-1.5 pt-2.5 text-[13px] font-medium hover-action muted"
			>
				<Icon img={Repeat2} size={14} />
				<span class="truncate">Reposted by {displayName(reason.by)}</span>
			</a>
		{:else if reason?.$type === 'app.bsky.feed.defs#reasonPin'}
			<p class="flex items-center gap-1.5 pt-2.5 text-[13px] font-medium muted">
				<Icon img={Pin} size={14} /> Pinned
			</p>
		{/if}

		<div class="relative {noted ? 'pt-1.5' : 'pt-3'} pb-2.5">
			{#if lineAbove}<span aria-hidden="true" class="{line} top-0 h-3"></span>{/if}
			{#if lineBelow}<span aria-hidden="true" class="{line} top-10 bottom-0"></span>{/if}
			<div class="flex min-w-0 items-center gap-2 text-[15px] leading-snug">
				<UserAvatar profile={post.author} size={24} />
				<div class="flex min-w-0 flex-1 items-baseline gap-1.5">
					<a href={profileHref(post.author)} class="min-w-0 truncate hover-action">
						<span class="font-semibold">{displayName(post.author)}</span>
						<span class="muted">@{post.author.handle}</span>
					</a>
					<span class="muted" aria-hidden="true">·</span>
					<a
						{href}
						class="shrink-0 hover-action muted"
						title={fullDate(record.createdAt ?? post.indexedAt)}
					>
						{ago(record.createdAt ?? post.indexedAt)}
					</a>
					{#if via}
						<svelte:element
							this={via.href ? 'a' : 'span'}
							href={via.href}
							data-via
							class="ml-auto max-w-28 shrink-0 truncate pl-2 text-xs muted {via.href
								? 'hover-action'
								: ''}"
						>
							{via.label}
						</svelte:element>
					{/if}
				</div>
			</div>

			<!-- Beside the line down to the reply below, the post moves in. -->
			<div class="mt-0.5 min-w-0 {lineBelow ? 'pl-8' : ''}">
				<Labels {ui} class="mb-1.5" />

				{#if repliedTo}
					<p class="flex items-center gap-1 text-[13px] muted">
						<Icon img={Reply} size={13} />
						<span class="min-w-0 truncate">
							Replying to
							<a href={profileHref(repliedTo)} class="hover-action">{displayName(repliedTo)}</a>
						</span>
					</p>
				{:else if parentUri}
					<p class="flex items-center gap-1 text-[13px] muted">
						<Icon img={Reply} size={13} />
						<a href={postHref({ uri: parentUri })} class="hover-action">Replying to a post</a>
					</p>
				{/if}

				<PostBody {post} {ui} {thread} bleed={lineBelow ? '48px 16px' : '16px 16px'} />

				<PostActions {post} {feedback} />
			</div>
		</div>
	</article>
{/if}
