<script lang="ts">
	import { EventCard } from '@atmo-dev/kit/events';
	import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
	import { eventHref } from '#lib/apps/events/api.js';
	import EventCalendar from './EventCalendar.svelte';

	let { events, view }: { events: FlatEventRecord[]; view: 'cards' | 'calendar' | 'map' } =
		$props();
	const href = (event: FlatEventRecord) => eventHref(event.did, event.rkey);
</script>

{#if view === 'calendar'}
	<EventCalendar {events} {href} />
{:else if view === 'map'}
	<!-- The map library is large; load it only for pages that show a map. -->
	{#await import('./EventMap.svelte') then { default: EventMap }}
		<EventMap {events} {href} />
	{/await}
{:else}
	<div class="grid gap-3 sm:grid-cols-2">
		{#each events as event (event.uri)}
			<EventCard {event} href={href(event)} />
		{/each}
	</div>
{/if}
