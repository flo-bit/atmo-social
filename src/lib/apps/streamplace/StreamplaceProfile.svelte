<script lang="ts">
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { ProfileSectionProps } from '../types.js';
	import { current } from './api.js';
	import { streamVerdict } from './moderation.js';
	import VideoGrid from './VideoGrid.svelte';

	let { did }: ProfileSectionProps = $props();
	// The profile page has read the account already; this is the same cached answer.
	let profile = $derived(query(...profileQuery(did)));
	let verdict = $derived(
		profile.data ? streamVerdict(current(profile.data), session.moderation) : undefined
	);
</script>

{#if verdict?.hidden}
	<p class="px-6 py-14 text-center text-sm muted" data-stream-gate="hidden">{verdict.hidden}</p>
{:else if verdict}
	<VideoGrid {did} />
{:else if profile.error}
	<!-- Without the account's moderation nothing is shown. -->
	<p class="px-6 py-14 text-center text-sm muted">{profile.error}</p>
{/if}
