import type { ModerationOptions } from '@atcute/bluesky-moderation';
import { isDid, isRecordKey } from '@atcute/lexicons/syntax';
import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
import { getLiveStreamsCached, type LivestreamView } from '@atmo-dev/kit/streamplace-data';
import { loadPost } from '#lib/apps/blog/api.js';
import { blogVerdict, declaredVerdict } from '#lib/apps/blog/moderation.js';
import { isBridged, selfLabels, unlisted } from '#lib/apps/blog/records.js';
import { eventPast, getEvent, type EventResponse } from '#lib/apps/events/api.js';
import { loadGallery } from '#lib/apps/grain/api.js';
import { authorsOf, current } from '#lib/apps/streamplace/api.js';
import { streamVerdict, withTimeout } from '#lib/apps/streamplace/moderation.js';
import { tangledForm } from '#lib/apps/tangled/moderation.js';
import { indexedReview } from '#lib/apps/watch/embed.js';
import { actorOf, listable } from '#lib/apps/watch/moderation.js';
import { leftOut, profileUi } from '#lib/moderation.js';
import { prefetch } from '#lib/state/query.svelte.js';
import { session } from '#lib/state/session.svelte.js';
import { inParallel } from '#lib/util/parallel.js';
import { parseAtUri } from '#lib/util/uri.js';
import type { ForYouSkeletonEntry } from './foryou.js';
import { recommendedRepo } from './repo.js';
import {
	ATMOSPHERE_COLLECTIONS,
	type AtmosphereAuthor,
	type AtmosphereItem,
	type AtmosphereKind
} from './types.js';

const CONCURRENCY = 4;
const DEFAULT_ITEM_TIMEOUT = 4000;
const MAX_GOING_LOOKUPS = 15;

const KIND_BY_COLLECTION = new Map<string, AtmosphereKind>(
	(Object.entries(ATMOSPHERE_COLLECTIONS) as [AtmosphereKind, string][]).map(
		([kind, collection]) => [collection, kind]
	)
);

const ACCOUNT_UNLISTED = new Set(['!hide', '!takedown', '!unlisted', 'dmca-violation', 'doxxing']);

const labelValues = (labels: unknown): string[] =>
	Array.isArray(labels)
		? labels.flatMap((label) => (typeof label?.val === 'string' ? [label.val.toLowerCase()] : []))
		: [];

function moderateAccount(
	raw: AtmosphereAuthor | undefined,
	expectedDid: string,
	moderation: ModerationOptions
): { profile: AtmosphereAuthor; accountWarning?: string; accountCovered: boolean } | null {
	if (!raw || raw.did !== expectedDid) return null;
	const profile = current(raw);
	if (profile.viewer?.muted || profile.viewer?.blocking || profile.viewer?.blockedBy) return null;

	const verdict = streamVerdict(profile, moderation);
	// Fail closed if streamVerdict could not decide.
	if (!verdict.hidden && !('cover' in verdict)) return null;
	if (verdict.hidden || verdict.muted) return null;

	const pui = profileUi(profile, 'list', moderation);
	if (pui.filters.length > 0) return null;

	const accountLabels = labelValues(profile.labels);
	if (accountLabels.some((val) => ACCOUNT_UNLISTED.has(val))) return null;
	if (!moderation.viewerDid && accountLabels.includes('!no-unauthenticated')) return null;

	return {
		profile,
		accountWarning: verdict.cover,
		accountCovered: !!verdict.cover
	};
}

async function resolveGoingFriends(
	event: EventResponse,
	organizerDid: string,
	knownAuthors: ReadonlyMap<string, AtmosphereAuthor>,
	moderation: ModerationOptions,
	itemTimeout: number
): Promise<AtmosphereAuthor[]> {
	const rawGoing =
		event.rsvps?.going ?? event.rsvps?.['community.lexicon.calendar.rsvp#going'] ?? [];
	if (!Array.isArray(rawGoing) || !rawGoing.length) return [];

	const viewerDid = session.did ?? moderation.viewerDid;
	const goingDids: string[] = [];
	const seen = new Set<string>();
	for (const rsvp of rawGoing) {
		const rsvpDid =
			rsvp?.did ?? (typeof rsvp?.uri === 'string' ? parseAtUri(rsvp.uri)?.repo : undefined);
		if (!rsvpDid || !rsvpDid.startsWith('did:')) continue;
		if (rsvpDid === organizerDid || (viewerDid && rsvpDid === viewerDid)) continue;
		if (seen.has(rsvpDid)) continue;
		seen.add(rsvpDid);
		goingDids.push(rsvpDid);
		if (goingDids.length >= MAX_GOING_LOOKUPS) break;
	}
	if (!goingDids.length) return [];

	const missing = goingDids.filter((id) => !knownAuthors.has(id));
	const fetched = missing.length
		? await withTimeout(authorsOf(missing), itemTimeout).catch(
				() => new Map<string, AtmosphereAuthor>()
			)
		: new Map<string, AtmosphereAuthor>();

	const friends: AtmosphereAuthor[] = [];
	for (const goingDid of goingDids) {
		const raw = fetched.get(goingDid) ?? knownAuthors.get(goingDid);
		const checked = moderateAccount(raw, goingDid, moderation);
		if (!checked || !checked.profile.viewer?.following) continue;
		friends.push(checked.profile);
	}
	return friends;
}

type ParsedCandidate = {
	uri: string;
	did: string;
	rkey: string;
	kind: AtmosphereKind;
	feedContext?: string;
};

type ModeratedCandidate = ParsedCandidate & {
	profile: AtmosphereAuthor;
	accountWarning?: string;
	accountCovered: boolean;
};

function isMutedByWords(
	uri: string,
	author: AtmosphereAuthor,
	text: string,
	createdAt: string | undefined,
	options: ModerationOptions,
	tags?: string[]
): boolean {
	if (!text && !tags?.length) return false;
	const stamp = createdAt ?? '1970-01-01T00:00:00.000Z';
	return leftOut(
		{
			uri,
			cid: '',
			author,
			record: {
				$type: 'app.bsky.feed.post',
				text,
				...(tags?.length ? { tags } : {}),
				createdAt: stamp
			},
			labels: [],
			indexedAt: stamp
		},
		options
	);
}

export type HydrateOptions = {
	kinds: readonly AtmosphereKind[];
	moderation?: ModerationOptions;
	seenUris?: Set<string>;
	seenLiveStreamers?: Set<string>;
	itemTimeout?: number;
	now?: () => number;
};

/**
 * Parse, moderate, and hydrate a bounded batch of Atmosphere skeleton entries.
 *
 * Moderation runs strictly before any author PDS, `atmo.rsvp`, or `stream.place` request;
 * if the profile lookup fails, the whole batch fails closed (returns `[]`).
 */
export async function hydrateAtmosphereBatch(
	entries: readonly ForYouSkeletonEntry[],
	options: HydrateOptions
): Promise<AtmosphereItem[]> {
	const viewer = session.did;
	const allowed = new Set(options.kinds);
	const seenUris = options.seenUris ?? new Set<string>();
	const seenLiveStreamers = options.seenLiveStreamers ?? new Set<string>();
	const moderation = options.moderation ?? session.moderation;
	const itemTimeout = options.itemTimeout ?? DEFAULT_ITEM_TIMEOUT;
	const now = options.now ?? Date.now;

	// 1. Parse AT URIs, filter to enabled collections, and deduplicate by URI.
	const candidates: ParsedCandidate[] = [];
	for (const entry of entries) {
		if (typeof entry?.record !== 'string') continue;
		const parsed = parseAtUri(entry.record);
		if (!parsed || !parsed.repo.startsWith('did:') || !parsed.rkey) continue;
		const kind = KIND_BY_COLLECTION.get(parsed.collection);
		if (!kind || !allowed.has(kind)) continue;
		if (
			(kind === 'review' || kind === 'repo') &&
			(!isDid(parsed.repo) || !isRecordKey(parsed.rkey))
		)
			continue;
		if (seenUris.has(entry.record)) continue;
		seenUris.add(entry.record);
		candidates.push({
			uri: entry.record,
			did: parsed.repo,
			rkey: parsed.rkey,
			kind,
			feedContext: entry.feedContext
		});
	}
	if (!candidates.length) return [];

	// 2. Moderation BEFORE any third-party or PDS requests; fail closed on lookup failure.
	let authors: Map<string, AtmosphereAuthor>;
	try {
		authors = await authorsOf(candidates.map((candidate) => candidate.did));
	} catch {
		return [];
	}

	const moderated: ModeratedCandidate[] = [];
	for (const candidate of candidates) {
		const checked = moderateAccount(authors.get(candidate.did), candidate.did, moderation);
		if (!checked) continue;

		// Skip bridged accounts before contacting their PDS for blogs.
		if (candidate.kind === 'blog' && isBridged(checked.profile.handle, undefined)) continue;

		moderated.push({
			...candidate,
			...checked
		});
	}
	if (!moderated.length) return [];

	// 3. Fetch live stream list once per batch if any livestream candidates survived moderation.
	const liveByDid = new Map<string, LivestreamView>();
	if (moderated.some((candidate) => candidate.kind === 'livestream')) {
		const liveStreams = await withTimeout(getLiveStreamsCached(), itemTimeout).catch(
			() => [] as LivestreamView[]
		);
		for (const stream of liveStreams) {
			if (stream?.author?.did && !liveByDid.has(stream.author.did)) {
				liveByDid.set(stream.author.did, stream);
			}
		}
	}

	// Deduplicate livestream candidates synchronously so concurrent tasks never emit duplicates.
	const toHydrate: ModeratedCandidate[] = [];
	for (const candidate of moderated) {
		if (candidate.kind === 'livestream') {
			if (!liveByDid.has(candidate.did) || seenLiveStreamers.has(candidate.did)) continue;
			seenLiveStreamers.add(candidate.did);
		}
		toHydrate.push(candidate);
	}
	if (!toHydrate.length) return [];

	// 4. Bounded per-item hydration.
	const hydrated = await inParallel(toHydrate, CONCURRENCY, (candidate) =>
		session.did !== viewer
			? Promise.resolve(null)
			: hydrateCandidate(candidate, { moderation, itemTimeout, now, liveByDid, authors }).catch(
					() => null
				)
	);
	if (session.did !== viewer) return [];
	return hydrated.filter((item): item is AtmosphereItem => item !== null);
}

async function hydrateCandidate(
	candidate: ModeratedCandidate,
	context: {
		moderation: ModerationOptions;
		itemTimeout: number;
		now: () => number;
		liveByDid: ReadonlyMap<string, LivestreamView>;
		authors: ReadonlyMap<string, AtmosphereAuthor>;
	}
): Promise<AtmosphereItem | null> {
	const { uri, did, rkey, kind, feedContext, profile, accountWarning, accountCovered } = candidate;
	const { moderation, itemTimeout, now, liveByDid, authors } = context;

	switch (kind) {
		case 'review': {
			if (!listable(profile, moderation)) return null;
			const review = await withTimeout(indexedReview(did, rkey), itemTimeout);
			if (
				!review ||
				review.uri !== uri ||
				review.author.did !== did ||
				(!review.text.trim() && !review.rating)
			)
				return null;
			if (
				isMutedByWords(
					uri,
					profile,
					`${review.media.title}\n${review.text}`,
					review.createdAt,
					moderation
				)
			)
				return null;
			return {
				kind,
				uri,
				rkey,
				author: profile,
				createdAt: review.createdAt,
				feedContext,
				covered: false,
				review: { ...review, author: actorOf(profile, moderation) }
			};
		}
		case 'repo': {
			if (tangledForm([{ author: profile, did }], moderation, false) !== 'card') return null;
			const repo = await withTimeout(
				recommendedRepo(did, rkey, AbortSignal.timeout(itemTimeout)),
				itemTimeout
			);
			if (!repo) return null;
			const text = [repo.name, repo.description, repo.language, ...(repo.topics ?? [])].join('\n');
			if (isMutedByWords(uri, profile, text, repo.createdAt, moderation, repo.topics)) return null;
			return {
				kind,
				uri,
				rkey,
				author: profile,
				createdAt: repo.createdAt,
				feedContext,
				covered: false,
				repo
			};
		}
		case 'blog': {
			const loaded = await withTimeout(loadPost(did, rkey, true), itemTimeout);
			if (!loaded || loaded.post.did !== did) return null;
			const verdict = blogVerdict(profile, moderation, loaded.post.labels, did);
			if (verdict.state !== 'shown' || verdict.muted || unlisted(loaded.post.labels)) return null;
			const rawTags = (loaded.value as { tags?: unknown } | null)?.tags;
			const tags = Array.isArray(rawTags)
				? rawTags.filter((tag): tag is string => typeof tag === 'string' && tag.length > 0)
				: [];
			const text = [loaded.post.title, loaded.post.description, ...tags].filter(Boolean).join('\n');
			if (isMutedByWords(uri, profile, text, loaded.post.publishedAt, moderation, tags))
				return null;
			return {
				kind: 'blog',
				uri,
				rkey,
				author: profile,
				createdAt: loaded.post.publishedAt,
				...(feedContext ? { feedContext } : {}),
				...(verdict.warning ? { warning: verdict.warning } : {}),
				covered: verdict.covered,
				post: loaded.post,
				inline: loaded.inline
			};
		}

		case 'event': {
			const event = await withTimeout(getEvent(did, rkey, 20), itemTimeout);
			if (!event || event.did !== did || !event.value || typeof event.value !== 'object')
				return null;
			const value = event.value;
			const status = String(value.status ?? '');
			if (status.endsWith('#cancelled') || status.endsWith('#postponed')) return null;
			// An event without a readable start cannot be placed in time; one without an end
			// is taken to last a few hours, as everywhere else in the app.
			if (typeof value.startsAt !== 'string' || !Number.isFinite(Date.parse(value.startsAt)))
				return null;
			if (eventPast(value as FlatEventRecord, now())) return null;

			const declared = declaredVerdict(did, selfLabels(value), moderation);
			if (declared.hidden) return null;

			const text = [value.name, value.description]
				.filter((part): part is string => typeof part === 'string' && part.length > 0)
				.join('\n');
			const createdAt =
				(typeof value.createdAt === 'string' ? value.createdAt : undefined) ??
				(typeof value.startsAt === 'string' ? value.startsAt : undefined);
			if (isMutedByWords(uri, profile, text, createdAt, moderation)) return null;

			const handleKey = `embed:event:${profile.handle || did}/${rkey}`;
			const didKey = `embed:event:${did}/${rkey}`;
			void prefetch(handleKey, () => Promise.resolve(event));
			if (didKey !== handleKey) void prefetch(didKey, () => Promise.resolve(event));

			const goingFriends = await resolveGoingFriends(event, did, authors, moderation, itemTimeout);

			const warning = accountWarning ?? declared.warning;
			const covered = accountCovered || !!declared.warning;
			return {
				kind: 'event',
				uri,
				rkey,
				author: profile,
				...(createdAt ? { createdAt } : {}),
				...(feedContext ? { feedContext } : {}),
				...(warning ? { warning } : {}),
				covered,
				event,
				...(goingFriends.length ? { goingFriends } : {})
			};
		}

		case 'grain': {
			const gallery = await withTimeout(
				loadGallery(did, rkey, AbortSignal.timeout(itemTimeout)),
				itemTimeout
			);
			if (!gallery || !gallery.photos.length) return null;
			const labels = gallery.labels?.length ? gallery.labels : gallery.warning ? ['!warn'] : [];
			const declared = declaredVerdict(did, labels, moderation);
			if (declared.hidden) return null;

			const text = [gallery.title, gallery.description, gallery.place].filter(Boolean).join('\n');
			if (isMutedByWords(uri, profile, text, gallery.createdAt, moderation)) return null;

			const warning = accountWarning ?? declared.warning;
			const covered = accountCovered || !!declared.warning;
			return {
				kind: 'grain',
				uri,
				rkey,
				author: profile,
				...(gallery.createdAt ? { createdAt: gallery.createdAt } : {}),
				...(feedContext ? { feedContext } : {}),
				...(warning ? { warning } : {}),
				covered,
				gallery
			};
		}

		case 'livestream': {
			const live = liveByDid.get(did);
			if (!live) return null;
			const liveUri = live.uri || uri;
			const title = typeof live.record?.title === 'string' ? live.record.title : '';
			const createdAt =
				typeof live.record?.createdAt === 'string' ? live.record.createdAt : undefined;
			if (isMutedByWords(liveUri, profile, title, createdAt, moderation)) return null;

			return {
				kind: 'livestream',
				uri: liveUri,
				rkey: parseAtUri(live.uri)?.rkey ?? rkey,
				author: profile,
				...(createdAt ? { createdAt } : {}),
				...(feedContext ? { feedContext } : {}),
				...(accountWarning ? { warning: accountWarning } : {}),
				covered: accountCovered,
				stream: live
			};
		}
	}
}
