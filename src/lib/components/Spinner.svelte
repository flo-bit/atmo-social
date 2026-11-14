<script lang="ts">
	let { class: className = '', delay = 160 }: { class?: string; delay?: number } = $props();
</script>

<div
	class="loading-indicator flex justify-center py-8 {className}"
	style:animation-delay="{delay}ms"
	role="status"
	aria-label="Loading"
>
	<span
		class="size-5 animate-spin rounded-full border-2 border-base-300 border-t-accent-500 motion-reduce:animate-none dark:border-base-700 dark:border-t-accent-400"
	></span>
</div>

<style>
	.loading-indicator {
		animation: reveal 0s both;
	}
	@keyframes reveal {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
</style>
