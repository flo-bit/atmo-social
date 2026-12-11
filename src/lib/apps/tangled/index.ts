import { CodeXml } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { COLLECTIONS, firstSection } from './api.js';
import { tangledEmbeds } from './links.js';

/** Tangled, git hosting on the Atmosphere: cards for its links, and a section on profiles. */
export const tangled: AtmoApp = {
	id: 'tangled',
	label: 'Tangled',
	icon: CodeXml,
	description: 'Code repositories, activity and snippets on profiles.',
	linkEmbeds: tangledEmbeds,
	profile: {
		collections: COLLECTIONS,
		sections: [
			{ id: 'repos', label: 'Repos' },
			{ id: 'activity', label: 'Activity' },
			{ id: 'snippets', label: 'Snippets' }
		],
		first: firstSection,
		load: () => import('./TangledProfile.svelte')
	}
};
