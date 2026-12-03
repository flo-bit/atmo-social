import type { OpenIn } from './records.js';

// Where posts open, kept on this device (and cleared by Reset with the other local settings).
const KEY = 'atmo-social:blog';

/**
 * Where posts open unless the reader chose. `here`: this app is a reader, not a site of its
 * own. Nothing is published or indexed under its address, the post's own site is one click
 * away on every page, and an author who opted out on atmo.blog is never shown here.
 * `site` would match atmo.blog, where reading here is something a reader asks for.
 */
export const DEFAULT_OPEN: OpenIn = 'here';

function read(): { open: OpenIn } {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return { open: stored.open === 'site' || stored.open === 'here' ? stored.open : DEFAULT_OPEN };
	} catch {
		return { open: DEFAULT_OPEN };
	}
}

export const blogSettings = $state<{ open: OpenIn }>(
	typeof localStorage === 'undefined' ? { open: DEFAULT_OPEN } : read()
);

export function setBlogOpen(open: OpenIn) {
	blogSettings.open = open;
	localStorage.setItem(KEY, JSON.stringify(blogSettings));
}
