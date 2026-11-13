<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Spinner from '#lib/components/Spinner.svelte';

	// atmo.rsvp's path for an event, which is also what the event UI links to.
	$effect(
		() =>
			void goto(`/profile/${page.params.actor}/event/${page.params.rkey}`, { replaceState: true })
	);
</script>

<Spinner class="pt-24" />
