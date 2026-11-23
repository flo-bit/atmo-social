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
	import { compose, inlineReply, settings, startReply } from '#lib/state/ui.svelte.js';
	import { loadInlineReply } from '../composer/load.js';
	import { compact } from '#lib/util/format.js';
	import { filled } from '#lib/util/icons.js';
	import { postHref } from '#lib/util/uri.js';
	import Menu from '../Menu.svelte';
	import { postMenu } from './menu.js';

	let {
		post,
		large = false,
		feedback,
		onreply,
		replyKey
	}: {
		post: AppBskyFeedDefs.PostView;
		large?: boolean;
		feedback?: Feedback;
		onreply?: (uri: string) => void;
		/** Lets a control elsewhere open this row's reply field (see anchorReplyKey). */
		replyKey?: string;
	} = $props();

	const id = $props.id();
	let key = $derived(replyKey ?? id);
	let replying = $derived(inlineReply.key === key);
	const replied = (uri: string) => {
		report(feedback, post.uri, 'interactionReply');
		onreply?.(uri);
	};
	const actions = {
		reply: () => startReply(key, post, replied),
		repost() {
			if (!shadow.repost) report(feedback, post.uri, 'interactionRepost');
			void toggleRepost(post);
		},
		quote() {
			if (post.viewer?.embeddingDisabled) return;
			compose({ quote: post, onpost: () => report(feedback, post.uri, 'interactionQuote') });
		},
		like() {
			if (!shadow.like) report(feedback, post.uri, 'interactionLike');
			popped = shadow.like ? null : 'like';
			void toggleLike(post);
		},
		save() {
			popped = shadow.bookmarked ? null : 'save';
			void toggleBookmark(post);
		}
	};
	// Keyboard shortcuts act on the post in focus through its own actions (see shortcuts.ts).
	function shortcut(node: HTMLElement) {
		const act = (event: Event) => actions[(event as CustomEvent<keyof typeof actions>).detail]?.();
		node.addEventListener('postaction', act);
		return () => node.removeEventListener('postaction', act);
	}
	$effect(() => () => {
		if (inlineReply.key === key) inlineReply.key = null;
	});

	let shadow = $derived(postState(post));
	// The icon the reader just switched on answers with a small bounce.
	let popped = $state<'like' | 'save' | null>(null);
	let size = $derived(large ? 20 : 17);
	let text = $derived(large ? 'text-[15px]' : 'text-[13px]');
	const button =
		'group -m-1.5 flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full p-1.5 transition-transform duration-75 active:scale-90 motion-reduce:transition-none hover:text-base-950 aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:text-inherit dark:hover:text-base-50 focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300';
</script>

<div
	data-no-nav
	data-post-actions
	class="flex items-center {text} {large ? 'py-1' : 'mt-1.5'} {settings.minimalUi &&
	!large &&
	!replying
		? 'quiet'
		: ''}"
	{@attach shortcut}
>
	<div class="flex flex-1">
		<button
			type="button"
			class="{button} muted"
			aria-label={post.viewer?.replyDisabled
				? 'Replies are limited by the author'
				: `Reply (${shadow.replyCount})`}
			title={post.viewer?.replyDisabled ? 'Replies are limited by the author' : undefined}
			aria-disabled={post.viewer?.replyDisabled}
			aria-expanded={replying}
			onclick={() => (replying ? (inlineReply.key = null) : actions.reply())}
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
					onselect: actions.repost
				},
				!post.viewer?.embeddingDisabled && {
					label: 'Quote post',
					icon: Quote,
					onselect: actions.quote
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
			class="{button} {shadow.like ? 'action' : 'muted'} {popped === 'like' ? 'pop' : ''}"
			aria-label="Like ({shadow.likeCount})"
			aria-pressed={!!shadow.like}
			onclick={actions.like}
		>
			<Icon img={shadow.like ? filled(Heart) : Heart} {size} />
			{#if shadow.likeCount}<span>{compact(shadow.likeCount)}</span>{/if}
		</button>
	</div>

	<div class="flex items-center gap-5">
		<button
			type="button"
			class="{button} {shadow.bookmarked ? 'action' : 'muted'} {popped === 'save' ? 'pop' : ''}"
			aria-label={shadow.bookmarked ? 'Remove from saved' : 'Save'}
			aria-pressed={shadow.bookmarked}
			onclick={actions.save}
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

{#if replying}
	<div data-no-nav>
		{#await loadInlineReply() then InlineReply}
			<InlineReply {post} onpost={replied} onclose={() => (inlineReply.key = null)} />
		{/await}
	</div>
{/if}

<style>
	/* Minimal UI: with a mouse, a post's actions wait for the pointer or the keyboard. They keep
	   their place, so nothing moves. Focus left by a click does not count, or a post would keep
	   them after a like. Same condition as the setting itself (see appearance). */
	@media (width >= 40rem) and (hover: hover) and (pointer: fine) {
		.quiet {
			opacity: 0;
		}
		:global(article:hover) .quiet,
		:global(article:focus-visible) .quiet,
		:global(article:has(:focus-visible)) .quiet,
		.quiet:has(:global([aria-expanded='true'])) {
			opacity: 1;
		}
		@media (prefers-reduced-motion: no-preference) {
			.quiet {
				transition: opacity 0.15s;
			}
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.pop :global(svg) {
			animation: pop 0.28s cubic-bezier(0.3, 1.6, 0.5, 1);
		}
	}
	@keyframes pop {
		from {
			transform: scale(0.6);
		}
	}
</style>
