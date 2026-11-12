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
	import { share, toggleBookmark, toggleLike, toggleRepost } from '#lib/actions.js';
	import { postState } from '#lib/state/shadow.svelte.js';
	import { compose } from '#lib/state/ui.svelte.js';
	import { compact } from '#lib/util/format.js';
	import { postHref } from '#lib/util/uri.js';
	import Menu from '../Menu.svelte';
	import { postMenu } from './menu.js';

	let {
		post,
		large = false,
		onreply
	}: {
		post: AppBskyFeedDefs.PostView;
		large?: boolean;
		onreply?: (uri: string) => void;
	} = $props();

	let state = $derived(postState(post));
	let size = $derived(large ? 20 : 17);
	const button =
		'group -m-1.5 flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full p-1.5 text-[13px] muted hover:text-base-950 disabled:cursor-default disabled:opacity-40 dark:hover:text-base-50 focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300';
</script>

<div data-no-nav class="flex items-center justify-between {large ? 'px-2 py-1' : 'mt-1.5 max-w-md'}">
	<button
		type="button"
		class={button}
		aria-label="Reply ({state.replyCount})"
		disabled={post.viewer?.replyDisabled}
		onclick={() => compose({ replyTo: post, onpost: onreply })}
	>
		<Icon img={MessageCircle} {size} />
		{#if state.replyCount && !large}<span>{compact(state.replyCount)}</span>{/if}
	</button>

	<Menu
		label="Repost"
		align="start"
		items={[
			{
				label: state.repost ? 'Undo repost' : 'Repost',
				icon: Repeat2,
				onselect: () => toggleRepost(post)
			},
			!post.viewer?.embeddingDisabled && {
				label: 'Quote post',
				icon: Quote,
				onselect: () => compose({ quote: post })
			}
		]}
	>
		{#snippet trigger({ props })}
			<button
				{...props}
				type="button"
				class="{button} {state.repost ? 'action' : ''}"
				aria-label="Repost or quote ({state.repostCount})"
				aria-pressed={!!state.repost}
			>
				<Icon img={Repeat2} {size} />
				{#if state.repostCount && !large}<span>{compact(state.repostCount)}</span>{/if}
			</button>
		{/snippet}
	</Menu>

	<button
		type="button"
		class="{button} {state.like ? 'red action' : ''}"
		aria-label="Like ({state.likeCount})"
		aria-pressed={!!state.like}
		onclick={() => toggleLike(post)}
	>
		<Icon img={Heart} {size} fill={state.like ? 'currentColor' : 'none'} />
		{#if state.likeCount && !large}<span>{compact(state.likeCount)}</span>{/if}
	</button>

	<button
		type="button"
		class="{button} {state.bookmarked ? 'action' : ''}"
		aria-label={state.bookmarked ? 'Remove from saved' : 'Save'}
		aria-pressed={state.bookmarked}
		onclick={() => toggleBookmark(post)}
	>
		<Icon img={Bookmark} {size} fill={state.bookmarked ? 'currentColor' : 'none'} />
	</button>

	<button type="button" class={button} aria-label="Share" onclick={() => share(postHref(post))}>
		<Icon img={Share} {size} />
	</button>

	<Menu label="More" items={postMenu(post, state)}>
		{#snippet trigger({ props })}
			<button {...props} type="button" class={button} aria-label="More">
				<Icon img={Ellipsis} {size} />
			</button>
		{/snippet}
	</Menu>
</div>
