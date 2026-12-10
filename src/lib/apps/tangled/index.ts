import { CodeXml } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { tangledEmbeds } from './links.js';

/** Tangled, git hosting on the Atmosphere: cards for its links. */
export const tangled: AtmoApp = {
	id: 'tangled',
	label: 'Tangled',
	icon: CodeXml,
	linkEmbeds: tangledEmbeds
};
