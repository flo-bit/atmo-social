import { describe, expect, it } from 'vitest';
import { DEFAULT_OPEN, blogSettings } from './settings.svelte.js';

describe('where posts open', () => {
	it('is the one default until the reader chooses', () => {
		// No storage here, as on a first visit.
		expect(['here', 'site']).toContain(DEFAULT_OPEN);
		expect(blogSettings.open).toBe(DEFAULT_OPEN);
	});
});
