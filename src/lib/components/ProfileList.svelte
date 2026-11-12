<script lang="ts">
	import type { Profile } from '#lib/types.js';
	import { profileUi } from '#lib/moderation.js';
	import type { Pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import InfiniteList from './InfiniteList.svelte';
	import ProfileRow from './ProfileRow.svelte';

	let {
		pager,
		empty = 'No accounts',
		filter = false
	}: {
		pager: Pager<Profile>;
		empty?: string;
		/** Hide accounts the viewer's moderation settings filter, e.g. in search results. */
		filter?: boolean;
	} = $props();
</script>

<InfiniteList {pager} key={(profile) => profile.did} {empty}>
	{#snippet item(profile)}
		{#if !filter || !profileUi(profile, 'list', session.moderation).filters.length}
			<ProfileRow {profile} />
		{/if}
	{/snippet}
</InfiniteList>
