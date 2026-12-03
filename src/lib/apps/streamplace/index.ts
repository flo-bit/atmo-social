import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import { Video } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { LIVESTREAM, matchStreamplace, VIDEO, type StreamplaceRef } from './links.js';

const streamEmbed: LinkEmbedDefinition<StreamplaceRef> = {
	id: 'streamplace',
	label: 'stream',
	match: matchStreamplace,
	load: () => import('./StreamEmbed.svelte')
};

export const streamplace: AtmoApp = {
	id: 'streamplace',
	label: 'Video',
	icon: Video,
	description: 'Live streams and videos from Streamplace.',
	linkEmbeds: [streamEmbed],
	page: '/live',
	profile: {
		collections: [LIVESTREAM, VIDEO],
		sections: [{ id: 'videos', label: 'Videos' }],
		load: () => import('./StreamplaceProfile.svelte')
	}
};
