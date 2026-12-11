import {
	klipyLinkEmbed,
	youtubeLinkEmbed,
	type LinkEmbedDefinition,
	type LinkEmbedOptions
} from '@atmo-dev/kit';
import { linkEmbeds } from '#lib/apps/index.js';
import { loadInChatOnClick } from '#lib/apps/tangled/links.js';
import { tileCardEmbed, tileLine } from '#lib/apps/tiles/line.js';
import { localHref } from '#lib/util/uri.js';

/**
 * Links shown as what they point to, outside posts: in articles, stream chat and wherever Kit
 * draws text (the layout sets this list for all of it). The apps' own come first, then posts
 * and profiles as this app's cards, which open this app's pages in the same tab, then Kit's
 * players. Kit's own post and profile cards open another site in a new tab and are not used.
 */

export type PostRef = { actor: string; rkey: string };

/** The link's path in this app, for the sites whose links open here (`localHref`), without its query. */
const local = (url: URL) =>
	url.protocol === 'https:' ? (localHref(url.href)?.split('?')[0] ?? '') : '';

/**
 * A post, by a link to it on Bluesky or a client with the same paths, or by its at-URI alone
 * on a line (`at://<did or handle>/app.bsky.feed.post/<rkey>`).
 */
export const postEmbed: LinkEmbedDefinition<PostRef> = {
	id: 'post',
	label: 'post',
	match: (url) => {
		const [, actor, rkey] = /^\/profile\/([^/]+)\/post\/([^/]+)\/?$/.exec(local(url)) ?? [];
		return actor && rkey ? { actor: decodeURIComponent(actor), rkey } : null;
	},
	matchAtUri: ({ authority, collection, rkey }) =>
		collection === 'app.bsky.feed.post' ? { actor: authority, rkey } : null,
	load: () => import('./PostCard.svelte')
};

/** A profile, by a link to it on Bluesky or a client with the same paths. */
export const profileEmbed: LinkEmbedDefinition<{ actor: string }> = {
	id: 'profile',
	label: 'profile',
	match: (url) => {
		const [, actor] = /^\/profile\/([^/]+)\/?$/.exec(local(url)) ?? [];
		return actor ? { actor: decodeURIComponent(actor) } : null;
	},
	load: () => import('./ProfileCard.svelte')
};

export const appLinkEmbeds: readonly LinkEmbedDefinition[] = [
	...linkEmbeds,
	postEmbed,
	profileEmbed,
	youtubeLinkEmbed,
	klipyLinkEmbed
];

/**
 * The same, for a description or a title (a video's, a stream's): a mini-app is the small card,
 * which opens it over the page, rather than the full one an article has.
 */
export const descriptionLinkEmbeds: readonly LinkEmbedDefinition[] = [
	tileCardEmbed,
	...appLinkEmbeds.filter((embed) => embed !== tileLine)
];

/**
 * In a stream's chat, where anyone can post a link (`LinkEmbedScope.svelte` sets these for it):
 * Tangled's commits, files and snippets wait for a click.
 */
export const chatLinkEmbedOptions: LinkEmbedOptions = {
	embeds: appLinkEmbeds,
	clickToLoad: loadInChatOnClick
};
