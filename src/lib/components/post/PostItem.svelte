<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { Icon } from '@atmo-dev/kit';
	import { Pin, Repeat2 } from '@sketchyicons/svelte';
	import { retainRowLayout } from '#lib/feed-layout.js';
	import { causeLabel, postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { isDeleted } from '#lib/state/shadow.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import { postHref, profileHref } from '#lib/util/uri.js';
	import Text from '../Text.svelte';
	import UserAvatar from '../UserAvatar.svelte';
	import { report, type Feedback } from '#lib/feed-feedback.js';
	import { seedPost, whenRead } from '#lib/prefetch.js';
	import { settings } from '#lib/state/ui.svelte.js';
	import Embed from './Embed.svelte';
	import Labels from './Labels.svelte';
	import PostActions from './PostActions.svelte';

	let {
		post,
		reason,
		replyTo,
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
		lineAbove?: boolean;
		lineBelow?: boolean;
		border?: boolean;
		/** The custom feed this row came from, for interaction reports. */
		feedback?: Feedback;
		/** Thread views apply the more lenient content-view moderation. */
		context?: 'list' | 'view';
	} = $props();

	let record = $derived(post.record as { text?: string; facets?: unknown; createdAt?: string });
	let href = $derived(postHref(post));
	let ui = $derived(postUi(post, context, session.moderation));
	let media = $derived(postUi(post, 'media', session.moderation));
	let revealed = $state(false);
	let collapsed = $derived(ui.blurs.length > 0 && !revealed);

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
				class="flex items-center gap-2 pt-2.5 pl-[30px] text-[13px] font-medium muted hover:underline"
			>
				<Icon img={Repeat2} size={14} />
				<span class="truncate">Reposted by {displayName(reason.by)}</span>
			</a>
		{:else if reason?.$type === 'app.bsky.feed.defs#reasonPin'}
			<p class="flex items-center gap-2 pt-2.5 pl-[30px] text-[13px] font-medium muted">
				<Icon img={Pin} size={14} /> Pinned
			</p>
		{/if}

		<div class="flex gap-3">
			<div class="flex shrink-0 flex-col items-center">
				<div class="h-3 w-0.5 {lineAbove ? 'bg-base-300 dark:bg-base-700' : ''}"></div>
				<UserAvatar profile={post.author} />
				{#if lineBelow}<div class="mt-1 w-0.5 flex-1 bg-base-300 dark:bg-base-700"></div>{/if}
			</div>

			<div class="min-w-0 flex-1 pt-3 pb-2.5">
				<div class="flex min-w-0 items-baseline gap-1.5 text-[15px] leading-snug">
					<a href={profileHref(post.author)} class="min-w-0 truncate hover:underline">
						<span class="font-semibold">{displayName(post.author)}</span>
						<span class="muted">@{post.author.handle}</span>
					</a>
					<span class="muted" aria-hidden="true">·</span>
					<a
						{href}
						class="shrink-0 muted hover:underline"
						title={fullDate(record.createdAt ?? post.indexedAt)}
						>{ago(record.createdAt ?? post.indexedAt)}</a
					>
				</div>

				<Labels {ui} class="mb-1.5" />

				{#if replyTo}
					<p class="text-[13px] muted">
						Replying to
						<a href={profileHref(replyTo)} class="hover:underline">{displayName(replyTo)}</a>
					</p>
				{/if}

				{#if ui.blurs.length}
					<div
						data-no-nav
						class="mt-1.5 flex items-center justify-between gap-3 rounded-ui border line px-3 py-2"
					>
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
						<Text
							text={record.text}
							facets={record.facets}
							class="mt-0.5 text-[15px] leading-snug"
						/>
					{/if}
					{#if post.embed}
						<div class="mt-2" style="--bleed-l: 70px; --bleed-r: 16px">
							<Embed
								embed={post.embed}
								blurMedia={media.blurs.length > 0}
								blurLabel={causeLabel(media.blurs[0])}
								noOverride={media.noOverride}
							/>
						</div>
					{/if}
				{/if}

				<PostActions {post} {feedback} />
			</div>
		</div>
	</article>
{/if}
