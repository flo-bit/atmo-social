<script lang="ts">
	import { untrack } from 'svelte';
	import { Button, Icon } from '@atmo-dev/kit';
	import { Check, Rss } from '@sketchyicons/svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { subscribeState, subscriptions, validSubject } from './subscriptions.svelte.js';

	let { publication, compactClass }: { publication: string; compactClass?: string } = $props();
	let valid = $derived(validSubject(publication, 'publication'));
	$effect(() => {
		if (session.did && valid) untrack(() => void subscriptions.load());
	});
	let state = $derived(
		subscribeState({
			signedIn: session.signedIn,
			loaded: subscriptions.loaded,
			failed: !!subscriptions.error,
			subscribed: session.signedIn && subscriptions.has(publication)
		})
	);
	let busy = $derived(subscriptions.busy(publication));
	let label = $derived(state.pressed ? 'Unsubscribe from publication' : 'Subscribe to publication');
	const toggle = () => subscriptions.set(publication, !state.pressed);
</script>

{#if valid && compactClass}
	<button
		type="button"
		class="{compactClass} cursor-pointer disabled:cursor-default disabled:opacity-50 {state.pressed
			? 'action'
			: 'muted'}"
		aria-label={label}
		title={label}
		aria-pressed={state.pressed}
		aria-busy={busy}
		disabled={busy || state.disabled}
		onclick={toggle}
	>
		<Icon img={state.pressed ? Check : Rss} size={17} />
	</button>
{:else if valid}
	<Button
		variant={state.pressed ? 'secondary' : 'primary'}
		size="sm"
		aria-pressed={state.pressed}
		disabled={busy || state.disabled}
		data-subscribe={state.pressed ? 'on' : 'off'}
		onclick={toggle}
	>
		{state.label}
	</Button>
{/if}
