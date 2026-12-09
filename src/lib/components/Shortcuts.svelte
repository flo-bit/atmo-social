<script lang="ts">
	import { Modal } from '@atmo-dev/kit';
	import { SHORTCUTS } from '#lib/shortcuts.js';
	import { shortcuts } from '#lib/state/ui.svelte.js';
</script>

<Modal bind:open={shortcuts.open} title="Keyboard shortcuts" class="max-w-sm">
	<div class="grid gap-5">
		{#each SHORTCUTS as group, index (index)}
			<dl class="grid gap-2">
				{#each group as { keys, label } (label)}
					<div class="flex items-center justify-between gap-4 text-sm">
						<dt class="muted">{label}</dt>
						<dd class="flex shrink-0 gap-1">
							{#each keys as key (key)}
								<kbd
									class="min-w-6 rounded-md border line recess px-1.5 py-0.5 text-center font-sans text-xs font-medium"
								>
									{key}
								</kbd>
							{/each}
						</dd>
					</div>
				{/each}
			</dl>
		{/each}
	</div>
</Modal>
