<!-- A line over time for many points, where bars would be too thin. -->
<script lang="ts">
	import { compact } from '#lib/util/format.js';

	let { data, height = 160 }: { data: { label: string; value: number }[]; height?: number } =
		$props();
	const WIDTH = 600;
	let most = $derived(Math.max(1, ...data.map((entry) => entry.value)));
	let points = $derived(
		data.map((entry, index) => [
			data.length > 1 ? (index / (data.length - 1)) * WIDTH : WIDTH / 2,
			height - 4 - (entry.value / most) * (height - 12)
		])
	);
	let line = $derived(points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
</script>

<div>
	<div class="flex justify-between text-[11px] muted tabular-nums">
		<span>{compact(most)}</span>
	</div>
	<svg
		viewBox="0 0 {WIDTH} {height}"
		preserveAspectRatio="none"
		class="w-full"
		style="height:{height}px"
		role="img"
		aria-label="Line chart"
	>
		{#if points.length}
			<polygon points="0,{height} {line} {WIDTH},{height}" class="fill-accent-500/12" />
			<polyline
				points={line}
				fill="none"
				stroke-width="2"
				vector-effect="non-scaling-stroke"
				stroke-linejoin="round"
				class="stroke-accent-500"
			/>
		{/if}
	</svg>
	<div class="mt-1.5 flex justify-between text-[11px] muted">
		<span>{data[0]?.label ?? ''}</span>
		<span>{data.at(-1)?.label ?? ''}</span>
	</div>
</div>
