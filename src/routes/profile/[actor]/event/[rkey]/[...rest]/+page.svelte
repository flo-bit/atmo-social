<script lang="ts">
	import { page } from '$app/state';
	import { EVENTS_HOST } from '#lib/events.js';
	import Spinner from '#lib/components/Spinner.svelte';

	// Editing an event and managing its talks happen on atmo.rsvp.
	$effect(() => {
		const { actor, rkey, rest } = page.params;
		location.replace(`${EVENTS_HOST}/p/${actor}/e/${rkey}/${rest}`);
	});
</script>

<Spinner class="pt-24" />
