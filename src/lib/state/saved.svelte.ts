import { SvelteMap } from 'svelte/reactivity';
import { SOURCES, type Source } from '../library/doc.js';
import { rememberProfileTab } from './view-tabs.svelte.js';

type Search = { q: string; source: Source };
/**
 * What the Saved tab of the reader's own profile is searching for, and in which of their
 * posts. Kept while the app is open, so the tab is as it was left; an account has its own.
 */
const searches = new SvelteMap<string, Search>();
const NONE: Search = { q: '', source: 'bookmarks' };

export const savedSearch = (did: string): Search => searches.get(did) ?? NONE;
export function setSavedSearch(did: string, next: { q?: string; source?: string | null }) {
	const now = savedSearch(did);
	const source = SOURCES.find((each) => each === next.source) ?? now.source;
	searches.set(did, { q: next.q ?? now.q, source });
}

/** Makes Saved the tab the reader's own profile opens on, searching for what is given. */
export function ownSavedTab(did: string, search: { q?: string; source?: string | null } = {}) {
	// The profile's Bluesky section, and in it the Saved tab (see the profile page's keys).
	rememberProfileTab(`${did}:${did}:app`, 'posts');
	rememberProfileTab(`${did}:${did}`, 'saved');
	if (search.q !== undefined || search.source) setSavedSearch(did, search);
}
