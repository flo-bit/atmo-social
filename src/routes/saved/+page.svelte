<script lang="ts">
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { session } from '#lib/state/session.svelte.js';
</script>

<PageHeader title="Saved" root />
{#if session.signedIn}
	<PostFeed source={{ type: 'bookmarks' }} empty="Posts you save appear here" />
{:else}
	<SignedOut text="Sign in to see your saved posts" />
{/if}
