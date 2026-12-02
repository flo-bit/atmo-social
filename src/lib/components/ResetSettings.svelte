<script lang="ts">
	import { onMount } from 'svelte';
	import { Button, Modal } from '@atmo-dev/kit';
	import { resetApp } from '#lib/reset.js';
	import { localSites } from '#lib/state/local-sites.svelte.js';

	let open = $state(false);
	let busy = $state(false);
	let live = $state(false);
	let error = $state('');

	onMount(() => {
		const update = () => (live = Boolean(window.atmoLive));
		update();
		addEventListener('atmo-live:ready', update);
		return () => removeEventListener('atmo-live:ready', update);
	});

	async function reset() {
		if (busy) return;
		busy = true;
		error = '';
		try {
			await resetApp();
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Reset failed. Please try again.';
			busy = false;
		}
	}
</script>

<div class="flex items-center justify-between gap-4 border-t line px-4 py-4">
	<p class="text-sm muted">Start fresh on this device</p>
	<Button variant="secondary" size="sm" onclick={() => ((error = ''), (open = true))}>Reset</Button>
</div>

<Modal bind:open title="Reset this app?" dismissible={!busy}>
	<div class="space-y-3 text-sm muted">
		<!-- Pages made here are kept, out of sight, while custom pages are switched off. -->
		<p>
			Deletes this device’s custom feeds, {localSites.items.length ? 'pages, ' : ''}settings, cached
			data, and draft attachments.
		</p>
		{#if live}
			<p>Also removes all saved and unsaved live edits and clears the editor history.</p>
		{/if}
		<p>Your account, sign-in, posts, and synced draft text stay unchanged.</p>
	</div>
	{#if error}<p role="alert" class="mt-4 text-sm">{error}</p>{/if}
	<div class="mt-6 flex justify-end gap-2">
		<Button variant="secondary" disabled={busy} data-autofocus onclick={() => (open = false)}>
			Cancel
		</Button>
		<Button loading={busy} disabled={busy} onclick={reset}>
			{busy ? 'Resetting…' : 'Reset app'}
		</Button>
	</div>
</Modal>
