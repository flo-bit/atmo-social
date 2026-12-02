<script lang="ts">
	import type { ProfileSectionProps } from '../types.js';
	import VideoGrid from './VideoGrid.svelte';

	let { did }: ProfileSectionProps = $props();
</script>

<VideoGrid {did} />
