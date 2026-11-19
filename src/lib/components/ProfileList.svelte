<script lang="ts">
	import type { Profile } from '#lib/types.js';
	import { profileUi } from '#lib/moderation.js';
	import type { Pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { opened } from '#lib/util/opened.js';
	import InfiniteList from './InfiniteList.svelte';
	import ProfileRow from './ProfileRow.svelte';

	let {
		pager,
		empty = 'No accounts',
		filter = false,
		onopen
	}: {
		pager: Pager<Profile>;
		empty?: string;
		/** Hide accounts the viewer's moderation settings filter, e.g. in search results. */
		filter?: boolean;
		/** Called when a listed account's profile is opened. */
		onopen?: (profile: Profile) => void;
	} = $props();
</script>

<InfiniteList {pager} key={(profile) => profile.did} {empty}>
	{#snippet item(profile)}
		{#if !filter || !profileUi(profile, 'list', session.moderation).filters.length}
			{#if onopen}
				<div use:opened={() => onopen(profile)}>
					<ProfileRow {profile} />
				</div>
			{:else}
				<ProfileRow {profile} />
			{/if}
		{/if}
	{/snippet}
</InfiniteList>
