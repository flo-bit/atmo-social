<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { ownSavedTab, savedSearchIn, withSavedSearch } from '#lib/state/saved.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileHref } from '#lib/util/uri.js';

	// Saved posts are a tab of the reader's own profile. This address is kept for old links
	// and habits: it opens that tab, with the search an old link carried in the address.
	$effect(() => {
		const did = session.did;
		if (!did) return;
		untrack(() => {
			const search = savedSearchIn(page.url.searchParams);
			ownSavedTab(did, search ?? {});
			const to = new URL(profileHref(session.profile ?? did), page.url.href);
			void goto(search ? withSavedSearch(to, search) : to, { replace: true });
		});
	});
</script>

{#if session.signedIn}
	<Spinner class="pt-24" />
{:else}
	<PageHeader title="Saved" root />
	<SignedOut text="Sign in to see your saved posts" />
{/if}
