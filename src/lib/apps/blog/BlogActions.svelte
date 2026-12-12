<script lang="ts">
	import { untrack } from 'svelte';
	import { Icon } from '@atmo-dev/kit';
	import { MessageCircle, ThumbsUp } from '@sketchyicons/svelte';
	import { actionButton } from '#lib/components/post/action-layout.js';
	import { session } from '#lib/state/session.svelte.js';
	import { documentUri } from '@atmo-dev/kit/articles-data';
	import { postHref } from '#lib/util/uri.js';
	import { commentsPost } from './comments.js';
	import type { BlogPost } from './records.js';
	import { publicationUri, recommendations, validSubject } from './subscriptions.svelte.js';
	import SubscribeButton from './SubscribeButton.svelte';

	let {
		post,
		inlineComments = false,
		feed = false
	}: { post: BlogPost; inlineComments?: boolean; feed?: boolean } = $props();
	let document = $derived(documentUri(post.did, post.rkey ?? ''));
	let publication = $derived(publicationUri(post.did, post.publication ?? ''));
	let announcement = $derived(!inlineComments && commentsPost(post.did, post.bskyPost));
	let valid = $derived(validSubject(document, 'document'));
	let pressed = $derived(recommendations.has(document));
	let busy = $derived(recommendations.busy(document));
	let label = $derived(pressed ? 'Undo recommendation' : 'Recommend');
	$effect(() => {
		if (session.did && valid) untrack(() => void recommendations.load());
	});
	let button = $derived(
		feed
			? actionButton
			: 'inline-flex size-9 shrink-0 items-center justify-center rounded-full hover-action focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300'
	);
</script>

<span
	data-no-nav
	data-blog-actions
	class={feed
		? 'col-span-4 grid grid-cols-subgrid justify-items-start justify-self-stretch'
		: 'relative z-1 inline-flex items-center gap-2'}
>
	{#if announcement}
		<a class="{button} muted" aria-label="Comments" title="Comments" href={postHref(announcement)}>
			<Icon img={MessageCircle} size={17} />
		</a>
	{/if}
	{#if valid}
		<button
			type="button"
			class="{button} col-start-3 cursor-pointer disabled:cursor-default disabled:opacity-50 {pressed
				? 'action'
				: 'muted'}"
			aria-label={label}
			title={label}
			aria-pressed={pressed}
			aria-busy={busy}
			disabled={busy || (session.signedIn && !recommendations.loaded && !recommendations.error)}
			onclick={() => recommendations.set(document, !pressed)}
		>
			<Icon img={ThumbsUp} size={17} />
		</button>
	{/if}
	<SubscribeButton {publication} compactClass="{button} col-start-4" />
</span>
