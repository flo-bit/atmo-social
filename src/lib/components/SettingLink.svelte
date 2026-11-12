<script lang="ts">
	import { Icon, type IconNode } from '@atmo-dev/kit';
	import { ChevronRight } from '@sketchyicons/svelte';

	let {
		href,
		label,
		icon,
		detail
	}: { href: string; label: string; icon?: IconNode; detail?: string } = $props();
</script>

<a {href} class="flex min-h-13 items-center gap-3 border-b line px-4 py-3 hover:recess">
	{#if icon}<Icon img={icon} size={20} class="shrink-0 muted" />{/if}
	<span class="min-w-0 flex-1 text-[15px]">{label}</span>
	{#if detail}<span class="truncate text-sm muted">{detail}</span>{/if}
	<Icon img={ChevronRight} size={17} class="shrink-0 muted" />
</a>
