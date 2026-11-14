import type { LinkEmbedDefinition } from '@atmo-dev/kit';

/** A calendar event (`community.lexicon.calendar.event`) shown on atmo.rsvp. */
export type EventRef = { actor: string; rkey: string };

export const eventEmbed: LinkEmbedDefinition<EventRef> = {
	id: 'event',
	label: 'event',
	// https://atmo.rsvp/p/{handle or DID}/e/{rkey}
	match(url) {
		if (url.hostname !== 'atmo.rsvp') return null;
		const [, actor, rkey] = /^\/p\/([^/]+)\/e\/([^/]+)\/?$/.exec(url.pathname) ?? [];
		return actor && rkey ? { actor: decodeURIComponent(actor), rkey } : null;
	},
	load: () => import('./EventEmbed.svelte')
};
