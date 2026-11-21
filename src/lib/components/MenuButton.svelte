<script lang="ts">
	import { Icon, IconButton } from '@atmo-dev/kit';
	import { Menu } from '@sketchyicons/svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { drawer } from '#lib/state/ui.svelte.js';
</script>

<!-- On small screens the menu is a drawer; a swipe to the right opens it too. -->
{#if session.signedIn}
	<IconButton
		label="Menu"
		aria-haspopup="dialog"
		aria-expanded={drawer.open}
		class="shrink-0 sm:hidden"
		onclick={() => (drawer.open = true)}><Icon img={Menu} /></IconButton
	>
{/if}
