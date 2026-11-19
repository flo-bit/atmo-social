import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import { CalendarDays } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { EVENT, EVENT_HOSTS, RSVP } from './api.js';

/** A calendar event (`community.lexicon.calendar.event`). */
export type EventRef = { actor: string; rkey: string };

const eventEmbed: LinkEmbedDefinition<EventRef> = {
	id: 'event',
	label: 'event',
	// https://{host}/p/{handle or DID}/e/{rkey}
	match(url) {
		if (!EVENT_HOSTS.includes(url.hostname)) return null;
		const [, actor, rkey] = /^\/p\/([^/]+)\/e\/([^/]+)\/?$/.exec(url.pathname) ?? [];
		return actor && rkey ? { actor: decodeURIComponent(actor), rkey } : null;
	},
	load: () => import('./EventEmbed.svelte')
};

export const events: AtmoApp = {
	id: 'events',
	label: 'Events',
	icon: CalendarDays,
	description: 'Upcoming events, and what people host and attend.',
	linkEmbeds: [eventEmbed],
	page: '/events',
	profile: {
		collections: [EVENT, RSVP],
		sections: [
			{ id: 'hosting', label: 'Hosting' },
			{ id: 'going', label: 'Going' }
		],
		load: () => import('./EventsProfile.svelte')
	}
};
