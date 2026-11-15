<script lang="ts">
	import { Button, Icon, IconButton } from '@atmo-dev/kit';
	import { EventCard } from '@atmo-dev/kit/events';
	import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
	import { ChevronLeft, ChevronRight } from '@sketchyicons/svelte';

	let { events, href }: { events: FlatEventRecord[]; href: (event: FlatEventRecord) => string } =
		$props();

	const key = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
	let byDay = $derived.by(() => {
		const days = new Map<string, FlatEventRecord[]>();
		for (const event of events) {
			const day = key(new Date(event.startsAt));
			days.set(day, [...(days.get(day) ?? []), event]);
		}
		return days;
	});

	// Opens on the month of the first event, with that day chosen.
	const first = $derived(events.length ? new Date(events[0].startsAt) : new Date());
	let month = $state<Date | null>(null);
	let chosen = $state<string | null>(null);
	let shown = $derived(month ?? new Date(first.getFullYear(), first.getMonth(), 1));
	let day = $derived(chosen ?? key(first));
	// A busy day shows its first few events until asked for the rest.
	let open = $state(false);

	const step = (by: number) => {
		month = new Date(shown.getFullYear(), shown.getMonth() + by, 1);
	};
	// Weeks start on Monday.
	let cells = $derived.by(() => {
		const lead = (shown.getDay() + 6) % 7;
		const count = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
		return [
			...Array.from({ length: lead }, () => null),
			...Array.from(
				{ length: count },
				(_, i) => new Date(shown.getFullYear(), shown.getMonth(), i + 1)
			)
		];
	});
	const today = key(new Date());
	const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
</script>

<div class="rounded-panel border line p-3 sm:p-4">
	<div class="mb-3 flex items-center justify-between">
		<h3 class="font-semibold">
			{shown.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
		</h3>
		<div class="flex gap-1">
			<IconButton label="Previous month" size="sm" onclick={() => step(-1)}>
				<Icon img={ChevronLeft} size={17} />
			</IconButton>
			<IconButton label="Next month" size="sm" onclick={() => step(1)}>
				<Icon img={ChevronRight} size={17} />
			</IconButton>
		</div>
	</div>
	<div class="grid grid-cols-7 gap-1 text-center text-xs muted">
		{#each weekdays as name (name)}<span class="py-1">{name}</span>{/each}
	</div>
	<div class="grid grid-cols-7 gap-1">
		{#each cells as date, index (index)}
			{#if date}
				{@const id = key(date)}
				{@const count = byDay.get(id)?.length ?? 0}
				<button
					type="button"
					disabled={!count}
					aria-pressed={id === day}
					aria-label="{date.toLocaleDateString(undefined, {
						day: 'numeric',
						month: 'long'
					})}, {count} {count === 1 ? 'event' : 'events'}"
					onclick={() => ((chosen = id), (open = false))}
					class="relative grid h-10 place-items-center rounded-ui text-sm tabular-nums sm:h-12 {id ===
						day && count
						? 'bg-accent-600 font-semibold text-white'
						: count
							? 'bg-accent-500/10 font-medium text-accent-700 hover:bg-accent-500/20 dark:text-accent-300'
							: 'muted'} {id === today ? 'ring-1 ring-base-400 dark:ring-base-600' : ''}"
				>
					{date.getDate()}
					{#if count > 1}
						<span class="absolute right-1 bottom-0.5 text-[10px] opacity-80">{count}</span>
					{/if}
				</button>
			{:else}
				<span></span>
			{/if}
		{/each}
	</div>
</div>

<div class="mt-3 grid gap-3 sm:grid-cols-2">
	{#each (byDay.get(day) ?? []).slice(0, open ? undefined : 6) as event (event.uri)}
		<EventCard {event} href={href(event)} />
	{/each}
</div>
{#if !open && (byDay.get(day)?.length ?? 0) > 6}
	<Button variant="secondary" size="sm" class="mt-3" onclick={() => (open = true)}>
		Show all {byDay.get(day)?.length}
	</Button>
{/if}
