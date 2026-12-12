import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { LivestreamView } from '@atmo-dev/kit/streamplace-data';
import type { TangledRepo } from '@atmo-dev/kit/tangled-data';
import type { ReviewCardModel } from '@atmo-dev/kit/watch-data';
import type { BlogPost, Inline } from '#lib/apps/blog/records.js';
import type { EventResponse } from '#lib/apps/events/api.js';
import type { GrainGallery } from '#lib/apps/grain/api.js';

export const FOR_YOU_FEED_URI =
	'at://did:plc:3guzzweuqraryl3rdkimjamk/app.bsky.feed.generator/for-you';

export const FOR_YOU_PROXY = 'did:web:foryou.club#fy_club' as const;

export const ATMOSPHERE_COLLECTIONS = {
	blog: 'site.standard.document',
	event: 'community.lexicon.calendar.event',
	grain: 'social.grain.gallery',
	livestream: 'place.stream.livestream',
	// https://foryou.club/atmosphere/lexicons lists the legacy repo NSID, not snippets.
	review: 'social.popfeed.feed.review',
	repo: 'sh.tangled.repo'
} as const;

export type AtmosphereKind = keyof typeof ATMOSPHERE_COLLECTIONS;

export type AtmosphereAuthor = AppBskyActorDefs.ProfileViewDetailed;

export type AtmosphereBase = {
	uri: string;
	rkey: string;
	author: AtmosphereAuthor;
	createdAt?: string;
	feedContext?: string;
	/** Content warning reason when the author's media or item labels require a click-to-reveal cover. */
	warning?: string;
	/** Whether the author's or item's images/media must be covered until revealed. */
	covered: boolean;
};

export type AtmosphereBlogItem = AtmosphereBase & {
	kind: 'blog';
	post: BlogPost;
	/** Retain the record's tags for muted-word changes after hydration. */
	tags?: string[];
	inline: Inline;
};

export type AtmosphereEventItem = AtmosphereBase & {
	kind: 'event';
	event: EventResponse;
	/** Followed accounts who RSVPed going to this event, if any. */
	goingFriends?: AtmosphereAuthor[];
};

export type AtmosphereGrainItem = AtmosphereBase & {
	kind: 'grain';
	gallery: GrainGallery;
};

export type AtmosphereLivestreamItem = AtmosphereBase & {
	kind: 'livestream';
	stream: LivestreamView;
};

export type AtmosphereItem =
	| AtmosphereBlogItem
	| AtmosphereEventItem
	| AtmosphereGrainItem
	| AtmosphereLivestreamItem
	| (AtmosphereBase & { kind: 'review'; review: ReviewCardModel })
	| (AtmosphereBase & { kind: 'repo'; repo: TangledRepo; moderationContext: string });

export type AtmosphereSource = {
	provider: 'foryou';
	/** Optional subset of kinds; when omitted, all currently enabled app kinds are included. */
	kinds?: AtmosphereKind[];
};
