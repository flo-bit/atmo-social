<script lang="ts">
	let { class: className = '' }: { class?: string } = $props();
</script>

<div class="flex justify-center py-8 {className}" role="status" aria-label="Loading">
	<span
		class="size-5 animate-spin rounded-full border-2 border-base-300 border-t-accent-500 motion-reduce:animate-none dark:border-base-700 dark:border-t-accent-400"
	></span>
</div>
