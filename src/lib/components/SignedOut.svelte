<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { session } from '#lib/state/session.svelte.js';

	let { text }: { text: string } = $props();
</script>

<div class="flex flex-col items-center gap-4 px-6 py-16 text-center">
	<p class="text-sm muted">{text}</p>
	<Button onclick={() => (session.loginOpen = true)}>Sign in</Button>
</div>
