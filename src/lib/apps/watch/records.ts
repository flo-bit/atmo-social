import * as v from '@atcute/lexicons/validations';
import { isDatetime } from '@atcute/lexicons/syntax';
import {
	LIST_COLLECTION,
	LIST_ITEM_COLLECTION,
	REVIEW_COLLECTION,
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
	creativeWorkType: v.literalEnum([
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
	]),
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
const schemas = {
	[LIST_COLLECTION]: list,
	[LIST_ITEM_COLLECTION]: item,
	[REVIEW_COLLECTION]: review
};
export function valid<K extends keyof Values>(collection: K, value: unknown): value is Values[K] {
	return v.is(schemas[collection], value, { strict: true });
}

export type Title = MediaSummary & { genres?: string[]; releaseDate?: string; posterUrl?: string };

// Carry only public title data from the moderated review. Never copy a foreign blob, note,
// arbitrary image URL or identifiers into the viewer's repo. No placeholder genres.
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
		!v.is(string(1000), value.title) ||
		!v.is(tags, value.genres) ||
		!value.genres.length ||
		value.genres.some((genre) => !genre.trim())
	)
		return card;
	const title: Title = { ...card.media, genres: value.genres };
	if (isDatetime(value.releaseDate)) title.releaseDate = value.releaseDate;
	if (
		typeof value.posterUrl === 'string' &&
		/^https:\/\/image\.tmdb\.org\/t\/p\/(?:original|w\d+)\/[\w-]+\.(?:jpg|png|webp)$/.test(
			value.posterUrl
		)
	)
		title.posterUrl = value.posterUrl;
	return { ...card, media: title };
}
