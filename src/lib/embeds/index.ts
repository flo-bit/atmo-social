import {
	klipyLinkEmbed,
	parseSocialPostUrl,
	parseSocialProfileUrl,
	youtubeLinkEmbed,
	type LinkEmbedDefinition
} from '@atmo-dev/kit';
import { linkEmbeds } from '#lib/apps/index.js';

/**
 * Links shown as what they point to, outside posts: in articles, stream chat and wherever Kit
 * draws text (the layout sets this list for all of it). The apps' own come first, then posts
 * and profiles as this app's cards, which open this app's pages in the same tab, then Kit's
 * players. Kit's own post and profile cards open another site in a new tab and are not used.
 */

export type PostRef = { actor: string; rkey: string };

/**
 * A post, by a link to it on Bluesky or a client with the same paths, or by its at-URI alone
 * on a line (`at://<did or handle>/app.bsky.feed.post/<rkey>`).
 */
export const postEmbed: LinkEmbedDefinition<PostRef> = {
	id: 'post',
	label: 'post',
	match: (url) => {
		const found = parseSocialPostUrl(url.href);
		return found ? { actor: found.actor, rkey: found.rkey } : null;
	},
	matchAtUri: ({ authority, collection, rkey }) =>
		collection === 'app.bsky.feed.post' ? { actor: authority, rkey } : null,
	load: () => import('./PostCard.svelte')
};

/** A profile, by a link to it on Bluesky or a client with the same paths. */
export const profileEmbed: LinkEmbedDefinition<{ actor: string }> = {
	id: 'profile',
	label: 'profile',
	match: (url) => parseSocialProfileUrl(url.href),
	load: () => import('./ProfileCard.svelte')
};

export const appLinkEmbeds: readonly LinkEmbedDefinition[] = [
	...linkEmbeds,
	postEmbed,
	profileEmbed,
	youtubeLinkEmbed,
	klipyLinkEmbed
];
