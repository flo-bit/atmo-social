<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import { EventView } from '@atmo-dev/kit/events';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { EVENTS_HOST } from '#lib/apps/events/api.js';
	import {
		eventAdapter,
		eventViewer,
		loadAttendees,
		loadEvent,
		withOwnAnswer
	} from '#lib/apps/events/view.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { restoreTheme } from '#lib/state/ui.svelte.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let event = $derived(
		query(`event:${session.did ?? ''}:${actor}/${rkey}`, () => loadEvent(actor, rkey, session.did))
	);
	// An answer given a moment ago is not in the index yet; this device still knows it. Read
	// once for each load: while the page is open, the event view keeps track of it itself.
	let data = $derived.by(() => {
		const loaded = event.data;
		return loaded && untrack(() => withOwnAnswer(loaded));
	});
	// Shared links point at the event's public page, which has a preview image.
	let canonical = $derived(`${EVENTS_HOST}/p/${actor}/e/${rkey}`);

	// The event UI links tags and mentions to bsky.app, whose paths are this app's too.
	function stay(event: MouseEvent) {
		const link = (event.target as Element | null)?.closest?.('a[href^="https://bsky.app/"]');
		if (!(link instanceof HTMLAnchorElement) || event.metaKey || event.ctrlKey || event.shiftKey)
			return;
		event.preventDefault();
		const url = new URL(link.href);
		void goto(url.pathname + url.search);
	}

	// An event brings its own colors; the app's return when leaving.
	$effect(() => () => queueMicrotask(restoreTheme));
</script>

<PageHeader title="Event" />

{#if data}
	{#key data.eventData.uri}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div onclick={stay}>
			<EventView
				{data}
				adapter={eventAdapter}
				viewer={eventViewer()}
				pageUrl={new URL(canonical)}
				shareUrlOverride={canonical}
				loadAttendees={() => loadAttendees(data.eventData.uri)}
			/>
		</div>
	{/key}
{:else if event.error}
	<div class="flex flex-col items-center gap-4 px-6 py-16 text-center">
		<p class="text-sm muted">{event.error}</p>
		<Button variant="secondary" onclick={() => event.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
