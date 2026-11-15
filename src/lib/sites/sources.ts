import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
import { get, resolveDid } from '../api.js';
import { xrpc } from '../embeds/event/api.js';
import { flatten, type Indexed } from '../events.js';
import { loadFeedItems, type FeedItem } from '../feeds.js';
import type { EventsSource, PostsSource, RecordsSource } from './types.js';

// Everything a page shows from the network is read here, from what its sections declare.
// The blocks only draw what they are given.

export const loadPosts = (source: PostsSource, limit: number): Promise<FeedItem[]> =>
	loadFeedItems(source, limit);

export async function loadEvents(source: EventsSource, limit: number): Promise<FlatEventRecord[]> {
	const now = new Date().toISOString();
	const past = source.when === 'past';
	const params: Record<string, string | number> = { limit };
	if (source.when !== 'all') params[past ? 'startsAtMax' : 'startsAtMin'] = now;
	if (source.sort === 'popular') Object.assign(params, { sort: 'rsvpsGoingCount', order: 'desc' });
	else if (source.sort === 'newest') Object.assign(params, { sort: 'createdAt', order: 'desc' });
	else Object.assign(params, { sort: 'startsAt', order: past ? 'desc' : 'asc' });
	if (source.search) params.search = source.search;
	if (source.actor) params.actor = await resolveDid(source.actor.replace(/^@/, ''));
	const { records } = await xrpc<{ records: Indexed[] }>(
		'rsvp.atmo.event.listDiscoverable',
		params
	);
	return records.flatMap((record) => flatten(record) ?? []);
}

export async function loadPeople(
	actors: string[]
): Promise<AppBskyActorDefs.ProfileViewDetailed[]> {
	const { profiles } = await get('app.bsky.actor.getProfiles', { actors: actors.slice(0, 25) });
	// In the order they were listed.
	const place = new Map(actors.map((actor, index) => [actor.toLowerCase(), index]));
	const at = (profile: { handle: string; did: string }) =>
		place.get(profile.handle.toLowerCase()) ?? place.get(profile.did) ?? 99;
	return [...profiles].sort((a, b) => at(a) - at(b));
}

export const loadProfile = (actor: string) =>
	get('app.bsky.actor.getProfile', { actor: actor.replace(/^@/, '') });

/** Where an account keeps its records. */
async function pdsOf(did: string): Promise<string> {
	const url = did.startsWith('did:web:')
		? `https://${decodeURIComponent(did.slice(8))}/.well-known/did.json`
		: `https://plc.directory/${did}`;
	const document = (await (await fetch(url)).json()) as {
		service?: { id: string; serviceEndpoint: string }[];
	};
	const pds = document.service?.find((service) => service.id.endsWith('#atproto_pds'));
	if (!pds || !/^https:\/\//.test(pds.serviceEndpoint)) throw new Error('Account not found');
	return pds.serviceEndpoint.replace(/\/$/, '');
}

export type AnyRecord = { uri: string; value: Record<string, unknown> };

/** Records of any kind, read straight from their owner's repository. */
export async function loadRecords(source: RecordsSource, limit: number): Promise<AnyRecord[]> {
	const did = await resolveDid(source.repo.replace(/^@/, ''));
	const search = new URLSearchParams({
		repo: did,
		collection: source.collection,
		limit: String(limit)
	});
	const response = await fetch(`${await pdsOf(did)}/xrpc/com.atproto.repo.listRecords?${search}`);
	if (!response.ok) throw new Error('These records could not be read');
	return ((await response.json()) as { records: AnyRecord[] }).records;
}

/** A value inside a record by dotted path, e.g. "subject.title". Only text and numbers. */
export function field(record: AnyRecord, path: string | undefined): string | undefined {
	if (!path) return undefined;
	let value: unknown = record.value;
	for (const key of path.split('.')) {
		if (value === null || typeof value !== 'object') return undefined;
		value = (value as Record<string, unknown>)[key];
	}
	return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}
