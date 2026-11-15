import {
	getParentEventRef,
	isConferenceEvent,
	parseEventUri,
	type AttendeeInfo,
	type EditorAdapter,
	type EditorViewer,
	type EventViewData,
	type FlatEventRecord,
	type HostProfile
} from '@atmo-dev/kit/events-data';
import { parseRichText, richTextToPlainText } from '@atmo-dev/kit/richtext';
import { createRecord, deleteRecord, putRecord } from './actions.js';
import { get, resolveDid } from './api.js';
import { uploadBlob } from './compose.js';
import { EVENT, RSVP, xrpc, type RsvpStatus } from './embeds/event/api.js';
import { session } from './state/session.svelte.js';

/*
 * Event pages are Kit's EventView fed from atmo.rsvp's public index. The index is read
 * straight from the browser; answers are written to the viewer's own repository.
 */

export const EVENTS_HOST = 'https://atmo.rsvp';
const VOD_PLAYLIST = 'https://vod-beta.stream.place/xrpc/place.stream.playback.getVideoPlaylist';

type Blob = { ref?: { $link?: string } };
type Profile = { did: string; handle?: string; value?: { displayName?: string; avatar?: Blob } };
type Rsvp = { did: string; rkey?: string; value?: { status?: string; subject?: { uri?: string } } };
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

const avatar = (profile?: Profile) => {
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

function host(did: string, profiles?: Profile[]): HostProfile | null {
	const profile = profiles?.find((entry) => entry.did === did);
	return profile
		? {
				did,
				handle: profile.handle,
				displayName: profile.value?.displayName,
				avatar: avatar(profile)
			}
		: null;
}

function attendees(
	rsvps: Record<string, Rsvp[]> | undefined,
	profiles: Profile[] | undefined,
	counts: { going?: number; interested?: number }
): EventViewData['attendees'] {
	const byDid = new Map((profiles ?? []).map((profile) => [profile.did, profile]));
	const group = (status: 'going' | 'interested'): AttendeeInfo[] => {
		// An account can hold several answers to one event; the first is enough.
		const dids = [...new Set((rsvps?.[status] ?? []).map((rsvp) => rsvp.did))];
		return dids.map((did) => {
			const profile = byDid.get(did);
			return {
				did,
				status,
				avatar: avatar(profile),
				name: profile?.value?.displayName || profile?.handle || did,
				handle: profile?.handle,
				url: `/profile/${encodeURIComponent(profile?.handle || did)}`
			};
		});
	};
	const going = group('going');
	const interested = group('interested');
	return {
		going,
		interested,
		goingCount: Math.max(counts.going ?? 0, going.length),
		interestedCount: Math.max(counts.interested ?? 0, interested.length)
	};
}

const status = (value?: string) => value?.split('#').pop() as RsvpStatus | undefined;
const vod = (uri: unknown) =>
	typeof uri === 'string'
		? { playlistUrl: `${VOD_PLAYLIST}?uri=${encodeURIComponent(uri)}` }
		: null;
const describe = (event: { description?: string; facets?: unknown }) =>
	event.description?.trim()
		? parseRichText(event.description, {
				facets: event.facets as never,
				markdown: true,
				detectLinks: true
			})
		: null;
const quiet = <T>(request: Promise<T>) => request.catch(() => null);

/** Everything EventView shows for one event. Throws when the event itself is unavailable. */
export async function loadEvent(
	actor: string,
	rkey: string,
	viewer: string | null
): Promise<EventViewData> {
	const did = await resolveDid(actor);
	const uri = `at://${did}/${EVENT}/${rkey}`;
	const record = await xrpc<Indexed>('rsvp.atmo.event.getRecord', {
		uri,
		hydrateRsvps: 20,
		profiles: true
	});
	const eventData = flatten(record);
	if (!eventData) throw new Error('Event not found');
	const extra = (eventData.additionalData ?? {}) as Record<string, any>;
	const conference = isConferenceEvent(eventData);
	const parent = getParentEventRef(eventData);
	const parentAt = parent ? parseEventUri(parent.uri) : null;
	const speakers = (extra.speakers as { id?: string; name: string }[] | undefined) ?? [];

	// The event is in; the rest is decoration and must not take the page down.
	const [mine, parentRecord, talks, answers, speakerProfiles] = await Promise.all([
		viewer
			? quiet(
					xrpc<{ records: Rsvp[] }>('rsvp.atmo.rsvp.listRecords', {
						actor: viewer,
						subjectUri: uri,
						limit: 1
					})
				)
			: null,
		parentAt
			? quiet(
					xrpc<Indexed>('rsvp.atmo.event.getRecord', {
						uri: `at://${parentAt.did}/${EVENT}/${parentAt.rkey}`,
						profiles: true
					})
				)
			: null,
		conference
			? quiet(
					xrpc<{ records: Indexed[] }>('rsvp.atmo.event.listTalks', {
						actor: did,
						parentUri: uri,
						sort: 'startsAt',
						order: 'asc',
						limit: 300
					})
				)
			: null,
		// The viewer's answers, so the timetable can mark each talk.
		conference && viewer
			? quiet(
					xrpc<{ records: Rsvp[] }>('rsvp.atmo.rsvp.listRecords', { actor: viewer, limit: 200 })
				)
			: null,
		Promise.all(
			speakers.map(async (speaker) => {
				const found = speaker.id
					? await quiet(
							xrpc<{ profiles: Profile[] }>('rsvp.atmo.getProfile', { actor: speaker.id })
						)
					: null;
				const profile = found?.profiles?.[0];
				return {
					id: speaker.id,
					name: speaker.name,
					avatar: avatar(profile),
					handle: speaker.id ? profile?.handle || speaker.id : undefined
				};
			})
		)
	]);

	const conferenceTalks = (talks?.records ?? []).flatMap((talk) => flatten(talk) ?? []);
	const conferenceRsvpStatuses: Record<string, string> = {};
	const conferenceRsvpRkeys: Record<string, string> = {};
	for (const answer of answers?.records ?? []) {
		const subject = answer.value?.subject?.uri;
		const answered = status(answer.value?.status);
		if (!subject || !answered) continue;
		conferenceRsvpStatuses[subject] = answered;
		if (answer.rkey) conferenceRsvpRkeys[subject] = answer.rkey;
	}
	const own = mine?.records?.[0];
	const parentEvent = parentRecord ? flatten(parentRecord) : null;

	return {
		eventData,
		description: describe(eventData),
		actorDid: did,
		rkey,
		hostProfile: host(did, record.profiles),
		attendees: attendees(record.rsvps, record.profiles, {
			going: record.rsvpsGoingCount,
			interested: record.rsvpsInterestedCount
		}),
		viewerRsvpStatus: status(own?.value?.status) ?? null,
		viewerRsvpRkey: own?.rkey ?? null,
		speakerProfiles,
		parentEvent,
		parentEventActor: parentAt
			? (host(parentAt.did, parentRecord?.profiles)?.handle ?? parentAt.did)
			: null,
		vod: vod(extra.vodAtUri),
		conferenceTalks,
		conferenceTalkDescriptions: Object.fromEntries(
			conferenceTalks.flatMap((talk) => {
				const document = describe(talk);
				return document ? [[talk.uri, richTextToPlainText(document)]] : [];
			})
		),
		conferenceTimezone: (eventData as { timezone?: string }).timezone ?? 'UTC',
		conferenceRsvpStatuses,
		conferenceRsvpRkeys,
		conferenceVods: Object.fromEntries(
			conferenceTalks.flatMap((talk) => {
				const video = vod((talk.additionalData as Record<string, unknown> | undefined)?.vodAtUri);
				return video ? [[talk.uri, video]] : [];
			})
		),
		loggedIn: !!viewer
	};
}

/** The complete attendee lists, fetched when someone opens one. */
export async function loadAttendees(eventUri: string): Promise<EventViewData['attendees']> {
	const list = (answer: 'going' | 'interested') =>
		xrpc<{ records: Rsvp[]; profiles?: Profile[] }>('rsvp.atmo.rsvp.listRecords', {
			subjectUri: eventUri,
			status: `${RSVP}#${answer}`,
			profiles: true,
			limit: 200
		});
	const [going, interested] = await Promise.all([list('going'), list('interested')]);
	return attendees(
		{ going: going.records, interested: interested.records },
		[...(going.profiles ?? []), ...(interested.profiles ?? [])],
		{}
	);
}

export const eventViewer = (): EditorViewer => ({
	isLoggedIn: session.signedIn,
	canPostToBluesky: session.signedIn,
	did: session.did,
	handle: session.profile?.handle,
	displayName: session.profile?.displayName,
	avatar: session.profile?.avatar
});

/** Writes go to the signed-in account's repository; events are edited on atmo.rsvp. */
export const eventAdapter: EditorAdapter = {
	features: { delete: false, recurring: false },
	urls: {
		profile: (actor) => `/profile/${encodeURIComponent(actor)}`,
		event: (actor, rkey) => `/profile/${encodeURIComponent(actor)}/event/${rkey}`,
		edit: (actor, rkey) => `${EVENTS_HOST}/p/${actor}/e/${rkey}/edit`,
		talks: (actor, rkey) => `${EVENTS_HOST}/p/${actor}/e/${rkey}/talks`
	},
	async putRecord({ collection, rkey, record }) {
		return { uri: (await putRecord(collection, rkey, record)).uri };
	},
	async createRecord({ collection, rkey, record }) {
		const created = await createRecord(collection, record, rkey);
		return { uri: created.uri, cid: created.cid };
	},
	async deleteRecord({ collection, rkey }) {
		await deleteRecord(`at://${session.did}/${collection}/${rkey}`);
	},
	uploadBlob: (blob) => uploadBlob(blob) as never,
	async getRecord({ did, collection, rkey }) {
		const { value } = await get('com.atproto.repo.getRecord', {
			repo: did as never,
			collection: collection as never,
			rkey
		});
		return { value: value as Record<string, unknown> };
	},
	resolveHandle: resolveDid,
	onSaved() {},
	requestLogin: () => void session.require()
};
