import { error } from '@sveltejs/kit';
import { PAGES_ENABLED } from '#lib/pages/enabled.js';

export function load() {
	if (!PAGES_ENABLED) error(404, 'Not found');
}
