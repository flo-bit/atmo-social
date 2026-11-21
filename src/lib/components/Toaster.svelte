<script lang="ts">
	import { toasts } from '#lib/state/toast.svelte.js';
</script>

<div
	class="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 sm:bottom-6"
	aria-live="polite"
>
	{#each toasts as t (t.id)}
		<div
			class="rounded-ui bg-base-950 px-4 py-2.5 text-sm text-base-50 transition duration-150 motion-reduce:transition-none dark:bg-base-50 dark:text-base-950 starting:translate-y-2 starting:opacity-0"
		>
			{t.text}
		</div>
	{/each}
</div>
