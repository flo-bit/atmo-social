<script lang="ts">
	import { page } from '$app/state';
	import { get } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import ProfileList from '#lib/components/ProfileList.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { atUri } from '#lib/util/uri.js';

	let interaction = $derived(page.params.interaction as 'liked-by' | 'reposted-by' | 'quotes');
	let uri = $derived(atUri(page.params.actor!, 'app.bsky.feed.post', page.params.rkey!));

	let people = $derived(
		pager(
			`${interaction}:${uri}`,
			() =>
				new Pager<Profile>(async (cursor) => {
					if (interaction === 'liked-by') {
						const r = await get('app.bsky.feed.getLikes', { uri, cursor, limit: 50 });
						return { items: r.likes.map((like) => like.actor), cursor: r.cursor };
					}
					const r = await get('app.bsky.feed.getRepostedBy', { uri, cursor, limit: 50 });
					return { items: r.repostedBy, cursor: r.cursor };
				})
		)
	);
</script>

{#if interaction === 'quotes'}
	<PageHeader title="Quotes" />
	<PostFeed source={{ type: 'quotes', uri }} empty="No quotes yet" />
{:else}
	<PageHeader title={interaction === 'liked-by' ? 'Liked by' : 'Reposted by'} />
	<ProfileList pager={people} empty="Nobody yet" />
{/if}
