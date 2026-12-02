<script lang="ts">
	import { get } from '#lib/api.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import ActivityMenu from '#lib/components/notifications/ActivityMenu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProfileRow from '#lib/components/ProfileRow.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { Profile } from '#lib/types.js';

	// Accounts whose posts arrive as notifications. One turned off stays listed until the page
	// is left, so it can be turned on again.
	let list = $derived(
		pager(
			`post-alerts:${session.did}`,
			() =>
				new Pager<Profile>(
					async (cursor) => {
						const r = await get('app.bsky.notification.listActivitySubscriptions', {
							cursor,
							limit: 50
						});
						return { items: r.subscriptions, cursor: r.cursor };
					},
					(profile) => profile.did
				)
		)
	);
	$effect(() => {
		const current = list;
		if (current.loaded) void current.revalidate();
	});
</script>

<PageHeader title="Post alerts" />

{#if session.signedIn}
	<InfiniteList
		pager={list}
		key={(profile) => profile.did}
		empty="Use the bell on a profile to be notified of its posts"
	>
		{#snippet item(profile)}
			<ProfileRow {profile} bio={false}>
				{#snippet action()}<ActivityMenu {profile} />{/snippet}
			</ProfileRow>
		{/snippet}
	</InfiniteList>
{:else}
	<SignedOut text="Sign in to see your post alerts" />
{/if}
