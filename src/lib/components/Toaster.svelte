<script lang="ts">
	import { untrack } from 'svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { dismissToast, toasts } from '#lib/state/toast.svelte.js';

	// Something offered to one account (Undo) is not left on screen for the next.
	$effect(() => {
		void session.did;
		untrack(() => {
			for (const t of [...toasts]) if (t.action) dismissToast(t.id);
		});
	});
</script>

<div
	class="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[70] flex flex-col items-center gap-2 px-4 sm:bottom-6"
	aria-live="polite"
>
	{#each toasts as t (t.id)}
		<div
			class="flex items-center gap-4 rounded-ui bg-base-950 px-4 py-2.5 text-sm text-base-50 transition duration-150 motion-reduce:transition-none dark:bg-base-50 dark:text-base-950 starting:translate-y-2 starting:opacity-0"
		>
			{t.text}
			{#if t.action}
				<button
					type="button"
					class="pointer-events-auto -my-1 cursor-pointer rounded px-1 py-1 font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-current"
					onclick={() => {
						t.action?.run();
						dismissToast(t.id);
					}}
				>
					{t.action.label}
				</button>
			{/if}
		</div>
	{/each}
</div>
