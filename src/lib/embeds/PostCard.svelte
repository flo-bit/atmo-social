<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import { get, resolveDid } from '#lib/api.js';
	import QuoteCard from '#lib/components/post/QuoteCard.svelte';
	import { seedPost } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { postUi } from '#lib/moderation.js';
	import { currentPost, isDeleted } from '#lib/state/shadow.svelte.js';
	import { whenNear } from '#lib/util/near.js';
	import type { PostRef } from './index.js';

	// A post named by a link or an at-URI on its own line, as a quoted post looks everywhere
	// else in this app: it opens this app's thread page, under the reader's moderation. It is
	// read when the line comes near the screen. Until then, and when there is no such post,
	// the line stays the link it was.
	let { ref, fallback }: LinkEmbedProps<PostRef> = $props();

	let seen = $state(false);
	let found = $derived(
		seen
			? query(`embed:post:${session.did ?? ''}:${ref.actor}/${ref.rkey}`, async () => {
					const did = await resolveDid(ref.actor);
					const { posts } = await get('app.bsky.feed.getPosts', {
						uris: [`at://${did}/app.bsky.feed.post/${ref.rkey}`] as any
					});
					const post = posts[0] ?? null;
					// The thread page opens with it, unless it is one a list would leave out.
					if (post && !postUi(currentPost(post), 'list', session.moderation).filters.length)
						seedPost(post);
					return post;
				})
			: undefined
	);
	let post = $derived(found?.data && !isDeleted(found.data.uri) ? found.data : undefined);
	// As the app view embeds a quoted post (`app.bsky.embed.record#viewRecord`).
	let record = $derived(
		post && { ...post, value: post.record, embeds: post.embed ? [post.embed] : [] }
	);
</script>

<div {@attach whenNear(() => (seen = true))} data-post-embed={record ? 'card' : 'link'}>
	{#if record}
		<div class="not-prose font-sans"><QuoteCard {record} /></div>
	{:else}{@render fallback()}{/if}
</div>
