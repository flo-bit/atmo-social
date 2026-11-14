<script lang="ts">
	import {
		discardPublication,
		retryPublication,
		type Publication
	} from '#lib/state/publications.svelte.js';
	import PostItem from './PostItem.svelte';
	let { entry }: { entry: Publication } = $props();
</script>

<div data-publication={entry.post.uri}>
	<PostItem post={entry.post} replyTo={entry.replyTo?.author} pending={entry.status !== 'sent'} />
	{#if entry.status === 'failed'}
		<div class="flex flex-wrap items-center gap-3 pr-4 pb-3 pl-[70px] text-xs muted" role="alert">
			<span title={entry.error}>Post unconfirmed</span>
			<button
				type="button"
				class="cursor-pointer action hover:underline"
				onclick={() => retryPublication(entry.post.uri)}>Retry</button
			>
			<button
				type="button"
				class="cursor-pointer hover:underline"
				onclick={() => discardPublication(entry.post.uri)}>Discard</button
			>
		</div>
	{:else if entry.status === 'sending'}
		<p class="pr-4 pb-3 pl-[70px] text-xs muted" role="status">Posting…</p>
	{/if}
</div>
