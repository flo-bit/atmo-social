import { resolveDid } from '#lib/api.js';

// Events are read from atmo.rsvp's public index, which also aggregates RSVPs.
const HOST = 'https://atmo.rsvp';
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
	const res = await fetch(`${HOST}/xrpc/${method}?${search}`);
	const body = await res.json().catch(() => ({}));
	if (!res.ok || body.error) throw new Error(body.message || body.error || 'Event unavailable');
	return body as T;
}

export async function getEvent(actor: string, rkey: string): Promise<EventResponse> {
	const did = await resolveDid(actor);
	return xrpc('rsvp.atmo.event.getRecord', {
		uri: `at://${did}/${EVENT}/${rkey}`,
		hydrateRsvps: 8,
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
