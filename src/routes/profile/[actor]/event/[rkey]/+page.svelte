<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import { EventView } from '@atmo-dev/kit/events';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { EVENTS_HOST } from '#lib/apps/events/api.js';
	import { eventAdapter, eventViewer, loadAttendees, loadEvent } from '#lib/apps/events/view.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { restoreTheme } from '#lib/state/ui.svelte.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let event = $derived(
		query(`event:${session.did ?? ''}:${actor}/${rkey}`, () => loadEvent(actor, rkey, session.did))
	);
	let data = $derived(event.data);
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

<svelte:head><title>{data?.eventData.name ?? 'Event'} · Atmo Social</title></svelte:head>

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
