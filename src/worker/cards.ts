import {
	blueskyProfilePreview,
	normalizePreview,
	type BlueskySite,
	type Preview
} from '@atmo-dev/kit/og';
import type { OgCard, OgImageOptions } from '@atmo-dev/kit/og-render';

export const site: BlueskySite = {
	origin: 'https://atmo.social',
	siteName: 'atmo.social',
	imageOrigins: ['https://cdn.bsky.app', 'https://video.bsky.app'],
	permalink: (did, key) =>
		`https://atmo.social/profile/${encodeURIComponent(did)}${key ? `/post/${key}` : ''}`
};

export type Assets = { fetch(request: Request): Promise<Response> };
export type Env = {
	ASSETS?: Assets;
	PREVIEW_LIMIT?: { limit(input: { key: string }): Promise<{ success: boolean }> };
	OG_DB?: NonNullable<OgImageOptions['budget']>['db'];
	OG_IMAGES?: OgImageOptions['bucket'];
	OG_DAILY?: string;
	OG_CYCLE?: string;
};
export type Renderer = (request: Request, env: Env, card: OgCard) => Promise<Response>;

function limit(value?: string) {
	return value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 0;
}

export function budget(env: Env) {
	const daily = limit(env.OG_DAILY);
	const cycle = limit(env.OG_CYCLE);
	if (env.OG_DB && env.OG_IMAGES && daily && cycle) return { db: env.OG_DB, daily, cycle };
}

export type Profile = {
	did: string;
	handle: string;
	displayName?: string;
	avatar?: string;
	banner?: string;
};
export type Generator = {
	uri: string;
	creator: Profile;
	displayName: string;
	description?: string;
	descriptionFacets?: { features?: { $type?: string }[] }[];
	avatar?: string;
	labels?: unknown[];
	$type?: string;
	visibility?: string;
	viewer?: Record<string, unknown>;
};
export type CardView = { preview: Preview; card: OgCard; path: string };

// Only resized JPEGs, pinned to this repository and an immutable raw SHA-256 blob CID.
// Store a derivative identifier, not an arbitrary URL, in the generation key.
function derivative(value: unknown, did: string, preset: 'avatar' | 'banner') {
	if (typeof value !== 'string') return;
	const prefix = `https://cdn.bsky.app/img/${preset}/plain/${did}/`;
	if (!value.startsWith(prefix)) return;
	const cid = /^(bafkrei[a-z2-7]{52})(?:@jpeg)?$/.exec(value.slice(prefix.length))?.[1];
	if (!cid) return;
	// The banner preset can exceed the renderer's JPEG dimension limit.
	const size = preset === 'banner' ? 'feed_fullsize' : 'avatar';
	return `${size}/plain/${did}/${cid}@jpeg`;
}

export function profileView(profile: Profile): CardView | undefined {
	const preview = blueskyProfilePreview(profile, site);
	if (!preview) return;
	const { did, handle, displayName } = profile;
	return {
		preview,
		path: `/api/og/profile/${encodeURIComponent(did)}.jpg`,
		card: {
			kind: 'profile',
			brand: site.siteName,
			handle,
			displayName: typeof displayName === 'string' ? displayName.slice(0, 256) : undefined,
			bio: preview.description,
			avatar: derivative(profile.avatar, did, 'avatar'),
			banner: derivative(profile.banner, did, 'banner')
		}
	};
}

// Generators have their own labels and facets in addition to the creator's moderation.
function visibleFeed(feed: Generator) {
	if (feed.$type !== undefined && feed.$type !== 'app.bsky.feed.defs#generatorView') return false;
	if (feed.labels !== undefined && (!Array.isArray(feed.labels) || feed.labels.length))
		return false;
	if (feed.visibility !== undefined && feed.visibility !== 'public') return false;
	const flags = [
		'hidden',
		'deleted',
		'blocked',
		'notFound',
		'detached',
		'private',
		'sensitive',
		'spoiler',
		'contentWarning',
		'warning',
		'takedown',
		'error'
	];
	if (flags.some((key) => (feed as Record<string, unknown>)[key])) return false;
	if (
		['blocking', 'blockedBy', 'blockingByList', 'muted', 'mutedByList'].some(
			(key) => feed.viewer?.[key]
		)
	)
		return false;
	if (
		typeof feed.displayName !== 'string' ||
		feed.displayName.includes('||') ||
		(feed.description !== undefined &&
			(typeof feed.description !== 'string' || feed.description.includes('||')))
	)
		return false;
	const facets = feed.descriptionFacets ?? [];
	return (
		Array.isArray(facets) &&
		facets.length <= 300 &&
		facets.every((facet) => {
			const features = facet?.features;
			return (
				Array.isArray(features) &&
				features.length <= 16 &&
				features.every(
					(feature) => typeof feature?.$type === 'string' && !/spoiler|warning/i.test(feature.$type)
				)
			);
		})
	);
}

export function feedView(feed: Generator, key: string): CardView | undefined {
	if (!blueskyProfilePreview(feed.creator, site) || !visibleFeed(feed)) return;
	const { did, handle } = feed.creator;
	const encoded = encodeURIComponent(did);
	const preview = normalizePreview(
		{
			title: feed.displayName,
			description: feed.description,
			siteName: site.siteName,
			url: `${site.origin}/profile/${encoded}/feed/${key}`,
			image: feed.avatar?.startsWith('https://cdn.bsky.app/')
				? { url: feed.avatar, alt: feed.displayName }
				: undefined,
			large: false
		},
		site
	);
	if (!preview) return;
	return {
		preview,
		path: `/api/og/feed/${encoded}/${key}.jpg`,
		card: {
			kind: 'collection',
			brand: site.siteName,
			title: preview.title,
			byline: `Feed by @${handle}`,
			description: preview.description,
			artwork: derivative(feed.avatar, did, 'avatar')
		}
	};
}
