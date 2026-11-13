<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { Icon } from '@atmo-dev/kit';
	import {
		Bookmark,
		Ellipsis,
		Heart,
		MessageCircle,
		Quote,
		Repeat2,
		Share
	} from '@sketchyicons/svelte';
	import { report, type Feedback } from '#lib/feed-feedback.js';
	import { share, toggleBookmark, toggleLike, toggleRepost } from '#lib/actions.js';
	import { postState } from '#lib/state/shadow.svelte.js';
	import { compose } from '#lib/state/ui.svelte.js';
	import { compact } from '#lib/util/format.js';
	import { filled } from '#lib/util/icons.js';
	import { postHref } from '#lib/util/uri.js';
	import Menu from '../Menu.svelte';
	import { postMenu } from './menu.js';

	let {
		post,
		large = false,
		feedback,
		onreply
	}: {
		post: AppBskyFeedDefs.PostView;
		large?: boolean;
		feedback?: Feedback;
		onreply?: (uri: string) => void;
	} = $props();

	let shadow = $derived(postState(post));
	let size = $derived(large ? 20 : 17);
	let text = $derived(large ? 'text-[15px]' : 'text-[13px]');
	const button =
		'group -m-1.5 flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full p-1.5 hover:text-base-950 aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:text-inherit dark:hover:text-base-50 focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300';
</script>

<div data-no-nav class="flex items-center {text} {large ? 'py-1' : 'mt-1.5'}">
	<div class="flex flex-1">
		<button
			type="button"
			class="{button} muted"
			aria-label={post.viewer?.replyDisabled
				? 'Replies are limited by the author'
				: `Reply (${shadow.replyCount})`}
			title={post.viewer?.replyDisabled ? 'Replies are limited by the author' : undefined}
			aria-disabled={post.viewer?.replyDisabled}
			onclick={() =>
				!post.viewer?.replyDisabled &&
				compose({
					replyTo: post,
					onpost: (uri) => {
						report(feedback, post.uri, 'interactionReply');
						onreply?.(uri);
					}
				})}
		>
			<Icon img={MessageCircle} {size} />
			{#if shadow.replyCount}<span>{compact(shadow.replyCount)}</span>{/if}
		</button>
	</div>

	<div class="flex flex-1">
		<Menu
			label="Repost"
			align="start"
			items={[
				{
					label: shadow.repost ? 'Undo repost' : 'Repost',
					icon: Repeat2,
					onselect: () => {
						if (!shadow.repost) report(feedback, post.uri, 'interactionRepost');
						void toggleRepost(post);
					}
				},
				!post.viewer?.embeddingDisabled && {
					label: 'Quote post',
					icon: Quote,
					onselect: () =>
						compose({ quote: post, onpost: () => report(feedback, post.uri, 'interactionQuote') })
				}
			]}
		>
			{#snippet trigger({ props })}
				<button
					{...props}
					type="button"
					class="{button} {shadow.repost ? 'action' : 'muted'}"
					aria-label="Repost or quote ({shadow.repostCount})"
					aria-pressed={!!shadow.repost}
				>
					<Icon img={Repeat2} {size} strokeWidth={shadow.repost ? 2.5 : 1.75} />
					{#if shadow.repostCount}<span>{compact(shadow.repostCount)}</span>{/if}
				</button>
			{/snippet}
		</Menu>
	</div>

	<div class="flex flex-1">
		<button
			type="button"
			class="{button} {shadow.like ? 'action' : 'muted'}"
			aria-label="Like ({shadow.likeCount})"
			aria-pressed={!!shadow.like}
			onclick={() => {
				if (!shadow.like) report(feedback, post.uri, 'interactionLike');
				void toggleLike(post);
			}}
		>
			<Icon img={shadow.like ? filled(Heart) : Heart} {size} />
			{#if shadow.likeCount}<span>{compact(shadow.likeCount)}</span>{/if}
		</button>
	</div>

	<div class="flex items-center gap-5">
		<button
			type="button"
			class="{button} {shadow.bookmarked ? 'action' : 'muted'}"
			aria-label={shadow.bookmarked ? 'Remove from saved' : 'Save'}
			aria-pressed={shadow.bookmarked}
			onclick={() => toggleBookmark(post)}
		>
			<Icon img={shadow.bookmarked ? filled(Bookmark) : Bookmark} {size} />
		</button>

		<button
			type="button"
			class="{button} muted"
			aria-label="Share"
			onclick={() => share(postHref(post))}
		>
			<Icon img={Share} {size} />
		</button>

		<Menu label="More" items={postMenu(post, shadow, feedback)}>
			{#snippet trigger({ props })}
				<button {...props} type="button" class="{button} muted" aria-label="More">
					<Icon img={Ellipsis} {size} />
				</button>
			{/snippet}
		</Menu>
	</div>
</div>
