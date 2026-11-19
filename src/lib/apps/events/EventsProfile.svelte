<script lang="ts">
	import type { ProfileSectionProps } from '../types.js';
	import EventList from './EventList.svelte';

	let { did, section }: ProfileSectionProps = $props();
</script>

{#key section}
	<EventList list={section === 'going' ? 'going' : 'hosting'} {did} />
{/key}
