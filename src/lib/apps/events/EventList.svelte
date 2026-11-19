<script lang="ts">
	import { Subheading } from '@atmo-dev/kit';
	import { EventCard } from '@atmo-dev/kit/events';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import { eventHref, eventList, eventPast, type EventList } from './api.js';

	let {
		list,
		did,
		empty = 'No events'
	}: { list: EventList; did?: string; empty?: string } = $props();
	let pager = $derived(eventList(list, did));
	// Answered events come upcoming first; the ones already over are set apart below.
	let past = $derived(list === 'going' ? pager.items.findIndex(eventPast) : -1);
</script>

<InfiniteList {pager} key={(event) => event.uri} {empty}>
	{#snippet item(event, index)}
		{#if index === past}
			<Subheading class="px-4 pb-2 {index ? 'pt-10' : 'pt-5'}">Past</Subheading>
		{/if}
		<div class="border-b line px-4 py-3 {index === past ? 'border-t' : ''}">
			<EventCard {event} href={eventHref(event.did, event.rkey)} />
		</div>
	{/snippet}
</InfiniteList>
