import * as v from '@atcute/lexicons/validations';
import { isCanonicalResourceUri, isCid } from '@atcute/lexicons/syntax';

import {
	LIST_COLLECTION,
	LIST_ITEM_COLLECTION,
	REVIEW_COLLECTION,
	defaultWatchedListName,
	isWatchlist,
	mediaKey,
	posterBlobUrl,
	posterUrl,
	reviewFromRecord,
	type ReviewRecordInput,
	type MediaSummary,
	type PopfeedList,
	type PopfeedListItem,
	type PopfeedReview
} from '@atmo-dev/kit/watch-data';

// Popfeed lexicons. Check, never project or strip: Kit needs to see other clients' fields.
const string = (max: number) => v.constrain(v.string(), [v.stringLength(0, max)]);
const tags = v.array(string(50));
const listType = v.optional(string(50));
const list = v.object({
	$type: v.literal(LIST_COLLECTION),
	name: string(100),
	createdAt: v.datetimeString(),
	listType,
	description: v.optional(string(500)),
	ordered: v.optional(v.boolean()),
	itemOrder: v.optional(v.array(v.genericUriString())),
	tags: v.optional(tags)
});
const id = v.optional(v.string());
const image = (size: number) =>
	v.optional(v.constrain(v.blob(), [v.blobSize(size), v.blobAccept(['image/*'])]));
const creativeWorkType = v.literalEnum([
	'movie',
	'tv_show',
	'video_game',
	'album',
	'book',
	'book_series',
	'episode',
	'ep',
	'tv_season',
	'tv_episode',
	'track'
]);
const media = (collection: string) => ({
	identifiers: v.object({
		$type: v.optional(v.literal(`${collection}#identifiers`)),
		tmdbId: id,
		tmdbTvSeriesId: id,
		imdbId: id,
		igdbId: id,
		isbn10: id,
		isbn13: id,
		asin: id,
		mbReleaseId: id,
		parentMbReleaseId: id,
		mbId: id,
		other: id,
		seasonNumber: v.optional(v.integer()),
		episodeNumber: v.optional(v.integer())
	}),
	creativeWorkType,
	title: v.optional(string(1000)),
	genres: v.optional(tags),
	releaseDate: v.optional(v.datetimeString()),
	poster: image(2_000_000),
	backdrop: image(4_000_000),
	posterUrl: v.optional(v.genericUriString()),
	backdropUrl: v.optional(v.genericUriString()),
	mainCredit: v.optional(string(1000)),
	mainCreditRole: v.optional(
		v.literalEnum([
			'director',
			'author',
			'artist',
			'showrunner',
			'lead_actor',
			'creator',
			'studio',
			'publisher',
			'developer',
			'performer',
			'network'
		])
	)
});
const item = v.object({
	$type: v.literal(LIST_ITEM_COLLECTION),
	...media(LIST_ITEM_COLLECTION),
	listUri: v.genericUriString(),
	listType,
	addedAt: v.datetimeString(),
	startedAt: v.optional(v.datetimeString()),
	completedAt: v.optional(v.datetimeString()),
	position: v.optional(v.integer()),
	description: v.optional(string(5000)),
	status: v.optional(v.string()),
	bookProgress: v.optional(
		v.object({
			$type: v.optional(v.literal(`${LIST_ITEM_COLLECTION}#bookProgress`)),
			status: v.literalEnum(['in_progress', 'completed', 'paused']),
			updatedAt: v.datetimeString(),
			currentChapter: v.optional(v.integer()),
			currentPage: v.optional(v.integer()),
			percent: v.optional(v.integer()),
			totalChapters: v.optional(v.integer()),
			totalPages: v.optional(v.integer())
		})
	),
	watchedEpisodes: v.optional(
		v.array(
			v.object({
				$type: v.optional(v.literal(`${LIST_ITEM_COLLECTION}#watchedEpisode`)),
				seasonNumber: v.integer(),
				episodeNumber: v.integer(),
				tmdbId: id
			})
		)
	)
});
const facet = 'social.popfeed.richtext.facet';
const offset = v.constrain(v.integer(), [v.integerRange(0, Number.MAX_SAFE_INTEGER)]);
const review = v.object({
	$type: v.literal(REVIEW_COLLECTION),
	...media(REVIEW_COLLECTION),
	createdAt: v.datetimeString(),
	rating: v.constrain(v.integer(), [v.integerRange(0, 10)]),
	text: v.optional(string(100000)),
	tags: v.optional(tags),
	containsSpoilers: v.optional(v.boolean()),
	isRevisit: v.optional(v.boolean()),
	crossPosts: v.optional(
		v.object({
			$type: v.optional(v.literal(`${REVIEW_COLLECTION}#crossPosts`)),
			bluesky: v.optional(v.genericUriString()),
			leaflet: v.optional(v.genericUriString())
		})
	),
	facets: v.optional(
		v.array(
			v.object({
				$type: v.optional(v.literal(facet)),
				index: v.object({
					$type: v.optional(v.literal(`${facet}#byteSlice`)),
					byteStart: offset,
					byteEnd: offset
				}),
				features: v.array(
					v.variant([
						v.object({ $type: v.literal(`${facet}#mention`), did: v.didString() }),
						v.object({ $type: v.literal(`${facet}#link`), uri: v.genericUriString() }),
						v.object({
							$type: v.literal(`${facet}#tag`),
							tag: v.constrain(v.string(), [v.stringLength(0, 640), v.stringGraphemes(0, 64)])
						})
					])
				)
			})
		)
	)
});

export type Values = {
	[LIST_COLLECTION]: PopfeedList;
	[LIST_ITEM_COLLECTION]: PopfeedListItem;
	[REVIEW_COLLECTION]: PopfeedReview;
};

function realDate(date?: string) {
	if (date === undefined) return true;
	if (!/^\d{4}-\d{2}-\d{2}T/.test(date) || !Number.isFinite(Date.parse(date))) return false;
	const day = date.slice(0, 10);
	const midnight = Date.parse(`${day}T00:00:00Z`);
	return Number.isFinite(midnight) && new Date(midnight).toISOString().startsWith(day);
}

export function valid<K extends keyof Values>(collection: K, value: unknown): value is Values[K] {
	// Only validate dates defined by this record's schema, never same-named extensions.
	if (collection === LIST_COLLECTION)
		return v.is(list, value, { strict: true }) && realDate(value.createdAt);
	if (collection === REVIEW_COLLECTION)
		return (
			v.is(review, value, { strict: true }) &&
			realDate(value.createdAt) &&
			realDate(value.releaseDate)
		);
	if (collection !== LIST_ITEM_COLLECTION || !v.is(item, value, { strict: true })) return false;
	return [
		value.releaseDate,
		value.addedAt,
		value.startedAt,
		value.completedAt,
		value.bookProgress?.updatedAt
	].every(realDate);
}

// Invalid records never reach Kit's planners. Rule them out only by a separately
// checked identity, not by guessing from a title, poster or broken metadata.
const workKind = v.object({ creativeWorkType });
const workId = v.object({ identifiers: v.object({ tmdbId: v.string() }) });
const listIdentity = v.object({ name: string(100), listType });
export const canonicalId = (id?: string) => !!id && /^[1-9]\d{0,8}$/.test(id);
export function couldAffect(collection: keyof Values, value: unknown, target: MediaSummary) {
	if (collection === LIST_COLLECTION) {
		if (!v.is(listIdentity, value, { strict: true })) return true;
		const other = target.creativeWorkType === 'movie' ? 'tv_show_watchlist' : 'movie_watchlist';
		return (
			value.name.trim() === defaultWatchedListName(target.creativeWorkType) ||
			value.listType === 'watched' ||
			(isWatchlist(value) && value.listType !== other)
		);
	}
	if (!v.is(workKind, value)) return true;
	if (value.creativeWorkType !== target.creativeWorkType) return false;
	if (!v.is(workId, value)) return true;
	const id = value.identifiers.tmdbId;
	return !canonicalId(id) || id === String(target.tmdbId);
}

export type Title = MediaSummary & {
	actionKey?: string;
	source?: {
		title: string;
		genres?: string[];
		releaseDate?: string;
		artwork?: string;
		blobImage?: boolean;
	};
};

export function safePoster(url?: string) {
	return url &&
		/^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d{2,4})\/[\w-]{1,128}\.(?:jpg|jpeg|png|webp)$/.test(
			url
		)
		? url
		: undefined;
}

// Only the exact poster Kit renders on the moderated card is eligible. A covered
// card loses media.poster, so even a previously parsed URL cannot restore it.
export function proposal(media: Title) {
	const source = media.source;
	if (!source || source.title !== media.title) return;
	const displayed = posterUrl(media.poster, 'w342');
	const artwork = source.artwork && displayed === source.artwork ? displayed : undefined;
	return {
		title: source.title,
		genres: source.genres,
		releaseDate: source.releaseDate,
		year: source.releaseDate?.slice(0, 4),
		artwork,
		blobImage: !!artwork && !!source.blobImage
	};
}

export function actionable(media: Title) {
	return (
		(media.creativeWorkType === 'movie' || media.creativeWorkType === 'tv_show') &&
		Number.isSafeInteger(media.tmdbId) &&
		media.tmdbId > 0 &&
		media.tmdbId <= 999999999 &&
		media.actionKey === mediaKey(media)
	);
}

// Kit can display loose historical IDs, but only canonical full-title records can open actions.
// Keep a separate allowlist for a first-time proposal, never a copy of the review.
export function reviewForCard(input: ReviewRecordInput) {
	const card = reviewFromRecord(input);
	const value = input.value as Partial<PopfeedReview> | null;
	if (
		!card ||
		!value ||
		value.$type !== REVIEW_COLLECTION ||
		value.identifiers?.tmdbId !== String(card.media.tmdbId) ||
		value.identifiers.seasonNumber !== undefined ||
		value.identifiers.episodeNumber !== undefined ||
		value.identifiers.tmdbTvSeriesId !== undefined ||
		('$type' in value.identifiers &&
			value.identifiers.$type !== `${REVIEW_COLLECTION}#identifiers`) ||
		!v.is(string(1000), value.title) ||
		!value.title.trim()
	)
		return card;
	const media: Title = { ...card.media, actionKey: mediaKey(card.media) };
	const prefix = `at://${input.did}/${REVIEW_COLLECTION}/`;
	if (
		isCanonicalResourceUri(input.uri) &&
		input.uri.startsWith(prefix) &&
		value.title === value.title.trim() &&
		!/[\p{Cc}\p{Cf}]/u.test(value.title) &&
		(value.genres === undefined ||
			(v.is(tags, value.genres) &&
				value.genres.length <= 32 &&
				value.genres.every((genre) => genre.trim() && !/[\p{Cc}\p{Cf}]/u.test(genre)))) &&
		(value.releaseDate === undefined ||
			(v.is(v.datetimeString(), value.releaseDate) && realDate(value.releaseDate)))
	) {
		const image = posterUrl(media.poster, 'w342');
		const blobImage =
			!!image &&
			image === posterBlobUrl(input.did, value.poster) &&
			image.startsWith('https://cdn.bsky.app/img/feed_thumbnail/plain/') &&
			isCid(image.split('/').at(-1)?.split('@')[0] ?? '');
		media.source = {
			title: value.title,
			genres: value.genres?.slice(),
			releaseDate: value.releaseDate,
			artwork: blobImage ? image : safePoster(image),
			blobImage
		};
	}
	return { ...card, media };
}
