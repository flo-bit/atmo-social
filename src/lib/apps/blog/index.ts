import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import { BookOpen } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { documentRef, matchBlogLink, type BlogLink } from './links.js';

const PUBLICATION = 'site.standard.publication';

// One function for both ways a post is recognised, so that the card's code is loaded once.
const load = () => import('./BlogEmbed.svelte');

/** Links to posts on atmo.blog, Leaflet, pckt and Offprint, by their address. */
const blogEmbed: LinkEmbedDefinition<BlogLink> = {
	id: 'blog',
	label: 'blog post',
	match: matchBlogLink,
	load
};

const named = new Map<string, LinkEmbedDefinition<BlogLink>>();
/**
 * The embed for a link card that names its post outright (see `documentRef`), on whatever
 * site it is. The same one for the same post, so that a card on screen is not made anew.
 */
export function namedPost(external: unknown): LinkEmbedDefinition<BlogLink> | null {
	const ref = documentRef(external);
	if (!ref) return null;
	const key = `${ref.actor}/${ref.rkey}`;
	let embed = named.get(key);
	if (!embed) {
		if (named.size > 500) named.clear();
		named.set(key, (embed = { ...blogEmbed, id: 'blog-post', match: () => ref }));
	}
	return embed;
}

/** standard.site publications and their posts: atmo.blog, Leaflet, pckt, Offprint and others. */
export const blog: AtmoApp = {
	id: 'blog',
	label: 'Blog',
	icon: BookOpen,
	description: 'Blog posts to read, and what people write.',
	linkEmbeds: [blogEmbed],
	page: '/blog',
	profile: {
		// Only publications: mirrored web pages are documents too, and are not posts here.
		collections: [PUBLICATION],
		sections: [
			{ id: 'posts', label: 'Posts' },
			{ id: 'publications', label: 'Publications' }
		],
		load: () => import('./BlogProfile.svelte')
	}
};
