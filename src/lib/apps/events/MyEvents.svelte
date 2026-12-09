<script lang="ts" module>
	// The tab last looked at, so that coming back from an event returns to it.
	let lastTab = 'going';
</script>

<script lang="ts">
	import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
	import { Button, Subheading, Tabs } from '@atmo-dev/kit';
	import { EventCard } from '@atmo-dev/kit/events';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';
	import { answeredEvents, byDate, eventHref, eventOff, withLocal } from './api.js';
	import { localAnswers } from './answers.svelte.js';

	/**
	 * The reader's own events. With `limit`, the compact section for the Events page: the next
	 * few they are going to, and a link to the rest. Without, all of them under tabs: going,
	 * interested, and the ones they went to, with those called off marked as such.
	 */
	let { did, limit }: { did: string; limit?: number } = $props();

	let mine = $derived(query(`events:answered:${did}`, () => answeredEvents(did)));
	$effect(() => {
		const current = mine;
		return onPullRefresh(() => current.reload());
	});
	let all = $derived(mine.data && withLocal(mine.data, localAnswers(did)));
	// Called-off events stay in the reader's own lists, marked, so that they learn of it.
	let dated = $derived(byDate(all ?? [], Date.now(), { off: true }));
	let going = $derived(dated.upcoming.filter((entry) => entry.status === 'going'));
	let interested = $derived(dated.upcoming.filter((entry) => entry.status === 'interested'));
	let past = $derived(dated.past.filter((entry) => entry.status === 'going'));
	// What is coming up is what will take place.
	let shown = $derived(going.filter((entry) => !eventOff(entry.event)).slice(0, limit));
	// What the compact section leaves out.
	let more = $derived(going.length - shown.length + interested.length + past.length > 0);
	const tabs = [
		{ value: 'going', label: 'Going' },
		{ value: 'interested', label: 'Interested' },
		{ value: 'past', label: 'Past' }
	];
	let tab = $state(lastTab);
	$effect(() => void (lastTab = tab));
	let lists = $derived<Record<string, { entries: typeof going; empty: string }>>({
		going: { entries: going, empty: 'Nothing coming up' },
		interested: { entries: interested, empty: 'Nothing coming up' },
		past: { entries: past, empty: 'No past events' }
	});
</script>

{#snippet row(event: FlatEventRecord)}
	<div class="border-t line px-4 py-3">
		<EventCard {event} href={eventHref(event.did, event.rkey)} />
	</div>
{/snippet}

{#if limit}
	<section aria-labelledby="events-upcoming" class="border-b line">
		<div class="flex items-baseline justify-between gap-3 px-4 pt-5 pb-2">
			<Subheading id="events-upcoming">Upcoming</Subheading>
			{#if more}
				<a
					href="/events/going"
					aria-label="See all your events"
					class="text-sm font-medium action hover:underline"
				>
					See all
				</a>
			{/if}
		</div>
		{#each shown as { event } (event.uri)}
			{@render row(event)}
		{:else}
			{#if all}
				<p class="px-4 pb-5 text-sm muted">
					{more ? 'Nothing coming up' : 'Events you are going to appear here'}
				</p>
			{:else if mine.error}
				<p class="flex items-center justify-between gap-3 px-4 pb-5 text-sm muted">
					{mine.error}
					<Button variant="secondary" size="sm" onclick={() => mine.reload()}>Try again</Button>
				</p>
			{:else}
				<div class="border-t line px-4 py-3" aria-hidden="true">
					<div
						class="h-20 animate-pulse rounded-ui recess motion-reduce:animate-none sm:h-24"
					></div>
				</div>
			{/if}
		{/each}
	</section>
{:else if all}
	<Tabs items={tabs} bind:value={tab} label="Your events" class="tabs-bar">
		{#snippet children(value)}
			{#if value === tab}
				<div class="border-b line">
					{#each lists[value].entries as { event }, index (event.uri)}
						{@const off = eventOff(event)}
						<div class="px-4 py-3 {index ? 'border-t line' : ''}" data-event-off={off}>
							<EventCard {event} href={eventHref(event.did, event.rkey)} />
							{#if off}<p class="pt-2 text-sm font-medium muted">{off}</p>{/if}
						</div>
					{:else}
						<p class="px-6 py-14 text-center text-sm muted">{lists[value].empty}</p>
					{/each}
				</div>
			{/if}
		{/snippet}
	</Tabs>
{:else if mine.error}
	<div class="flex flex-col items-center gap-3 px-6 py-10 text-center">
		<p class="text-sm muted">{mine.error}</p>
		<Button variant="secondary" size="sm" onclick={() => mine.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner />
{/if}
