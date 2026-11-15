<script lang="ts" module>
	import { setWorkerUrl } from 'maplibre-gl';
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

	// The dependency optimizer moves the map library, which breaks its own worker address.
	setWorkerUrl(workerUrl);
</script>

<script lang="ts">
	import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
	import { AttributionControl, MapLibre, Marker } from 'svelte-maplibre-gl';

	let { events, href }: { events: FlatEventRecord[]; href: (event: FlatEventRecord) => string } =
		$props();

	type Place = { event: FlatEventRecord; lat: number; lng: number };
	// Only events that say where they are, in coordinates.
	let places = $derived(
		events.flatMap((event): Place[] => {
			for (const location of (event.locations ?? []) as {
				latitude?: unknown;
				longitude?: unknown;
			}[]) {
				const lat = Number(location.latitude);
				const lng = Number(location.longitude);
				if (location.latitude != null && Number.isFinite(lat) && Number.isFinite(lng))
					return [{ event, lat, lng }];
			}
			return [];
		})
	);
	let center = $derived<[number, number]>(
		places.length
			? [
					places.reduce((sum, place) => sum + place.lng, 0) / places.length,
					places.reduce((sum, place) => sum + place.lat, 0) / places.length
				]
			: [10, 30]
	);
</script>

<div class="h-[26rem] overflow-hidden rounded-panel border line">
	<MapLibre
		class="h-full w-full"
		style="https://tiles.openfreemap.org/styles/liberty"
		zoom={1.4}
		{center}
		attributionControl={false}
	>
		<AttributionControl position="bottom-left" compact={true} />
		{#each places as place (place.event.uri)}
			<Marker lnglat={[place.lng, place.lat]}>
				{#snippet content()}
					<a
						href={href(place.event)}
						title={place.event.name}
						aria-label={place.event.name}
						class="block size-4 rounded-full bg-accent-600 ring-2 ring-white"
					></a>
				{/snippet}
			</Marker>
		{/each}
	</MapLibre>
</div>
<p class="mt-2 text-sm muted">
	{places.length} of {events.length}
	{events.length === 1 ? 'event has' : 'events have'} a place on the map.
</p>
