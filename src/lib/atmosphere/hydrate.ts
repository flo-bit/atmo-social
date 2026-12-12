import type { ModerationOptions } from '@atcute/bluesky-moderation';
import { isDid, isRecordKey } from '@atcute/lexicons/syntax';
import type { FlatEventRecord } from '@atmo-dev/kit/events-data';
import { getLiveStreamsCached, type LivestreamView } from '@atmo-dev/kit/streamplace-data';
import { loadPost } from '#lib/apps/blog/api.js';
import { declaredVerdict } from '#lib/apps/blog/moderation.js';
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
import { profileState } from '#lib/state/shadow.svelte.js';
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
	moderation: ModerationOptions,
	kind?: AtmosphereKind
): { profile: AtmosphereAuthor; accountWarning?: string } | null {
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

	// Kit's review and repository cards have no warning gate of their own.
	if (kind === 'review' && !listable(profile, moderation)) return null;
	if (
		kind === 'repo' &&
		tangledForm([{ author: profile, did: expectedDid }], moderation, false) !== 'card'
	)
		return null;
	return { profile, accountWarning: verdict.cover };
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
	// Words with the “except people I follow” setting use the current relationship.
	const following = profileState(author).following ?? undefined;
	return leftOut(
		{
			uri,
			cid: '',
			author:
				following === author.viewer?.following
					? author
					: { ...author, viewer: { ...author.viewer, following } },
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

/** Re-evaluate the stored record, not its old verdict. No reads: this also runs for
 * restored rows and for items arriving after a preference change. */
export function visibleAtmosphereItem(
	item: AtmosphereItem,
	moderation: ModerationOptions
): AtmosphereItem | null {
	// Restored repo rows cannot prove their author was read for this login's
	// subscriptions. Only the next hydrated page can provide that approval.
	if (
		item.kind === 'repo' &&
		(!item.moderationContext || item.moderationContext !== session.moderationContext)
	)
		return null;
	const account = moderateAccount(item.author, item.author.did, moderation, item.kind);
	if (!account) return null;
	const visible = moderateContent(item, account, moderation);
	if (visible?.kind !== 'event' || !visible.goingFriends?.length) return visible;
	const goingFriends = visible.goingFriends.filter(
		(friend) => profileState(friend).following && moderateAccount(friend, friend.did, moderation)
	);
	return goingFriends.length === visible.goingFriends.length
		? visible
		: { ...visible, goingFriends };
}

function moderateContent(
	item: AtmosphereItem,
	{ profile, accountWarning }: Pick<ModeratedCandidate, 'profile' | 'accountWarning'>,
	moderation: ModerationOptions
): AtmosphereItem | null {
	let text: string;
	let tags: string[] | undefined;
	let labels: string[] = [];
	switch (item.kind) {
		case 'review':
			text = `${item.review.media.title}\n${item.review.text}`;
			break;
		case 'repo':
			tags = item.repo.topics;
			text = [item.repo.name, item.repo.description, item.repo.language, ...(tags ?? [])].join(
				'\n'
			);
			break;
		case 'blog':
			labels = item.post.labels;
			if (unlisted(labels)) return null;
			tags = item.tags;
			text = [item.post.title, item.post.description, ...(tags ?? [])].filter(Boolean).join('\n');
			break;
		case 'event': {
			const value = item.event.value;
			labels = selfLabels(value);
			text = [value.name, value.description].filter((part) => typeof part === 'string').join('\n');
			break;
		}
		case 'grain': {
			const gallery = item.gallery;
			labels = gallery.labels?.length ? gallery.labels : gallery.warning ? ['!warn'] : [];
			text = [gallery.title, gallery.description, gallery.place].filter(Boolean).join('\n');
			break;
		}
		case 'livestream':
			text = typeof item.stream.record?.title === 'string' ? item.stream.record.title : '';
			break;
	}
	const declared = declaredVerdict(profile.did, labels, moderation);
	if (declared.hidden || isMutedByWords(item.uri, profile, text, item.createdAt, moderation, tags))
		return null;
	const warning = accountWarning ?? declared.warning;
	return item.warning === warning && item.covered === !!warning
		? item
		: { ...item, warning, covered: !!warning };
}

export type HydrateOptions = {
	signal?: AbortSignal;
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
	const moderationContext = session.moderationContext;
	const stale = () => options.signal?.aborted || session.did !== viewer;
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
		if (kind === 'repo' && !moderationContext) continue;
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
	if (!candidates.length || stale()) return [];

	// 2. Moderation BEFORE any third-party or PDS requests; fail closed on lookup failure.
	let authors: Map<string, AtmosphereAuthor>;
	try {
		authors = await authorsOf(candidates.map((candidate) => candidate.did));
	} catch {
		return [];
	}

	// A picker change while author moderation was pending must not start detail reads.
	if (stale()) return [];
	const moderated: ModeratedCandidate[] = [];
	for (const candidate of candidates) {
		const checked = moderateAccount(
			authors.get(candidate.did),
			candidate.did,
			moderation,
			candidate.kind
		);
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
		stale() || (candidate.kind === 'repo' && moderationContext !== session.moderationContext)
			? Promise.resolve(null)
			: hydrateCandidate(candidate, { moderation, itemTimeout, now, liveByDid, authors }).catch(
					() => null
				)
	);
	if (stale()) return [];
	const latest = options.moderation ?? session.moderation;
	const items = hydrated.filter((item): item is AtmosphereItem => item !== null);
	return latest === moderation
		? items
		: items.flatMap((item) => visibleAtmosphereItem(item, latest) ?? []);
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
	const { uri, did, rkey, kind, feedContext, profile } = candidate;
	const { moderation, itemTimeout, now, liveByDid, authors } = context;
	const base = { uri, rkey, author: profile, feedContext, covered: false };
	const finish = (item: AtmosphereItem) => moderateContent(item, candidate, moderation);

	switch (kind) {
		case 'review': {
			const review = await withTimeout(indexedReview(did, rkey), itemTimeout);
			if (
				!review ||
				review.uri !== uri ||
				review.author.did !== did ||
				(!review.text.trim() && !review.rating)
			)
				return null;
			return finish({
				...base,
				kind,
				createdAt: review.createdAt,
				review: { ...review, author: actorOf(profile, moderation) }
			});
		}
		case 'repo': {
			const moderationContext = session.moderationContext;
			if (!moderationContext) return null;
			const repo = await withTimeout(
				recommendedRepo(did, rkey, AbortSignal.timeout(itemTimeout)),
				itemTimeout
			);
			if (!repo || moderationContext !== session.moderationContext) return null;
			return finish({ ...base, kind, createdAt: repo.createdAt, repo, moderationContext });
		}
		case 'blog': {
			const loaded = await withTimeout(loadPost(did, rkey, true), itemTimeout);
			if (!loaded || loaded.post.did !== did) return null;
			const rawTags = (loaded.value as { tags?: unknown } | null)?.tags;
			const tags = Array.isArray(rawTags)
				? rawTags.filter((tag): tag is string => typeof tag === 'string' && tag.length > 0)
				: [];
			return finish({
				...base,
				kind,
				createdAt: loaded.post.publishedAt,
				tags,
				post: loaded.post,
				inline: loaded.inline
			});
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

			const createdAt =
				(typeof value.createdAt === 'string' ? value.createdAt : undefined) ??
				(typeof value.startsAt === 'string' ? value.startsAt : undefined);
			const item = finish({ ...base, kind, createdAt, event });
			if (item?.kind !== 'event') return null;

			const handleKey = `embed:event:${profile.handle || did}/${rkey}`;
			const didKey = `embed:event:${did}/${rkey}`;
			void prefetch(handleKey, () => Promise.resolve(event));
			if (didKey !== handleKey) void prefetch(didKey, () => Promise.resolve(event));

			const goingFriends = await resolveGoingFriends(event, did, authors, moderation, itemTimeout);

			return goingFriends.length ? { ...item, goingFriends } : item;
		}

		case 'grain': {
			const gallery = await withTimeout(
				loadGallery(did, rkey, AbortSignal.timeout(itemTimeout)),
				itemTimeout
			);
			if (!gallery || !gallery.photos.length) return null;
			return finish({ ...base, kind, createdAt: gallery.createdAt, gallery });
		}

		case 'livestream': {
			const live = liveByDid.get(did);
			if (!live) return null;
			const liveUri = live.uri || uri;
			const createdAt =
				typeof live.record?.createdAt === 'string' ? live.record.createdAt : undefined;
			return finish({
				...base,
				kind,
				uri: liveUri,
				rkey: parseAtUri(live.uri)?.rkey ?? rkey,
				createdAt,
				stream: live
			});
		}
	}
}
