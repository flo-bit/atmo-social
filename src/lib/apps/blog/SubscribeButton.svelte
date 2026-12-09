<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { session } from '#lib/state/session.svelte.js';
	import { subscribeState, subscriptions } from './subscriptions.svelte.js';

	/** Subscribe to a publication, by its at-URI: a record in the reader's own account. */
	let { publication }: { publication: string } = $props();

	// The reader's own records say whether they subscribe; read once per account.
	$effect(() => {
		if (session.did) void subscriptions.load();
	});
	let state = $derived(
		subscribeState({
			signedIn: session.signedIn,
			loaded: subscriptions.loaded,
			failed: !!subscriptions.error,
			subscribed: session.signedIn && subscriptions.has(publication)
		})
	);
</script>

<Button
	variant={state.pressed ? 'secondary' : 'primary'}
	size="sm"
	aria-pressed={state.pressed}
	disabled={state.disabled}
	data-subscribe={state.pressed ? 'on' : 'off'}
	onclick={() => subscriptions.set(publication, !state.pressed)}
>
	{state.label}
</Button>
