import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
import type { AppBskyActorDefs } from '@atcute/bluesky';
import { get, resolveDid } from '#lib/api.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';

// Events are read from atmo.rsvp's public index, which also aggregates RSVPs.
export const EVENTS_HOST = 'https://atmo.rsvp';
/** Sites whose event links (`/p/{actor}/e/{rkey}`) are shown as events. */
export const EVENT_HOSTS = ['atmo.rsvp'];
export const EVENT = 'community.lexicon.calendar.event';
export const RSVP = 'community.lexicon.calendar.rsvp';
export type RsvpStatus = 'going' | 'interested' | 'notgoing';

type RsvpRecord = { uri: string; did?: string; value?: { status?: string; createdAt?: string } };
type ProfileRecord = {
	did: string;
	handle?: string;
	value?: { displayName?: string; avatar?: { ref?: { $link?: string } } };
};
export type EventResponse = {
	uri: string;
	cid: string;
	did: string;
	rkey: string;
	value: Record<string, any>;
	rsvpsGoingCount?: number;
	rsvpsInterestedCount?: number;
	rsvps?: Record<string, RsvpRecord[]>;
	profiles?: ProfileRecord[];
};

export async function xrpc<T>(
	method: string,
	params: Record<string, string | number | boolean>
): Promise<T> {
	const search = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
	const res = await fetch(`${EVENTS_HOST}/xrpc/${method}?${search}`);
	const body = await res.json().catch(() => ({}));
	if (!res.ok || body.error) throw new Error(body.message || body.error || 'Event unavailable');
	return body as T;
}

export async function getEvent(
	actor: string,
	rkey: string,
	hydrateRsvps = 8
): Promise<EventResponse> {
	const did = await resolveDid(actor);
	return xrpc('rsvp.atmo.event.getRecord', {
		uri: `at://${did}/${EVENT}/${rkey}`,
		hydrateRsvps,
		profiles: true
	});
}

/** The viewer's own answer, if any. */
export async function getViewerRsvp(
	viewer: string,
	eventUri: string
): Promise<{ uri: string; status: RsvpStatus } | null> {
	const { records } = await xrpc<{ records: RsvpRecord[] }>('rsvp.atmo.rsvp.listRecords', {
		actor: viewer,
		subjectUri: eventUri
	});
	const record = records[0];
	const status = record?.value?.status?.split('#')[1] as RsvpStatus | undefined;
	return record && status ? { uri: record.uri, status } : null;
}

/** People going, most recent answer first, for those whose profile came with the event. */
export function goingFaces(event: EventResponse) {
	const profiles = new Map((event.profiles ?? []).map((p) => [p.did, p]));
	const going = event.rsvps?.going ?? event.rsvps?.[`${RSVP}#going`] ?? [];
	const at = (rsvp: RsvpRecord) => Date.parse(rsvp.value?.createdAt ?? '') || 0;
	return [...going]
		.sort((a, b) => at(b) - at(a))
		.flatMap((rsvp) => {
			// The author is the repo in the record's address.
			const profile = profiles.get(rsvp.did ?? rsvp.uri.split('/')[2]);
			const blob = profile?.value?.avatar?.ref?.$link;
			return profile
				? [
						{
							did: profile.did,
							handle: profile.handle ?? profile.did,
							displayName: profile.value?.displayName,
							avatar: blob
								? `https://cdn.bsky.app/img/avatar_thumbnail/plain/${profile.did}/${blob}@jpeg`
								: undefined
						}
					]
				: [];
		});
}

/** How many of the newest going accounts are checked, for the few faces shown. */
export const FACES_CHECKED = 8;

/**
 * The going accounts as the app view has them for the signed-in reader, with their mutes and
 * blocks, by DID. An account it does not return (taken down, deactivated) is left out.
 */
export async function checkFaces(
	dids: string[]
): Promise<Record<string, AppBskyActorDefs.ProfileViewDetailed>> {
	const { profiles } = await get('app.bsky.actor.getProfiles', {
		actors: dids.slice(0, 25) as `did:${string}:${string}`[]
	});
	return Object.fromEntries(profiles.map((profile) => [profile.did, profile]));
}

type Blob = { ref?: { $link?: string } };
export type Profile = {
	did: string;
	handle?: string;
	value?: { displayName?: string; avatar?: Blob };
};
export type Rsvp = {
	did: string;
	rkey?: string;
	value?: { status?: string; subject?: { uri?: string } };
};
export type Indexed = {
	uri: string;
	cid?: string;
	did: string;
	rkey: string;
	value?: Record<string, any>;
	rsvps?: Record<string, Rsvp[]>;
	rsvpsCount?: number;
	rsvpsGoingCount?: number;
	rsvpsInterestedCount?: number;
	rsvpsNotgoingCount?: number;
	profiles?: Profile[];
};

export const avatar = (profile?: Profile) => {
	const cid = profile?.value?.avatar?.ref?.$link;
	return cid && profile
		? `https://cdn.bsky.app/img/avatar_thumbnail/plain/${profile.did}/${cid}@jpeg`
		: undefined;
};

/** An indexed event in the shape Kit's event components take. */
export function flatten(record: Indexed): FlatEventRecord | null {
	if (!record.value?.startsAt) return null;
	const { uri, cid, did, rkey, rsvps, rsvpsCount } = record;
	const { rsvpsGoingCount, rsvpsInterestedCount, rsvpsNotgoingCount } = record;
	return {
		...record.value,
		...{ uri, cid: cid ?? null, did, rkey, rsvps, rsvpsCount },
		...{ rsvpsGoingCount, rsvpsInterestedCount, rsvpsNotgoingCount }
	} as FlatEventRecord;
}

/** An event's page in this app. */
export const eventHref = (actor: string, rkey: string) =>
	`/profile/${encodeURIComponent(actor)}/event/${encodeURIComponent(rkey)}`;

/** How long an event that names no end is taken to last. */
const ASSUMED_LENGTH = 6 * 3600_000;

/**
 * Over: its end has passed. An event that names no end (or an unreadable one) is taken to
 * last six hours, so that an evening meetup is not "past" while it is happening.
 */
export function eventPast(event: FlatEventRecord, now = Date.now()) {
	const end = Date.parse(event.endsAt ?? '');
	return (Number.isFinite(end) ? end : Date.parse(event.startsAt) + ASSUMED_LENGTH) < now;
}

/** What to say of an event that was called off or put off: not something to turn up to. */
export function eventOff(event: FlatEventRecord): 'Cancelled' | 'Postponed' | undefined {
	const status = (event as { status?: string }).status ?? '';
	return status.endsWith('#cancelled')
		? 'Cancelled'
		: status.endsWith('#postponed')
			? 'Postponed'
			: undefined;
}

/**
 * Where the events that are over begin in a list that has the coming ones first; -1 when
 * none is over.
 */
export const firstPast = (events: FlatEventRecord[], now = Date.now()) =>
	events.findIndex((event) => eventPast(event, now));

export type Answered = { event: FlatEventRecord; status: RsvpStatus };

/**
 * One entry per event from an account's answers, as the index lists them (latest answer
 * first). An account can hold several answers to one event; the latest counts. Answers of
 * "not going", to events the index no longer has, and to events whose start is not a date,
 * are left out.
 */
export function answered(rsvps: (Rsvp & { event?: Indexed })[]): Answered[] {
	const seen = new Set<string>();
	const found: Answered[] = [];
	for (const rsvp of rsvps) {
		const uri = rsvp.event?.uri ?? rsvp.value?.subject?.uri;
		if (!uri || seen.has(uri)) continue;
		seen.add(uri);
		const status = rsvp.value?.status?.split('#')[1];
		const event = rsvp.event && flatten(rsvp.event);
		if (!event || !Number.isFinite(Date.parse(event.startsAt))) continue;
		if (status === 'going' || status === 'interested') found.push({ event, status });
	}
	return found;
}

/** An answer given on this device that the index may not have yet; null status: taken back. */
export type LocalAnswer = { status: RsvpStatus | null; rkey: string; event?: FlatEventRecord };

/** The index's list with this device's newer answers laid over it, newest answers first. */
export function withLocal(entries: Answered[], local: Map<string, LocalAnswer>): Answered[] {
	if (!local.size) return entries;
	const kept = entries.flatMap((entry) => {
		const answer = local.get(entry.event.uri);
		if (!answer) return [entry];
		return answer.status === 'going' || answer.status === 'interested'
			? [{ event: entry.event, status: answer.status }]
			: [];
	});
	const listed = new Set(entries.map((entry) => entry.event.uri));
	const added: Answered[] = [];
	for (const [uri, { status, event }] of local)
		if (!listed.has(uri) && event && (status === 'going' || status === 'interested'))
			added.push({ event, status });
	return [...added, ...kept];
}

/**
 * What is coming (or under way), soonest first, and what has been, latest first. An event
 * whose start is not a date is in neither. Events called off or put off are left out too,
 * unless `off` asks for them: they are for the reader's own list, where they are marked.
 */
export function byDate<T extends { event: FlatEventRecord }>(
	entries: T[],
	now = Date.now(),
	{ off = false } = {}
) {
	const starts = (entry: T) => Date.parse(entry.event.startsAt);
	const dated = entries.filter(
		(entry) => Number.isFinite(starts(entry)) && (off || !eventOff(entry.event))
	);
	return {
		upcoming: dated
			.filter((entry) => !eventPast(entry.event, now))
			.sort((a, b) => starts(a) - starts(b)),
		past: dated.filter((entry) => eventPast(entry.event, now)).sort((a, b) => starts(b) - starts(a))
	};
}

/**
 * The events an account is going to or interested in. The index can filter answers by
 * account and status, but orders them only by when they were given and cannot filter by the
 * event's date, so they are all read (within reason) and ordered here.
 */
export async function answeredEvents(did: string): Promise<Answered[]> {
	const rsvps: (Rsvp & { event?: Indexed })[] = [];
	let cursor: string | undefined;
	for (let request = 0; request < 10; request++) {
		const found = await xrpc<{ records: (Rsvp & { event?: Indexed })[]; cursor?: string }>(
			'rsvp.atmo.rsvp.listRecords',
			{ limit: 100, actor: did, hydrateEvent: true, ...(cursor ? { cursor } : {}) }
		);
		rsvps.push(...found.records);
		cursor = found.cursor;
		if (!cursor) break;
	}
	return answered(rsvps);
}

export type EventList = 'popular' | 'hosting' | 'going';

/** A list of events: popular upcoming ones, or those an account hosts or answered. */
export const eventList = (list: EventList, did = '') =>
	pager(
		`events:${list}:${did}`,
		() =>
			new Pager<FlatEventRecord>(
				async (cursor) => {
					type Page<T> = { records: T[]; cursor?: string };
					if (list === 'going') {
						const { upcoming, past } = byDate(await answeredEvents(did));
						return { items: [...upcoming, ...past].map((entry) => entry.event) };
					}
					const page = { limit: 30, ...(cursor ? { cursor } : {}) };
					const found =
						list === 'hosting'
							? await xrpc<Page<Indexed>>('rsvp.atmo.event.listRecords', {
									...page,
									actor: did,
									sort: 'startsAt',
									order: 'desc'
								})
							: await xrpc<Page<Indexed>>('rsvp.atmo.event.listDiscoverable', {
									...page,
									startsAtMin: new Date().toISOString(),
									sort: 'rsvpsGoingCount',
									order: 'desc'
								});
					return {
						items: found.records.flatMap((record) => flatten(record) ?? []),
						cursor: found.cursor
					};
				},
				(event) => event.uri
			)
	);

type Attendee = { did: string; status: 'going' | 'interested' };
type Attendees<T> = { going: T[]; interested: T[]; goingCount?: number; interestedCount?: number };

/**
 * An event's attendees with the viewer's answer from this device in place of the one the
 * index has (`indexed`), which may be older: the viewer is listed first under their answer,
 * and counted once.
 */
export function withViewerAnswer<T extends Attendee>(
	attendees: Attendees<T>,
	viewer: Omit<T, 'status'>,
	indexed: RsvpStatus | null | undefined,
	local: RsvpStatus | null
): Attendees<T> {
	const others = (list: T[]) => list.filter((entry) => entry.did !== viewer.did);
	const group = (name: 'going' | 'interested') => {
		const list = others(attendees[name]);
		// The index counts the viewer where its answer says so, listed in the sample or not.
		const listed = attendees[name].length !== list.length || indexed === name;
		const rest = Math.max(list.length, (attendees[`${name}Count`] ?? 0) - (listed ? 1 : 0));
		return local === name
			? { list: [{ ...viewer, status: name } as T, ...list], count: rest + 1 }
			: { list, count: rest };
	};
	const going = group('going');
	const interested = group('interested');
	return {
		going: going.list,
		interested: interested.list,
		goingCount: going.count,
		interestedCount: interested.count
	};
}
