<script lang="ts">
	import { page } from '$app/state';
	import { get } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProfileList from '#lib/components/ProfileList.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import type { Profile } from '#lib/types.js';

	let actor = $derived(page.params.actor!);
	let relation = $derived(page.params.relation as 'followers' | 'follows' | 'known-followers');

	const titles = {
		followers: 'Followers',
		follows: 'Following',
		'known-followers': 'Followers you know'
	};

	let list = $derived(
		pager(
			`${relation}:${actor}`,
			() =>
				new Pager<Profile>(async (cursor) => {
					if (relation === 'follows') {
						const r = await get('app.bsky.graph.getFollows', { actor, cursor, limit: 50 });
						return { items: r.follows, cursor: r.cursor };
					}
					const r = await get(
						relation === 'followers'
							? 'app.bsky.graph.getFollowers'
							: 'app.bsky.graph.getKnownFollowers',
						{ actor, cursor, limit: 50 }
					);
					return { items: r.followers, cursor: r.cursor };
				})
		)
	);
</script>

<PageHeader title={titles[relation]} subtitle="@{actor}" />
<ProfileList pager={list} empty="No accounts yet" />
