<script lang="ts">
	import { Checkbox } from '@atmo-dev/kit';

	let {
		label,
		description,
		checked,
		disabled = false,
		onchange
	}: {
		label: string;
		description?: string;
		checked: boolean;
		disabled?: boolean;
		onchange: (checked: boolean) => void;
	} = $props();
</script>

<label class="flex cursor-pointer items-center gap-4 border-b px-4 py-3 line hover:recess">
	<span class="min-w-0 flex-1">
		<span class="block text-[15px]">{label}</span>
		{#if description}<span class="mt-0.5 block text-sm leading-snug muted">{description}</span>{/if}
	</span>
	<Checkbox {checked} {disabled} onchange={(e) => onchange(e.currentTarget.checked)} />
</label>
