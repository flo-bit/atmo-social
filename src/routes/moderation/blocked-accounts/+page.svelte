<script lang="ts">
	import { get } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProfileList from '#lib/components/ProfileList.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { Pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { Profile } from '#lib/types.js';

	// Not cached: the list changes whenever an account is blocked elsewhere in the app.
	const accounts = new Pager<Profile>(async (cursor) => {
		const r = await get('app.bsky.graph.getBlocks', { cursor, limit: 50 });
		return { items: r.blocks, cursor: r.cursor };
	});
</script>

<svelte:head><title>Blocked accounts · Atmo Social</title></svelte:head>

<PageHeader title="Blocked accounts" />
{#if session.signedIn}
	<ProfileList pager={accounts} empty="You have not blocked anyone" />
{:else}
	<SignedOut text="Sign in to continue" />
{/if}
