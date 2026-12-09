<!-- An activity grid: one square per day, darker for more, a column per week. -->
<script lang="ts">
	import { dayOf } from './data.js';

	let {
		days,
		from,
		to = new Date(),
		unit = 'post'
	}: {
		/** Amount per day, keyed YYYY-MM-DD (see `countBy`). */
		days: Record<string, number>;
		/** First day shown; a year before `to` when left out. */
		from?: string | Date;
		to?: string | Date;
		/** What is being counted, singular, for the labels. */
		unit?: string;
	} = $props();

	let end = $derived(new Date(to));
	let start = $derived(
		from ? new Date(from) : new Date(end.getFullYear() - 1, end.getMonth(), end.getDate() + 1)
	);
	// Columns are weeks starting on Monday; the first is padded to line the days up.
	let weeks = $derived.by(() => {
		const cells: (string | null)[] = Array.from({ length: (start.getDay() + 6) % 7 }, () => null);
		for (let day = new Date(start); day <= end; day.setDate(day.getDate() + 1))
			cells.push(dayOf(day));
		return Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) =>
			cells.slice(week * 7, week * 7 + 7)
		);
	});
	let most = $derived(Math.max(1, ...Object.values(days)));
	let total = $derived(weeks.flat().reduce((count, day) => count + ((day && days[day]) || 0), 0));
	const shade = (amount: number) => (amount ? Math.min(4, Math.ceil((amount / most) * 4)) : 0);
	const shades = [
		'bg-base-200 dark:bg-base-800',
		'bg-accent-500/30',
		'bg-accent-500/55',
		'bg-accent-500/80',
		'bg-accent-500'
	];
	const month = (day: string) =>
		new Date(`${day}T12:00`).toLocaleDateString(undefined, { month: 'short' });
	const label = (day: string) =>
		`${days[day] ?? 0} ${(days[day] ?? 0) === 1 ? unit : `${unit}s`} on ${new Date(`${day}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`;
</script>

<div class="overflow-x-auto pb-1">
	<div class="inline-flex gap-[3px]" role="img" aria-label="{total} {unit}s in this period">
		{#each weeks as week, index (index)}
			{@const first = week.find((day) => day)}
			{@const before = index ? weeks[index - 1].find((day) => day) : undefined}
			<div class="grid grid-rows-[1rem_repeat(7,auto)] gap-[3px]">
				<span class="text-[10px] leading-4 whitespace-nowrap muted">
					{first && (!before || month(first) !== month(before)) ? month(first) : ''}
				</span>
				{#each week as day, row (row)}
					{#if day}
						<span class="size-3 rounded-[3px] {shades[shade(days[day] ?? 0)]}" title={label(day)}
						></span>
					{:else}
						<span class="size-3"></span>
					{/if}
				{/each}
			</div>
		{/each}
	</div>
</div>
<p class="mt-2 flex items-center gap-1.5 text-xs muted">
	<span class="mr-auto tabular-nums">
		{total.toLocaleString()}
		{total === 1 ? unit : `${unit}s`}
	</span>
	Less
	{#each shades as tone (tone)}<span class="size-3 rounded-[3px] {tone}"></span>{/each}
	More
</p>
