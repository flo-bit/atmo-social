import type { OpenIn } from './records.js';

// Where posts open, kept on this device (and cleared by Reset with the other local settings).
const KEY = 'atmo-social:blog';

function read(): { open: OpenIn } {
	try {
		const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return { open: stored.open === 'site' ? 'site' : 'here' };
	} catch {
		return { open: 'here' };
	}
}

/**
 * `here` by default: this app is a reader, not a site of its own. Nothing is published or
 * indexed under its address, the post's own site is one click away on every page, and an
 * author who opted out on atmo.blog is never shown here.
 */
export const blogSettings = $state<{ open: OpenIn }>(
	typeof localStorage === 'undefined' ? { open: 'here' } : read()
);

export function setBlogOpen(open: OpenIn) {
	blogSettings.open = open;
	localStorage.setItem(KEY, JSON.stringify(blogSettings));
}
