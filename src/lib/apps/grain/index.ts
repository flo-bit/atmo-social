import { Images } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { GALLERY } from './api.js';

export const grain: AtmoApp = {
	id: 'grain',
	label: 'Grain',
	icon: Images,
	description: 'Photo galleries on profiles.',
	profile: {
		collections: [GALLERY],
		sections: [{ id: 'galleries', label: 'Galleries' }],
		load: () => import('./GrainProfile.svelte')
	}
};
