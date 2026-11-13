<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Spinner from '#lib/components/Spinner.svelte';

	// Event pages link to people by atmo.rsvp's paths.
	$effect(() => void goto(`/profile/${page.params.actor}`, { replaceState: true }));
</script>

<Spinner class="pt-24" />
