<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Button } from '@atmo-dev/kit';
	import { session } from '#lib/state/session.svelte.js';
	import { current } from './api.js';
	import { streamVerdict } from './moderation.js';

	/**
	 * A channel or video page, gated as the account's profile is: blocked or hidden accounts
	 * show a notice; muted accounts and covered media wait for a click. Nothing connects
	 * to the stream before then.
	 */
	let { profile, children }: { profile: Parameters<typeof current>[0]; children: Snippet } =
		$props();

	let verdict = $derived(streamVerdict(current(profile), session.moderation));
	let shown = $state(false);
	let warning = $derived(verdict.muted ?? verdict.cover);
</script>

{#if verdict.hidden}
	<p class="px-6 py-14 text-center text-sm muted" data-stream-gate="hidden">{verdict.hidden}</p>
{:else if warning && !shown}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center" data-stream-gate="cover">
		<p class="text-sm muted">{warning}</p>
		<Button variant="secondary" size="sm" onclick={() => (shown = true)}>Show</Button>
	</div>
{:else}
	{@render children()}
{/if}
