<script lang="ts">
	import { Button, Icon, type LinkEmbedProps } from '@atmo-dev/kit';
	import {
		getCDNImageBlobUrl,
		getEventExternalImage,
		getEventThumbnail,
		isEventOngoing
	} from '@atmo-dev/kit/events-data';
	import { Badge } from '@atmo-dev/kit';
	import { CalendarDays, Check, MapPin, Star } from '@sketchyicons/svelte';
	import { deleteRecord, putRecord } from '#lib/actions.js';
	import { errorMessage } from '#lib/api.js';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { parseAtUri } from '#lib/util/uri.js';
	import * as TID from '@atcute/tid';
	import { getExternal } from '../external.js';
	import {
		checkFaces,
		eventHref,
		FACES_CHECKED,
		flatten,
		getEvent,
		getViewerRsvp,
		goingFaces,
		RSVP,
		type Indexed,
		type RsvpStatus
	} from './api.js';
	import { localAnswer, noteAnswer, sawEvent } from './answers.svelte.js';
	import type { EventRef } from './index.js';

	let { ref, fallback }: LinkEmbedProps<EventRef> = $props();
	const external = getExternal();

	let event = $derived(
		query(`embed:event:${ref.actor}/${ref.rkey}`, () => getEvent(ref.actor, ref.rkey))
	);
	let data = $derived(event.data);
	let value = $derived(data?.value ?? {});
	let image = $derived.by(() => {
		if (!data) return;
		const media = value.media as { role?: string; content?: any; alt?: string }[] | undefined;
		const own = getEventThumbnail(media) ?? media?.find((m) => m.role === 'header');
		const url = own?.content && getCDNImageBlobUrl({ did: data.did, blob: own.content });
		return url || getEventExternalImage(value as any)?.url || external?.().thumb;
	});
	let live = $derived(isEventOngoing(value.startsAt, value.endsAt));
	let when = $derived.by(() => {
		const date = new Date(live && value.endsAt ? value.endsAt : value.startsAt);
		if (Number.isNaN(date.getTime())) return '';
		const text = date.toLocaleString('en', {
			weekday: 'short',
			month: 'short',
			day: 'numeric',
			year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
		return live ? `Ends ${text}` : text;
	});
	let where = $derived.by(() => {
		const address = (value.locations as any[] | undefined)?.find(
			(l) => l?.name || l?.locality || l?.street
		);
		const place = [address?.name, address?.locality, address?.region].filter(Boolean).join(', ');
		return place || (String(value.mode ?? '').endsWith('#virtual') ? 'Online' : '');
	});
	// The newest few who are going, as atmo.rsvp has them: it knows nothing of this reader's
	// mutes and blocks, so each is looked up first and shown only when the reader may see them.
	let goingAccounts = $derived(data ? goingFaces(data).slice(0, FACES_CHECKED) : []);
	let accounts = $derived(
		goingAccounts.length && session.did
			? query(`event-faces:${session.did}:${goingAccounts.map((face) => face.did).join(',')}`, () =>
					checkFaces(goingAccounts.map((face) => face.did))
				)
			: undefined
	);
	let faces = $derived(
		session.did
			? goingAccounts.filter((face) => {
					const account = accounts?.data?.[face.did];
					if (!account) return false;
					const state = profileState(account);
					return !state.muted && !state.blocking && !state.blockedBy;
				})
			: goingAccounts
	);
	let cancelled = $derived(String(value.status ?? '').endsWith('#cancelled'));
	let past = $derived.by(() => {
		const end = value.endsAt ?? value.startsAt;
		return !!end && Date.parse(end) < Date.now();
	});

	// The viewer's answer. A local value wins over the index, which lags behind writes.
	let viewer = $derived(
		data && session.did
			? query(`embed:event-rsvp:${session.did}:${data.uri}`, () =>
					getViewerRsvp(session.did!, data.uri)
				)
			: undefined
	);
	let local = $state<{ uri: string; status: RsvpStatus } | null>();
	// Or one given elsewhere in the app a moment ago.
	let noted = $derived.by(() => {
		const answer = data && localAnswer(session.did, data.uri);
		if (!answer) return undefined;
		return answer.status
			? { uri: `at://${session.did}/${RSVP}/${answer.rkey}`, status: answer.status }
			: null;
	});
	let mine = $derived(
		local !== undefined ? local : noted !== undefined ? noted : (viewer?.data ?? null)
	);
	let going = $derived(
		Math.max(
			0,
			(data?.rsvpsGoingCount ?? 0) +
				(mine?.status === 'going' ? 1 : 0) -
				(viewer?.data?.status === 'going' ? 1 : 0)
		)
	);
	let busy = $state(false);

	async function answer(status: 'going' | 'interested') {
		if (!data || busy || !session.require()) return;
		busy = true;
		const previous = mine;
		const event = flatten(data as Indexed);
		if (event) sawEvent(event);
		try {
			if (previous?.status === status) {
				local = null;
				await deleteRecord(previous.uri);
				noteAnswer(session.did!, parseAtUri(previous.uri)!.rkey, null, data.uri);
			} else {
				// One answer per event: reuse the existing record's key when changing it.
				const rkey = previous ? parseAtUri(previous.uri)!.rkey : TID.now();
				local = { uri: `at://${session.did}/${RSVP}/${rkey}`, status };
				await putRecord(RSVP, rkey, {
					status: `${RSVP}#${status}`,
					subject: { uri: data.uri, cid: data.cid },
					createdAt: new Date().toISOString()
				});
				noteAnswer(session.did!, rkey, status, data.uri);
			}
		} catch (e) {
			local = previous;
			toast(errorMessage(e));
		} finally {
			busy = false;
		}
	}
</script>

{#if data}
	<div data-no-nav class="rounded-ui border line p-3">
		<a
			href={eventHref(ref.actor, ref.rkey)}
			data-sveltekit-preload-code="hover"
			class="group/event grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]"
		>
			{#if image}
				<img src={image} alt="" class="aspect-square w-full rounded-ui border line object-cover" />
			{:else}
				<span class="grid aspect-square w-full place-items-center rounded-ui recess muted">
					<Icon img={CalendarDays} size={28} />
				</span>
			{/if}
			<span class="min-w-0">
				<span class="flex items-center gap-1.5 text-xs font-medium muted">
					<Icon img={CalendarDays} size={14} class="shrink-0" />
					<span class="truncate">{when}</span>
					{#if live}<Badge class="shrink-0 px-1.5 py-0 text-[10px]">Live</Badge>{/if}
				</span>
				<span
					class="mt-0.5 line-clamp-2 block text-[15px] leading-snug font-semibold group-hover/event:action"
				>
					{value.name || external?.().title || 'Event'}
				</span>
				{#if where}
					<span class="mt-1 flex items-center gap-1.5 text-xs muted">
						<Icon img={MapPin} size={14} class="shrink-0" />
						<span class="truncate">{where}</span>
					</span>
				{/if}
			</span>
		</a>
		<div class="mt-3 flex flex-wrap items-center gap-2 border-t line pt-3">
			{#if cancelled}
				<span class="text-sm muted">Cancelled</span>
			{:else if past}
				<span class="text-sm muted">This event has ended</span>
			{:else}
				<Button
					size="sm"
					variant={mine?.status === 'going' ? 'primary' : 'secondary'}
					aria-pressed={mine?.status === 'going'}
					disabled={busy}
					onclick={() => answer('going')}
				>
					<Icon img={Check} size={15} />
					{mine?.status === 'going' ? 'Going' : 'Go'}
				</Button>
				<Button
					size="sm"
					variant={mine?.status === 'interested' ? 'primary' : 'secondary'}
					aria-pressed={mine?.status === 'interested'}
					disabled={busy}
					onclick={() => answer('interested')}
				>
					<Icon img={Star} size={15} /> Interested
				</Button>
			{/if}
			<span class="ml-auto flex items-center gap-2 text-xs muted">
				{#if faces.length}
					<span class="flex -space-x-1.5" aria-hidden="true">
						{#each faces.slice(0, 3) as face (face.did)}
							<UserAvatar
								profile={face}
								size={22}
								link={false}
								class="ring-2 ring-base-50 dark:ring-base-925"
							/>
						{/each}
					</span>
				{/if}
				{#if going}{going} going{/if}
			</span>
		</div>
	</div>
{:else if event.error}
	{@render fallback()}
{:else}
	<div class="h-36 animate-pulse rounded-ui border line recess motion-reduce:animate-none"></div>
{/if}
